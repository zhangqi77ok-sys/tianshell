//! 独立高速文件传输引擎：提供隔离于交互侧通道的 SSH 传输连接池、自适应动态读写窗口、
//! RFC 9110 Range 断点续传解析、大文件并行分段调度与分片续传注册表。

use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};
use std::io::{ErrorKind, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, Instant};
use bytes::Bytes;
use ssh2::Session;
use crate::download_grant::archive_failure;
use crate::ssh::{connect_chain, resolve_targets, SshTarget};
use crate::util::lock;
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

/// 独立于交互 PTY 的辅助 SSH 连接池：文件传输、目录/监控/MCP 短操作共享池但并发时各占独立连接，
/// 避免单线程侧通道让大目录列举阻塞监控或 AI 操作。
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
        let identity: Vec<_> = chain.iter().map(|t| (
            &t.id, &t.host, t.port, &t.username, &t.known_fingerprint, &t.credential_revision
        )).collect();
        serde_json::to_string(&identity).expect("连接标识只包含字符串和端口")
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
                guard.remember_fingerprint(&id, &fp).map_err(|err| err.to_string())?;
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
            Ok(0) => return StreamDownloadResult::Failed(sent, "远端文件提前结束，请核对文件大小后重试。".into()),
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

/// 直写本地磁盘的下载结果，包含最终落盘绝对路径与已传输字节数。
pub enum DiskDownloadResult {
    Completed { local_path: PathBuf, bytes: u64 },
    Cancelled(u64),
    Failed(u64, String),
}

/// 清洗远端文件名为跨平台安全的本地单段文件名，防止路径穿越与 Windows 非法字符报错。
pub fn sanitize_local_filename(name: &str) -> String {
    let leaf = name.rsplit(['/', '\\']).next().unwrap_or("");
    let cleaned: String = leaf
        .chars()
        .map(|c| match c {
            '\0' | '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*' => '_',
            c if c.is_control() => '_',
            c => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_end_matches(['.', ' ']);
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        "download.bin".to_string()
    } else {
        // 留出冲突序号和临时文件后缀的空间，不在 UTF-8 字符中间截断。
        const FILENAME_BUDGET: usize = 240;
        let stem = trimmed.split('.').next().unwrap_or("").trim_end().to_ascii_uppercase();
        let device = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL" | "CONIN$" | "CONOUT$")
            || matches!(stem.as_bytes(), [b'C',b'O',b'M',b'1'..=b'9'] | [b'L',b'P',b'T',b'1'..=b'9']);
        let prefix = if device { "_" } else { "" };
        let end = trimmed.floor_char_boundary(FILENAME_BUDGET - prefix.len());
        format!("{prefix}{}", trimmed[..end].trim_end_matches(['.', ' ']))
    }
}

/// 在目标目录下生成不覆写已有文件的本地路径（保留 `.tar.gz` 等双扩展名，如 `logs (1).tar.gz`）。
pub fn unique_local_path(dir: &Path, filename: &str) -> PathBuf {
    let safe = sanitize_local_filename(filename);
    let initial = dir.join(&safe);
    if !initial.exists() {
        return initial;
    }
    let (stem, ext) = split_compound_ext(&safe);
    for idx in 1..=9999 {
        let candidate = if ext.is_empty() {
            dir.join(format!("{stem} ({idx})"))
        } else {
            dir.join(format!("{stem} ({idx}){ext}"))
        };
        if !candidate.exists() {
            return candidate;
        }
    }
    let nonce = &uuid::Uuid::new_v4().simple().to_string()[..8];
    if ext.is_empty() {
        dir.join(format!("{stem}-{nonce}"))
    } else {
        dir.join(format!("{stem}-{nonce}{ext}"))
    }
}

fn split_compound_ext(name: &str) -> (&str, &str) {
    let lower = name.to_ascii_lowercase();
    for compound in [".tar.gz", ".tar.bz2", ".tar.xz", ".tar.zst"] {
        if lower.ends_with(compound) && name.len() > compound.len() {
            let cut = name.len() - compound.len();
            return (&name[..cut], &name[cut..]);
        }
    }
    match name.rfind('.') {
        Some(pos) if pos > 0 => (&name[..pos], &name[pos..]),
        _ => (name, ""),
    }
}

/// 校验本地文件打开/定位请求是否位于受信任下载目录或本次下载白名单内，防止任意本机路径越权打开。
pub fn is_allowed_local_open_path(target: &Path, download_dir: &Path, recorded: &HashSet<PathBuf>) -> bool {
    let Ok(canon_target) = std::fs::canonicalize(target) else {
        return false;
    };
    if recorded.contains(&canon_target) {
        return true;
    }
    if let Ok(canon_dir) = std::fs::canonicalize(download_dir) {
        return canon_target.starts_with(&canon_dir);
    }
    false
}

/// 将远端单个 SFTP 文件通过 1~4 路连接直接流式落盘到本地目录（原子临时文件，零浏览器弹窗，支持随时取消）。
pub fn download_sftp_file_to_disk(
    sessions: &[Session],
    remote_path: &str,
    dest_dir: &Path,
    filename: &str,
    total_size: u64,
    cancel: &AtomicBool,
    mut on_progress: impl FnMut(u64) + Send,
) -> DiskDownloadResult {
    if sessions.is_empty() {
        return DiskDownloadResult::Failed(0, "无可用传输连接".into());
    }
    if let Err(err) = std::fs::create_dir_all(dest_dir) {
        return DiskDownloadResult::Failed(0, format!("无法创建下载目录: {err}"));
    }
    let safe_name = sanitize_local_filename(filename);
    let staging = dest_dir.join(format!(".{safe_name}.tianshell-dl-{}", uuid::Uuid::new_v4().simple()));
    let result = if sessions.len() <= 1 || total_size < PARALLEL_THRESHOLD_BYTES {
        download_single_to_staging(&sessions[0], remote_path, &staging, total_size, cancel, &mut on_progress)
    } else {
        download_parallel_to_staging(sessions, remote_path, &staging, total_size, cancel, &mut on_progress)
    };
    match result {
        Ok(bytes) => {
            let final_path = unique_local_path(dest_dir, &safe_name);
            match std::fs::rename(&staging, &final_path) {
                Ok(()) => DiskDownloadResult::Completed { local_path: final_path, bytes },
                Err(err) => {
                    let _ = std::fs::remove_file(&staging);
                    DiskDownloadResult::Failed(bytes, format!("落盘重命名失败: {err}"))
                }
            }
        }
        Err((bytes, true, _)) => {
            let _ = std::fs::remove_file(&staging);
            DiskDownloadResult::Cancelled(bytes)
        }
        Err((bytes, false, err)) => {
            let _ = std::fs::remove_file(&staging);
            DiskDownloadResult::Failed(bytes, err)
        }
    }
}

fn download_single_to_staging(
    session: &Session,
    remote_path: &str,
    staging: &Path,
    total_size: u64,
    cancel: &AtomicBool,
    on_progress: &mut impl FnMut(u64),
) -> Result<u64, (u64, bool, String)> {
    let sftp = session.sftp().map_err(|e| (0, false, e.to_string()))?;
    let mut rf = sftp.open(Path::new(remote_path)).map_err(|e| (0, false, e.to_string()))?;
    let mut lf = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(staging)
        .map_err(|e| (0, false, e.to_string()))?;
    let mut win = AdaptiveWindow::for_download();
    let mut buf = vec![0u8; win.current()];
    let mut sent = 0u64;
    loop {
        if cancel.load(Ordering::Relaxed) {
            return Err((sent, true, "用户已取消下载".into()));
        }
        if buf.len() != win.current() {
            buf.resize(win.current(), 0);
        }
        let started = Instant::now();
        let n = rf.read(&mut buf).map_err(|e| (sent, false, e.to_string()))?;
        if n == 0 {
            break;
        }
        lf.write_all(&buf[..n]).map_err(|e| (sent, false, e.to_string()))?;
        sent = sent.saturating_add(n as u64);
        win.record(n, started.elapsed());
        on_progress(sent.min(total_size.max(sent)));
    }
    lf.flush().map_err(|e| (sent, false, e.to_string()))?;
    Ok(sent)
}

fn download_parallel_to_staging(
    sessions: &[Session],
    remote_path: &str,
    staging: &Path,
    total_size: u64,
    cancel: &AtomicBool,
    on_progress: &mut impl FnMut(u64),
) -> Result<u64, (u64, bool, String)> {
    let init_file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(staging)
        .map_err(|e| (0, false, e.to_string()))?;
    init_file.set_len(total_size).map_err(|e| (0, false, e.to_string()))?;
    drop(init_file);

    let segments = plan_segments(0, total_size, PARALLEL_BLOCK_BYTES * 2);
    let next_idx = AtomicUsize::new(0);
    let downloaded = AtomicU64::new(0);
    let failed = AtomicBool::new(false);
    let first_err: Mutex<Option<String>> = Mutex::new(None);
    let done_workers = AtomicBool::new(false);

    std::thread::scope(|scope| {
        let mut handles = Vec::with_capacity(sessions.len());
        for sess in sessions {
            let segs = &segments;
            let next_ref = &next_idx;
            let dl_ref = &downloaded;
            let fail_ref = &failed;
            let err_ref = &first_err;
            handles.push(scope.spawn(move || {
                let step: Result<(), String> = (|| {
                    let sftp = sess.sftp().map_err(|e| e.to_string())?;
                    let mut rf = sftp.open(Path::new(remote_path)).map_err(|e| e.to_string())?;
                    let mut lf = std::fs::OpenOptions::new().write(true).open(staging).map_err(|e| e.to_string())?;
                    let mut win = AdaptiveWindow::for_download();
                    let mut buf = vec![0u8; win.current()];
                    while !cancel.load(Ordering::Relaxed) && !fail_ref.load(Ordering::Relaxed) {
                        let idx = next_ref.fetch_add(1, Ordering::Relaxed);
                        let Some(seg) = segs.get(idx) else { break };
                        rf.seek(SeekFrom::Start(seg.offset)).map_err(|e| e.to_string())?;
                        lf.seek(SeekFrom::Start(seg.offset)).map_err(|e| e.to_string())?;
                        let mut left = seg.len;
                        while left > 0 {
                            if cancel.load(Ordering::Relaxed) || fail_ref.load(Ordering::Relaxed) {
                                return Ok(());
                            }
                            if buf.len() != win.current() {
                                buf.resize(win.current(), 0);
                            }
                            let want = (left as usize).min(buf.len());
                            let started = Instant::now();
                            let n = rf.read(&mut buf[..want]).map_err(|e| e.to_string())?;
                            if n == 0 {
                                return Err("远端文件在并行下载期间发生截断".into());
                            }
                            lf.write_all(&buf[..n]).map_err(|e| e.to_string())?;
                            left -= n as u64;
                            dl_ref.fetch_add(n as u64, Ordering::Relaxed);
                            win.record(n, started.elapsed());
                        }
                    }
                    Ok(())
                })();
                if let Err(err) = step {
                    fail_ref.store(true, Ordering::Relaxed);
                    let mut guard = lock(err_ref);
                    if guard.is_none() {
                        *guard = Some(err);
                    }
                }
            }));
        }
        // 主线程以 80ms 节拍安全上报总进度，避免多线程争抢进度回调。
        while !done_workers.load(Ordering::Relaxed) {
            on_progress(downloaded.load(Ordering::Relaxed));
            if handles.iter().all(|h| h.is_finished()) {
                done_workers.store(true, Ordering::Relaxed);
                break;
            }
            std::thread::sleep(Duration::from_millis(80));
        }
    });

    let sent = downloaded.load(Ordering::Relaxed);
    if cancel.load(Ordering::Relaxed) {
        return Err((sent, true, "用户已取消下载".into()));
    }
    if let Some(err) = first_err.into_inner().ok().flatten() {
        return Err((sent, false, err));
    }
    Ok(sent)
}

/// 将远端 `tar` 归档输出流直接落盘至本地目录（支持 `.tar.gz` 与免压缩 `.tar`，取消自动清理临时文件）。
pub fn download_archive_to_disk(
    session: &Session,
    command: &str,
    dest_dir: &Path,
    filename: &str,
    cancel: &AtomicBool,
    mut on_progress: impl FnMut(u64),
) -> DiskDownloadResult {
    if let Err(err) = std::fs::create_dir_all(dest_dir) {
        return DiskDownloadResult::Failed(0, format!("无法创建下载目录: {err}"));
    }
    let safe_name = sanitize_local_filename(filename);
    let staging = dest_dir.join(format!(".{safe_name}.tianshell-dl-{}", uuid::Uuid::new_v4().simple()));
    let mut sent = 0u64;
    let step: Result<(), (bool, String)> = (|| {
        let mut lf = std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&staging)
            .map_err(|e| (false, e.to_string()))?;
        session.set_blocking(true);
        let mut channel = session.channel_session().map_err(|e| (false, e.to_string()))?;
        channel.exec(command).map_err(|e| (false, format!("执行远端打包失败: {e}")))?;
        session.set_blocking(false);
        let mut buf = vec![0u8; MIN_WINDOW_BYTES];
        let mut err_buf = [0u8; 1024];
        let mut stderr = String::new();
        loop {
            if cancel.load(Ordering::Relaxed) {
                session.set_blocking(true);
                return Err((true, "用户已取消打包下载".into()));
            }
            let mut idle = true;
            match channel.read(&mut buf) {
                Ok(0) => {}
                Ok(n) => {
                    idle = false;
                    lf.write_all(&buf[..n]).map_err(|e| {
                        session.set_blocking(true);
                        (false, e.to_string())
                    })?;
                    sent = sent.saturating_add(n as u64);
                    on_progress(sent);
                }
                Err(e) if e.kind() == ErrorKind::WouldBlock => {}
                Err(e) => {
                    session.set_blocking(true);
                    return Err((false, e.to_string()));
                }
            }
            {
                let mut stderr_stream = channel.stderr();
                match stderr_stream.read(&mut err_buf) {
                    Ok(0) => {}
                    Ok(n) => {
                        idle = false;
                        if stderr.len() < 1024 {
                            let take = n.min(1024 - stderr.len());
                            stderr.push_str(&String::from_utf8_lossy(&err_buf[..take]));
                        }
                    }
                    Err(e) if e.kind() == ErrorKind::WouldBlock => {}
                    Err(e) => {
                        session.set_blocking(true);
                        return Err((false, e.to_string()));
                    }
                }
            }
            if channel.eof() && idle {
                break;
            }
            if idle {
                std::thread::sleep(Duration::from_millis(10));
            }
        }
        session.set_blocking(true);
        channel.wait_close().ok();
        let exit_code = channel.exit_status().unwrap_or(-1);
        if let Some(msg) = archive_failure(exit_code, &stderr) {
            return Err((false, msg));
        }
        lf.flush().map_err(|e| (false, e.to_string()))?;
        Ok(())
    })();

    match step {
        Ok(()) => {
            let final_path = unique_local_path(dest_dir, &safe_name);
            match std::fs::rename(&staging, &final_path) {
                Ok(()) => DiskDownloadResult::Completed { local_path: final_path, bytes: sent },
                Err(err) => {
                    let _ = std::fs::remove_file(&staging);
                    DiskDownloadResult::Failed(sent, format!("落盘重命名失败: {err}"))
                }
            }
        }
        Err((true, _)) => {
            let _ = std::fs::remove_file(&staging);
            DiskDownloadResult::Cancelled(sent)
        }
        Err((false, err)) => {
            let _ = std::fs::remove_file(&staging);
            DiskDownloadResult::Failed(sent, err)
        }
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
    pub pending_offsets: Mutex<BTreeSet<u64>>,
    pub completed_offsets: Mutex<BTreeSet<u64>>,
    pub last_activity: Mutex<Instant>,
    pub speed: Mutex<SpeedMeter>,
    pub last_emit: Mutex<Instant>,
}

impl ChunkUploadSession {
    pub fn touch(&self) {
        *lock(&self.last_activity) = Instant::now();
    }

    /// 分片只允许固定边界，最后一片按剩余字节数计算。
    pub fn reserve(&self, offset: u64) -> Result<u64, &'static str> {
        if offset >= self.total || !offset.is_multiple_of(self.chunk_size) {
            return Err("分片位置无效，请重新选择文件。");
        }
        let mut pending = lock(&self.pending_offsets);
        if lock(&self.completed_offsets).contains(&offset) || !pending.insert(offset) {
            return Err("分片已提交或仍在写入，请刷新进度。");
        }
        self.touch();
        Ok(self.chunk_size.min(self.total - offset))
    }

    /// 只有实际写满的分片才能计入覆盖范围。
    pub fn finish_chunk(&self, offset: u64, success: bool) {
        let mut pending = lock(&self.pending_offsets);
        if pending.remove(&offset) && success {
            lock(&self.completed_offsets).insert(offset);
        }
        self.touch();
    }

    /// 偏移已在 reserve 验证且去重，因此计数和字节数都应吻合。
    fn complete(&self) -> bool {
        let pending = lock(&self.pending_offsets);
        pending.is_empty() && self.transferred.load(Ordering::Relaxed) == self.total
            && lock(&self.completed_offsets).len() as u64 == self.total.div_ceil(self.chunk_size)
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

    /// 核对所属会话和覆盖范围后才移除，防止错误请求破坏仍在进行的上传。
    pub fn take(&self, id: &str, owner: &str, complete: bool) -> Result<Arc<ChunkUploadSession>, &'static str> {
        let mut guard = lock(&self.inner);
        let session = guard.get(id).ok_or("上传任务不存在，请刷新传输列表。")?;
        if session.session_id != owner {
            return Err("上传会话不匹配，请切回原终端。");
        }
        if complete && !session.complete() {
            return Err("文件分片尚未完整写入，请继续上传缺失的分片。");
        }
        guard.remove(id).ok_or("上传任务已结束，请刷新传输列表。")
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

    #[test]
    fn unique_local_path_preserves_compound_ext_and_sanitizes_name() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(sanitize_local_filename("a/b/c:bad*name?.tar.gz"), "c_bad_name_.tar.gz");
        assert_eq!(sanitize_local_filename(".."), "download.bin");
        assert_eq!(sanitize_local_filename("CON.txt"), "_CON.txt");
        assert_eq!(sanitize_local_filename("lpt1.log"), "_lpt1.log");
        assert!(sanitize_local_filename(&"中".repeat(300)).len() <= 240);

        let p0 = unique_local_path(dir.path(), "backup.tar.gz");
        assert_eq!(p0.file_name().unwrap(), "backup.tar.gz");
        std::fs::write(&p0, b"1").unwrap();

        let p1 = unique_local_path(dir.path(), "backup.tar.gz");
        assert_eq!(p1.file_name().unwrap(), "backup (1).tar.gz");
        std::fs::write(&p1, b"2").unwrap();

        let p2 = unique_local_path(dir.path(), "backup.tar.gz");
        assert_eq!(p2.file_name().unwrap(), "backup (2).tar.gz");
    }

    #[test]
    fn is_allowed_local_open_path_blocks_paths_outside_download_dir() {
        let dl_dir = tempfile::tempdir().unwrap();
        let other_dir = tempfile::tempdir().unwrap();
        let ok_file = dl_dir.path().join("ok.tar");
        let outside_file = other_dir.path().join("secret.txt");
        std::fs::write(&ok_file, b"ok").unwrap();
        std::fs::write(&outside_file, b"no").unwrap();

        let mut recorded = HashSet::new();
        assert!(is_allowed_local_open_path(&ok_file, dl_dir.path(), &recorded));
        assert!(!is_allowed_local_open_path(&outside_file, dl_dir.path(), &recorded));
        assert!(!is_allowed_local_open_path(
            &dl_dir.path().join("..").join(other_dir.path().file_name().unwrap()).join("secret.txt"),
            dl_dir.path(),
            &recorded
        ));

        recorded.insert(std::fs::canonicalize(&outside_file).unwrap());
        assert!(is_allowed_local_open_path(&outside_file, dl_dir.path(), &recorded));
    }
}

#[test]
fn chunks_require_exact_coverage_and_owner() {
    let session = Arc::new(ChunkUploadSession {
        upload_id: "u".into(), session_id: "s".into(), host_id: "h".into(),
        remote_path: "a".into(), staging_path: "b".into(), target_path: "a".into(),
        target_mode: None, filename: "a".into(), total: 7, chunk_size: 4,
        cancel: Default::default(), transferred: Default::default(), pending_offsets: Default::default(),
        completed_offsets: Default::default(), last_activity: Mutex::new(Instant::now()),
        last_emit: Mutex::new(Instant::now()), speed: Mutex::new(SpeedMeter::new(Instant::now())),
    });
    let uploads = ChunkUploadRegistry::new();
    uploads.insert(session.clone()).unwrap();
    assert!(session.reserve(3).is_err());
    assert_eq!(session.reserve(4), Ok(3));
    assert!(session.reserve(4).is_err());
    session.finish_chunk(4, true);
    session.transferred.store(7, Ordering::Relaxed);
    assert!(uploads.take("u", "s", true).is_err());
    assert_eq!(session.reserve(0), Ok(4));
    session.finish_chunk(0, true);
    assert!(uploads.take("u", "other", true).is_err());
    assert!(uploads.take("u", "s", true).is_ok());
}
