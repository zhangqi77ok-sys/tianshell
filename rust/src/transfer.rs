//! 独立高速文件传输引擎：提供隔离于交互侧通道的 SSH 传输连接池、自适应动态读写窗口、
//! RFC 9110 Range 断点续传解析、大文件并行分段调度与分片续传注册表。

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::io::{Read, Seek, SeekFrom};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};
use bytes::Bytes;
use ssh2::Session;
use crate::ssh::{connect_chain, resolve_targets, SshTarget};
use crate::state::lock;
use crate::store::HostStore;

/// 自适应读写窗口起始大小（256KB，兼顾小文件首字节延迟与慢速链路取消响应）。
pub const MIN_WINDOW_BYTES: usize = 256 * 1024;
/// 单连接下载最大窗口（2MB，刚好打满 libssh2 源码 8MB 预读上限）。
pub const MAX_DOWNLOAD_WINDOW_BYTES: usize = 2 * 1024 * 1024;
/// 单连接上传最大窗口（4MB，配合滑动补水持续喂饱 2MB SSH 通道窗口）。
pub const MAX_UPLOAD_WINDOW_BYTES: usize = 4 * 1024 * 1024;
/// 启用多连接并行分段传输的文件大小阈值（64MB）。
pub const PARALLEL_THRESHOLD_BYTES: u64 = 64 * 1024 * 1024;
/// 默认大文件并行连接数。
pub const DEFAULT_PARALLEL_WORKERS: usize = 4;
/// 允许的最大并行连接数上限（防止压垮目标 sshd MaxSessions）。
pub const MAX_PARALLEL_WORKERS: usize = 8;
/// 并行下载分段块大小（2MB，兼顾负载均衡与有界重排内存 <= 16MB）。
pub const PARALLEL_BLOCK_BYTES: u64 = 2 * 1024 * 1024;
/// Web 端大文件分片并行上传的单片大小（16MB，4 路并发=64MB 在途）。
pub const UPLOAD_CHUNK_BYTES: u64 = 16 * 1024 * 1024;

const POOL_TTL: Duration = Duration::from_secs(90);
const POOL_MAX_IDLE: usize = 16;
const CHUNK_SESSION_TTL: Duration = Duration::from_secs(30 * 60);
const MAX_CHUNK_SESSIONS: usize = 64;
const SCALE_UP_MS: u64 = 80;
const SCALE_DOWN_MS: u64 = 500;

struct PooledTransferConn {
    session: Session,
    returned_at: Instant,
}

/// 独立于标签 `SideSsh` 的文件传输 SSH 连接池，避免大文件传输阻塞目录浏览、监控与并发任务。
pub struct TransferPool {
    idle: Mutex<HashMap<String, Vec<PooledTransferConn>>>,
}

impl Default for TransferPool {
    fn default() -> Self {
        Self::new()
    }
}

impl TransferPool {
    pub fn new() -> Self {
        Self {
            idle: Mutex::new(HashMap::new()),
        }
    }

    /// 计算跳板链唯一池化键，确保经不同跳板机到达同 IP 主机时严格隔离。
    pub fn chain_key(chain: &[SshTarget]) -> String {
        chain.iter().map(|t| t.id.as_str()).collect::<Vec<_>>().join("->")
    }

    /// 借用一条未过期的空闲传输连接。
    pub fn checkout(&self, key: &str) -> Option<Session> {
        let mut guard = lock(&self.idle);
        Self::evict_expired(&mut guard);
        let list = guard.get_mut(key)?;
        let conn = list.pop()?;
        if list.is_empty() {
            guard.remove(key);
        }
        Some(conn.session)
    }

    /// 归还健康连接以供后续传输或并发分片复用，超出池容量时丢弃最旧连接。
    pub fn checkin(&self, key: String, session: Session) {
        let mut guard = lock(&self.idle);
        Self::evict_expired(&mut guard);
        let total: usize = guard.values().map(Vec::len).sum();
        if total >= POOL_MAX_IDLE {
            Self::evict_oldest(&mut guard);
        }
        guard.entry(key).or_default().push(PooledTransferConn {
            session,
            returned_at: Instant::now(),
        });
    }

    /// 为指定主机获取一条可用独立 SSH 连接（优先复用空闲池，未命中则按跳板链新拨并记录指纹）。
    pub fn acquire(
        &self,
        hosts: &Arc<Mutex<HostStore>>,
        host_id: &str,
    ) -> Result<(Session, String, Vec<SshTarget>, bool), String> {
        let chain = {
            let guard = lock(hosts);
            resolve_targets(&guard, host_id)?
        };
        let key = Self::chain_key(&chain);
        if let Some(session) = self.checkout(&key) {
            return Ok((session, key, chain, true));
        }
        let session = self.dial_and_remember(hosts, &chain)?;
        Ok((session, key, chain, false))
    }

    /// 基于已解析跳板链再获取一条额外连接（供并行分段工作线程使用）。
    pub fn acquire_from_chain(
        &self,
        hosts: &Arc<Mutex<HostStore>>,
        chain: &[SshTarget],
        key: &str,
    ) -> Result<(Session, bool), String> {
        if let Some(session) = self.checkout(key) {
            return Ok((session, true));
        }
        let session = self.dial_and_remember(hosts, chain)?;
        Ok((session, false))
    }

    fn dial_and_remember(
        &self,
        hosts: &Arc<Mutex<HostStore>>,
        chain: &[SshTarget],
    ) -> Result<Session, String> {
        let (session, learned) = connect_chain(chain).map_err(|err| err.to_string())?;
        if !learned.is_empty() {
            let mut guard = lock(hosts);
            for (id, fp) in learned {
                let _ = guard.remember_fingerprint(&id, &fp);
            }
        }
        Ok(session)
    }

    fn evict_expired(map: &mut HashMap<String, Vec<PooledTransferConn>>) {
        let now = Instant::now();
        map.retain(|_, list| {
            list.retain(|item| now.duration_since(item.returned_at) < POOL_TTL);
            !list.is_empty()
        });
    }

    fn evict_oldest(map: &mut HashMap<String, Vec<PooledTransferConn>>) {
        let oldest_key = map
            .iter()
            .filter_map(|(k, list)| list.first().map(|c| (k.clone(), c.returned_at)))
            .min_by_key(|(_, ts)| *ts)
            .map(|(k, _)| k);
        if let Some(key) = oldest_key {
            if let Some(list) = map.get_mut(&key) {
                if !list.is_empty() {
                    list.remove(0);
                }
                if list.is_empty() {
                    map.remove(&key);
                }
            }
        }
    }
}

/// 自适应动态 I/O 窗口：高速链路自动倍增吃满 libssh2 流水线，慢速链路自动收缩保持取消响应。
#[derive(Debug, Clone, Copy)]
pub struct AdaptiveWindow {
    current: usize,
    min: usize,
    max: usize,
}

impl AdaptiveWindow {
    pub fn for_download() -> Self {
        Self {
            current: MIN_WINDOW_BYTES,
            min: MIN_WINDOW_BYTES,
            max: MAX_DOWNLOAD_WINDOW_BYTES,
        }
    }

    pub fn for_upload() -> Self {
        Self {
            current: MIN_WINDOW_BYTES,
            min: MIN_WINDOW_BYTES,
            max: MAX_UPLOAD_WINDOW_BYTES,
        }
    }

    pub fn current(&self) -> usize {
        self.current
    }

    /// 根据本轮实际读写字节与耗时动态调节窗口大小。
    pub fn record(&mut self, bytes: usize, elapsed: Duration) {
        if bytes >= self.current / 2 && elapsed < Duration::from_millis(SCALE_UP_MS) {
            self.current = self.current.saturating_mul(2).min(self.max);
        } else if elapsed > Duration::from_millis(SCALE_DOWN_MS) && bytes < self.current / 2 {
            self.current = (self.current / 2).max(self.min);
        }
    }
}

/// 传输速率平滑计算器（指数移动平均，避免前端 Mbps/MB/s 读数剧烈抖动）。
#[derive(Debug, Clone)]
pub struct SpeedMeter {
    last_bytes: u64,
    last_at: Instant,
    ewma_bps: f64,
}

impl SpeedMeter {
    pub fn new(now: Instant) -> Self {
        Self {
            last_bytes: 0,
            last_at: now,
            ewma_bps: 0.0,
        }
    }

    pub fn sample(&mut self, total_bytes: u64, now: Instant) -> u64 {
        let dt = now.duration_since(self.last_at).as_secs_f64();
        if dt < 0.05 {
            return self.ewma_bps.round() as u64;
        }
        let delta = total_bytes.saturating_sub(self.last_bytes) as f64;
        let instant_bps = delta / dt;
        self.ewma_bps = if self.ewma_bps <= 0.0 {
            instant_bps
        } else {
            self.ewma_bps * 0.65 + instant_bps * 0.35
        };
        self.last_bytes = total_bytes;
        self.last_at = now;
        self.ewma_bps.round().max(0.0) as u64
    }
}

/// 解析后的单区间字节范围（闭区间 `[start, end]`）。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ByteRange {
    pub start: u64,
    pub end: u64,
}

impl ByteRange {
    pub fn len(&self) -> u64 {
        self.end.saturating_sub(self.start).saturating_add(1)
    }

    pub fn is_empty(&self) -> bool {
        self.end < self.start
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RangeParse {
    /// 合法单区间，返回 HTTP 206 Partial Content。
    Single(ByteRange),
    /// 语法忽略或多区间，按 RFC 9110 回退返回完整 200 OK。
    Ignored,
    /// 范围越界或空文件，应返回 HTTP 416 Range Not Satisfiable。
    Unsatisfiable,
}

/// 按 RFC 9110 解析 HTTP `Range: bytes=...` 请求头。
pub fn parse_http_range(header: &str, total: u64) -> RangeParse {
    let trimmed = header.trim();
    let Some(spec) = trimmed.strip_prefix("bytes=").map(str::trim) else {
        return RangeParse::Ignored;
    };
    if spec.is_empty() || spec.contains(',') {
        return RangeParse::Ignored;
    }
    if total == 0 {
        return RangeParse::Unsatisfiable;
    }
    let Some((raw_start, raw_end)) = spec.split_once('-') else {
        return RangeParse::Ignored;
    };
    let raw_start = raw_start.trim();
    let raw_end = raw_end.trim();
    if raw_start.is_empty() {
        // 后缀范围 `bytes=-N`：取末尾 N 字节
        let Ok(suffix) = raw_end.parse::<u64>() else {
            return RangeParse::Ignored;
        };
        if suffix == 0 {
            return RangeParse::Unsatisfiable;
        }
        let start = total.saturating_sub(suffix);
        return RangeParse::Single(ByteRange { start, end: total - 1 });
    }
    let Ok(start) = raw_start.parse::<u64>() else {
        return RangeParse::Ignored;
    };
    if start >= total {
        return RangeParse::Unsatisfiable;
    }
    let end = if raw_end.is_empty() {
        total - 1
    } else {
        let Ok(parsed_end) = raw_end.parse::<u64>() else {
            return RangeParse::Ignored;
        };
        if parsed_end < start {
            return RangeParse::Unsatisfiable;
        }
        parsed_end.min(total - 1)
    };
    RangeParse::Single(ByteRange { start, end })
}

/// 并行分段传输任务块定义。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Segment {
    pub index: usize,
    pub offset: u64,
    pub len: u64,
}

/// 按文件长度自动决定并行连接数：低于 64MB 固定单连接，以上按每 16MB 1 条动态缩放到上限。
pub fn choose_worker_count(total_len: u64, requested: usize) -> usize {
    if total_len < PARALLEL_THRESHOLD_BYTES || requested <= 1 {
        return 1;
    }
    let by_size = (total_len / (16 * 1024 * 1024)) as usize;
    by_size.clamp(2, requested.min(MAX_PARALLEL_WORKERS))
}

/// 将 `[start, start + total_len)` 切分为有序定长块，供并行工作线程动态抢占拉取。
pub fn plan_segments(start: u64, total_len: u64, block_size: u64) -> Vec<Segment> {
    if total_len == 0 || block_size == 0 {
        return Vec::new();
    }
    let mut segments = Vec::new();
    let mut offset = start;
    let end = start.saturating_add(total_len);
    let mut index = 0usize;
    while offset < end {
        let len = (end - offset).min(block_size);
        segments.push(Segment { index, offset, len });
        offset = offset.saturating_add(len);
        index += 1;
    }
    segments
}

/// 有序乱序重排缓冲：将并行工作线程乱序到达的数据块按序号严格顺序吐出，保证 HTTP 响应流顺序一致。
#[derive(Debug, Default)]
pub struct OrderedBlockEmitter {
    next_index: usize,
    pending: BTreeMap<usize, Bytes>,
}

impl OrderedBlockEmitter {
    pub fn new() -> Self {
        Self::default()
    }

    /// 推入一块数据并返回所有现已连续就绪的有序块。
    pub fn push(&mut self, index: usize, data: Bytes) -> Vec<Bytes> {
        self.pending.insert(index, data);
        let mut ready = Vec::new();
        while let Some(chunk) = self.pending.remove(&self.next_index) {
            ready.push(chunk);
            self.next_index += 1;
        }
        ready
    }

    pub fn pending_count(&self) -> usize {
        self.pending.len()
    }
}

/// 流式下载执行结果，显式区分正常完成、取消（含浏览器断开）与错误，并保留真实已传字节数。
pub enum StreamDownloadResult {
    Completed(u64),
    Cancelled(u64),
    Failed(u64, String),
}

/// 单连接自适应大缓冲下载（256KB -> 2MB，刚好打满 libssh2 8MB 预读上限），支持任意起始偏移与长度。
pub fn stream_sftp_download_single(
    session: &Session,
    remote_path: &str,
    start: u64,
    read_len: u64,
    cancel: &AtomicBool,
    chunk_tx: &tokio::sync::mpsc::Sender<Result<Bytes, std::io::Error>>,
    mut on_progress: impl FnMut(u64),
) -> StreamDownloadResult {
    let sftp = match session.sftp() {
        Ok(s) => s,
        Err(err) => return StreamDownloadResult::Failed(0, err.to_string()),
    };
    let mut file = match sftp.open(Path::new(remote_path)) {
        Ok(f) => f,
        Err(err) => return StreamDownloadResult::Failed(0, err.to_string()),
    };
    if start > 0 {
        if let Err(err) = file.seek(SeekFrom::Start(start)) {
            return StreamDownloadResult::Failed(0, err.to_string());
        }
    }
    let mut win = AdaptiveWindow::for_download();
    let mut buf = vec![0u8; win.current()];
    let mut sent = 0u64;
    let mut left = read_len;
    while left > 0 {
        if cancel.load(Ordering::Relaxed) {
            return StreamDownloadResult::Cancelled(sent);
        }
        if buf.len() != win.current() {
            buf.resize(win.current(), 0);
        }
        let want = (left as usize).min(buf.len());
        let started = Instant::now();
        let n = match file.read(&mut buf[..want]) {
            Ok(0) => break,
            Ok(n) => n,
            Err(err) => return StreamDownloadResult::Failed(sent, err.to_string()),
        };
        sent = sent.saturating_add(n as u64);
        left = left.saturating_sub(n as u64);
        win.record(n, started.elapsed());
        if chunk_tx.blocking_send(Ok(Bytes::copy_from_slice(&buf[..n]))).is_err() {
            cancel.store(true, Ordering::Relaxed);
            return StreamDownloadResult::Cancelled(sent);
        }
        on_progress(sent);
    }
    StreamDownloadResult::Completed(sent)
}

/// 多连接并行分段下载 + 有界顺序重排（峰值内存 <= workers * 4MB），向 HTTP 流严格按序输出字节。
pub fn stream_sftp_download_parallel(
    sessions: &[Session],
    remote_path: &str,
    start: u64,
    read_len: u64,
    cancel: &AtomicBool,
    chunk_tx: &tokio::sync::mpsc::Sender<Result<Bytes, std::io::Error>>,
    mut on_progress: impl FnMut(u64),
) -> StreamDownloadResult {
    if sessions.len() <= 1 {
        return match sessions.first() {
            Some(sess) => stream_sftp_download_single(sess, remote_path, start, read_len, cancel, chunk_tx, on_progress),
            None => StreamDownloadResult::Failed(0, "无可用传输连接".into()),
        };
    }
    let workers = sessions.len();
    let max_in_flight = workers * 2;
    let segments = plan_segments(start, read_len, PARALLEL_BLOCK_BYTES);
    let total_blocks = segments.len();
    let next_idx = AtomicUsize::new(0);
    let failed = AtomicBool::new(false);
    let window_gate = (Mutex::new(0usize), Condvar::new());
    let (block_tx, block_rx) = std::sync::mpsc::sync_channel::<Result<(usize, Bytes), String>>(max_in_flight);

    let mut result = StreamDownloadResult::Completed(0);
    std::thread::scope(|scope| {
        for sess in sessions {
            let tx = block_tx.clone();
            let segments_ref = &segments;
            let next_ref = &next_idx;
            let failed_ref = &failed;
            let gate_ref = &window_gate;
            scope.spawn(move || {
                run_http_parallel_worker(
                    sess,
                    remote_path,
                    segments_ref,
                    next_ref,
                    cancel,
                    failed_ref,
                    gate_ref,
                    max_in_flight,
                    tx,
                );
            });
        }
        drop(block_tx);

        let mut emitter = OrderedBlockEmitter::new();
        let mut sent = 0u64;
        let mut emitted_blocks = 0usize;
        while emitted_blocks < total_blocks {
            if cancel.load(Ordering::Relaxed) {
                failed.store(true, Ordering::Relaxed);
                window_gate.1.notify_all();
                result = StreamDownloadResult::Cancelled(sent);
                return;
            }
            match block_rx.recv() {
                Ok(Ok((idx, data))) => {
                    for ready in emitter.push(idx, data) {
                        sent = sent.saturating_add(ready.len() as u64);
                        if chunk_tx.blocking_send(Ok(ready)).is_err() {
                            cancel.store(true, Ordering::Relaxed);
                            failed.store(true, Ordering::Relaxed);
                            window_gate.1.notify_all();
                            result = StreamDownloadResult::Cancelled(sent);
                            return;
                        }
                        emitted_blocks += 1;
                        {
                            let mut g = lock(&window_gate.0);
                            *g = emitted_blocks;
                        }
                        window_gate.1.notify_all();
                        on_progress(sent);
                    }
                }
                Ok(Err(err)) => {
                    failed.store(true, Ordering::Relaxed);
                    window_gate.1.notify_all();
                    result = if cancel.load(Ordering::Relaxed) {
                        StreamDownloadResult::Cancelled(sent)
                    } else {
                        StreamDownloadResult::Failed(sent, err)
                    };
                    return;
                }
                Err(_) => {
                    result = if cancel.load(Ordering::Relaxed) {
                        StreamDownloadResult::Cancelled(sent)
                    } else {
                        StreamDownloadResult::Failed(sent, "并行下载通道异常关闭".into())
                    };
                    return;
                }
            }
        }
        result = StreamDownloadResult::Completed(sent);
    });
    result
}

#[allow(clippy::too_many_arguments)]
fn run_http_parallel_worker(
    sess: &Session,
    remote_path: &str,
    segments: &[Segment],
    next_idx: &AtomicUsize,
    cancel: &AtomicBool,
    failed: &AtomicBool,
    window_gate: &(Mutex<usize>, Condvar),
    max_in_flight: usize,
    tx: std::sync::mpsc::SyncSender<Result<(usize, Bytes), String>>,
) {
    let step: Result<(), String> = (|| {
        let sftp = sess.sftp().map_err(|err| err.to_string())?;
        let mut file = sftp.open(Path::new(remote_path)).map_err(|err| err.to_string())?;
        while !cancel.load(Ordering::Relaxed) && !failed.load(Ordering::Relaxed) {
            let idx = next_idx.fetch_add(1, Ordering::Relaxed);
            let Some(seg) = segments.get(idx) else { break };
            // 滑动窗口背压：避免快线程超前拉取导致乱序重排缓冲膨胀。
            {
                let mut emitted = lock(&window_gate.0);
                while idx >= *emitted + max_in_flight
                    && !cancel.load(Ordering::Relaxed)
                    && !failed.load(Ordering::Relaxed)
                {
                    let (guard, _) = window_gate
                        .1
                        .wait_timeout(emitted, Duration::from_millis(50))
                        .unwrap_or_else(|e| e.into_inner());
                    emitted = guard;
                }
            }
            if cancel.load(Ordering::Relaxed) || failed.load(Ordering::Relaxed) {
                break;
            }
            file.seek(SeekFrom::Start(seg.offset)).map_err(|err| err.to_string())?;
            let mut block = Vec::with_capacity(seg.len as usize);
            let mut left = seg.len as usize;
            let mut tmp = vec![0u8; left.min(MAX_DOWNLOAD_WINDOW_BYTES)];
            while left > 0 {
                if cancel.load(Ordering::Relaxed) || failed.load(Ordering::Relaxed) {
                    return Ok(());
                }
                let want = left.min(tmp.len());
                let n = file.read(&mut tmp[..want]).map_err(|err| err.to_string())?;
                if n == 0 {
                    return Err("远端文件在并行下载期间发生截断".into());
                }
                block.extend_from_slice(&tmp[..n]);
                left -= n;
            }
            if tx.send(Ok((seg.index, Bytes::from(block)))).is_err() {
                break;
            }
        }
        Ok(())
    })();
    if let Err(err) = step {
        failed.store(true, Ordering::Relaxed);
        let _ = tx.send(Err(err));
    }
}

/// Web 大文件分片并行上传与断点续传会话。
pub struct ChunkUploadSession {
    pub upload_id: String,
    pub session_id: String,
    pub host_id: String,
    pub remote_path: String,
    pub target_path: String,
    pub staging_path: String,
    pub target_mode: Option<u32>,
    pub filename: String,
    pub total: u64,
    pub chunk_size: u64,
    pub cancel: Arc<AtomicBool>,
    pub transferred: Arc<AtomicU64>,
    pub completed_offsets: Mutex<BTreeSet<u64>>,
    pub last_activity: Mutex<Instant>,
    pub speed: Mutex<SpeedMeter>,
    pub last_emit: Mutex<Instant>,
}

impl ChunkUploadSession {
    pub fn touch(&self) {
        *lock(&self.last_activity) = Instant::now();
    }

    pub fn mark_chunk_done(&self, offset: u64) {
        lock(&self.completed_offsets).insert(offset);
        self.touch();
    }

    pub fn completed_list(&self) -> Vec<u64> {
        lock(&self.completed_offsets).iter().copied().collect()
    }
}

/// 内存态大文件分片上传会话注册表，支持断点续传恢复与超时自动清理。
#[derive(Default)]
pub struct ChunkUploadRegistry {
    inner: Mutex<HashMap<String, Arc<ChunkUploadSession>>>,
}

impl ChunkUploadRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn insert(&self, session: Arc<ChunkUploadSession>) -> Result<(), &'static str> {
        let mut guard = lock(&self.inner);
        Self::purge_locked(&mut guard);
        if guard.len() >= MAX_CHUNK_SESSIONS {
            return Err("并发分片上传会话过多，请先完成或取消部分上传任务");
        }
        guard.insert(session.upload_id.clone(), session);
        Ok(())
    }

    pub fn get(&self, upload_id: &str) -> Option<Arc<ChunkUploadSession>> {
        let mut guard = lock(&self.inner);
        Self::purge_locked(&mut guard);
        guard.get(upload_id).cloned()
    }

    /// 查找同一会话、同目标路径且总大小一致的未完成分片上传，供前端重试时断点续传。
    pub fn find_resumable(
        &self,
        session_id: &str,
        remote_path: &str,
        total: u64,
    ) -> Option<Arc<ChunkUploadSession>> {
        let mut guard = lock(&self.inner);
        Self::purge_locked(&mut guard);
        guard
            .values()
            .find(|s| {
                s.session_id == session_id
                    && s.remote_path == remote_path
                    && s.total == total
                    && !s.cancel.load(Ordering::Relaxed)
            })
            .cloned()
    }

    pub fn remove(&self, upload_id: &str) -> Option<Arc<ChunkUploadSession>> {
        lock(&self.inner).remove(upload_id)
    }

    fn purge_locked(map: &mut HashMap<String, Arc<ChunkUploadSession>>) {
        let now = Instant::now();
        map.retain(|_, s| now.duration_since(*lock(&s.last_activity)) < CHUNK_SESSION_TTL);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adaptive_window_scales_up_on_fast_io_and_backs_off_on_slow_io() {
        let mut dl = AdaptiveWindow::for_download();
        assert_eq!(dl.current(), 256 * 1024);
        dl.record(256 * 1024, Duration::from_millis(5));
        assert_eq!(dl.current(), 512 * 1024);
        dl.record(512 * 1024, Duration::from_millis(10));
        assert_eq!(dl.current(), 1024 * 1024);
        dl.record(1024 * 1024, Duration::from_millis(10));
        assert_eq!(dl.current(), 2 * 1024 * 1024);
        // 达到上限不再越界
        dl.record(2 * 1024 * 1024, Duration::from_millis(5));
        assert_eq!(dl.current(), MAX_DOWNLOAD_WINDOW_BYTES);
        // 慢速回退
        dl.record(16 * 1024, Duration::from_millis(700));
        assert_eq!(dl.current(), 1024 * 1024);
    }

    #[test]
    fn parse_http_range_handles_standard_suffix_and_unsatisfiable_cases() {
        assert_eq!(
            parse_http_range("bytes=0-99", 1000),
            RangeParse::Single(ByteRange { start: 0, end: 99 })
        );
        assert_eq!(
            parse_http_range("bytes=500-", 1000),
            RangeParse::Single(ByteRange { start: 500, end: 999 })
        );
        assert_eq!(
            parse_http_range("bytes=900-9999", 1000),
            RangeParse::Single(ByteRange { start: 900, end: 999 })
        );
        assert_eq!(
            parse_http_range("bytes=-200", 1000),
            RangeParse::Single(ByteRange { start: 800, end: 999 })
        );
        assert_eq!(parse_http_range("bytes=1000-", 1000), RangeParse::Unsatisfiable);
        assert_eq!(parse_http_range("bytes=500-100", 1000), RangeParse::Unsatisfiable);
        assert_eq!(parse_http_range("bytes=0-10", 0), RangeParse::Unsatisfiable);
        assert_eq!(parse_http_range("bytes=0-10, 20-30", 1000), RangeParse::Ignored);
        assert_eq!(parse_http_range("items=0-10", 1000), RangeParse::Ignored);
    }

    #[test]
    fn plan_segments_and_ordered_emitter_reassemble_out_of_order_chunks() {
        assert_eq!(choose_worker_count(10 * 1024 * 1024, 4), 1);
        assert_eq!(choose_worker_count(64 * 1024 * 1024, 4), 4);
        assert_eq!(choose_worker_count(1024 * 1024 * 1024, 16), MAX_PARALLEL_WORKERS);

        let segs = plan_segments(100, 250, 100);
        assert_eq!(
            segs,
            vec![
                Segment { index: 0, offset: 100, len: 100 },
                Segment { index: 1, offset: 200, len: 100 },
                Segment { index: 2, offset: 300, len: 50 },
            ]
        );

        let mut emitter = OrderedBlockEmitter::new();
        assert!(emitter.push(2, Bytes::from_static(b"C")).is_empty());
        assert!(emitter.push(1, Bytes::from_static(b"B")).is_empty());
        assert_eq!(emitter.pending_count(), 2);
        let drained = emitter.push(0, Bytes::from_static(b"A"));
        assert_eq!(
            drained,
            vec![Bytes::from_static(b"A"), Bytes::from_static(b"B"), Bytes::from_static(b"C")]
        );
        assert_eq!(emitter.pending_count(), 0);
    }

    #[test]
    fn speed_meter_computes_non_zero_smoothed_throughput() {
        let t0 = Instant::now();
        let mut meter = SpeedMeter::new(t0);
        let bps1 = meter.sample(10 * 1024 * 1024, t0 + Duration::from_millis(500));
        assert!(bps1 > 19 * 1024 * 1024 && bps1 < 22 * 1024 * 1024, "bps1={bps1}");
        let bps2 = meter.sample(20 * 1024 * 1024, t0 + Duration::from_millis(1000));
        assert!(bps2 > 19 * 1024 * 1024 && bps2 < 22 * 1024 * 1024, "bps2={bps2}");
    }
}
