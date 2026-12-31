//! Two libssh2 sessions per interactive tab, each owned by one thread.
//!
//! libssh2 sessions are not safe to use from two threads. A blocking exec or
//! SFTP transfer on the session that owns the shell also stops PTY reads and
//! writes until it returns, because that work used to be a `Call` on the same
//! actor. The shell therefore has its own session and a mailbox that can only
//! write, resize, or close. Metrics and SFTP use a second session — same
//! login, not a second tab — and a separate actor. A probe, a directory
//! listing, or a transfer can occupy only that second actor.

use bytes::Bytes;
use ssh2::Session;
use std::collections::{HashMap, VecDeque};
use std::io::Write;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, SyncSender};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::sync::broadcast;
use crate::util::lock;

mod shell;
pub use shell::PtySsh;

enum PtyMsg {
    Write(Vec<u8>),
    Resize(u32, u32),
    Close,
}

/// 终端输出直接携带原始字节，控制消息保留已经序列化好的 JSON 文本。
/// 这样热路径不再为每个 PTY 分块做 Base64 + JSON 编解码，也避免前端逐块 JSON.parse。
#[derive(Debug, Clone)]
pub enum HubEvent {
    Text(String),
    Term { seq: u64, session_id: Arc<str>, data: Bytes },
}

impl HubEvent {
    pub fn text(value: impl Into<String>) -> Self {
        Self::Text(value.into())
    }
}

/// 每个会话保留的有界原始输出，用于新连接回放和 WebSocket 积压后的精确重同步。
pub(crate) struct ReplaySnapshot {
    pub bytes: Vec<u8>,
    pub last_seq: u64,
    pub truncated: bool,
}

#[derive(Default)]
struct ReplayBuffer {
    chunks: VecDeque<Bytes>,
    len: usize,
    last_seq: u64,
    truncated: bool,
}

#[derive(Default)]
struct ReplayStore {
    next_seq: u64,
    sessions: HashMap<String, ReplayBuffer>,
}

/// 统一的事件总线：给每条终端输出分配递增序号、同步更新回放缓冲，再广播给订阅者。
/// 回放缓冲在广播之前更新，因此任何已广播事件都能在回放中精确找到对应字节。
pub struct EventBus {
    tx: broadcast::Sender<HubEvent>,
    replay: Mutex<ReplayStore>,
}

impl EventBus {
    pub fn new(capacity: usize) -> Arc<Self> {
        let (tx, _) = broadcast::channel(capacity);
        Arc::new(Self { tx, replay: Mutex::new(ReplayStore::default()) })
    }

    pub fn subscribe(&self) -> broadcast::Receiver<HubEvent> {
        self.tx.subscribe()
    }

    pub fn send_text(&self, text: String) {
        let _ = self.tx.send(HubEvent::Text(text));
    }

    pub fn send_term(&self, session_id: &str, bytes: &[u8]) {
        if bytes.is_empty() {
            return;
        }
        let data = Bytes::copy_from_slice(bytes);
        let seq = {
            let mut store = lock(&self.replay);
            store.next_seq = store.next_seq.wrapping_add(1);
            let seq = store.next_seq;
            let entry = store.sessions.entry(session_id.to_string()).or_default();
            let mut chunk = data.clone();
            if chunk.len() > MAX_REPLAY_BYTES {
                chunk = chunk.slice(chunk.len() - MAX_REPLAY_BYTES..);
                entry.truncated = true;
            }
            entry.len += chunk.len();
            entry.chunks.push_back(chunk);
            while entry.len > MAX_REPLAY_BYTES {
                let Some(front) = entry.chunks.pop_front() else { break };
                entry.len = entry.len.saturating_sub(front.len());
                entry.truncated = true;
            }
            entry.last_seq = seq;
            seq
        };
        send_when_room(
            &self.tx,
            HubEvent::Term { seq, session_id: Arc::from(session_id), data },
            EVENT_BUS_CAPACITY,
        );
    }

    pub(crate) fn replay_session(&self, session_id: &str) -> Option<ReplaySnapshot> {
        let store = lock(&self.replay);
        let buffer = store.sessions.get(session_id)?;
        let mut bytes = Vec::with_capacity(buffer.len);
        for chunk in &buffer.chunks {
            bytes.extend_from_slice(chunk);
        }
        Some(ReplaySnapshot {
            bytes,
            last_seq: buffer.last_seq,
            truncated: buffer.truncated,
        })
    }

    pub(crate) fn forget_session(&self, session_id: &str) {
        lock(&self.replay).sessions.remove(session_id);
    }
}

enum ActorMsg<J> {
    Job(J),
    Close,
}

type SideJob = Box<dyn FnOnce(&Session) + Send>;

#[derive(Clone)]
pub struct SideSsh {
    tx: SyncSender<ActorMsg<SideJob>>,
}

impl SideSsh {
    pub fn spawn(session: Session, id: String) -> Self {
        const MAX_PENDING: usize = 64;
        let (tx, rx) = mpsc::sync_channel(MAX_PENDING);
        std::thread::Builder::new()
            .name(format!("ssh-side-{id}"))
            .spawn(move || side_actor(session, rx))
            .expect("无法启动 SSH 监控线程");
        Self { tx }
    }

    pub fn call<T: Send + 'static>(
        &self,
        op: impl FnOnce(&Session) -> T + Send + 'static,
    ) -> Result<T, String> {
        self.call_with_timeout(Duration::from_secs(30), op)
    }

    pub fn call_with_timeout<T: Send + 'static>(
        &self,
        timeout: Duration,
        op: impl FnOnce(&Session) -> T + Send + 'static,
    ) -> Result<T, String> {
        let (reply_tx, reply_rx) = mpsc::channel();
        let deadline = std::time::Instant::now() + timeout;
        let job: SideJob = Box::new(move |session| {
            if std::time::Instant::now() >= deadline { return; }
            let _ = reply_tx.send(op(session));
        });
        self.tx
            .try_send(ActorMsg::Job(job))
            .map_err(|err| match err {
                mpsc::TrySendError::Full(_) => "SSH 后台队列已满，请稍后再试。",
                mpsc::TrySendError::Disconnected(_) => "SSH 会话已经关闭，请重新连接。",
            }.to_string())?;
        reply_rx.recv_timeout(timeout).map_err(|err| match err {
            RecvTimeoutError::Timeout => "SSH 等待超时，操作结果未确认，请先核对状态再重试。".to_string(),
            RecvTimeoutError::Disconnected => "SSH 会话已经关闭".to_string(),
        })
    }

    /// 用于大文件上传/下载/打包等长耗时流式操作，不受 30 秒短请求墙钟上限限制，由调用方取消令牌控制终止。
    pub fn call_unbounded<T: Send + 'static>(
        &self,
        op: impl FnOnce(&Session) -> T + Send + 'static,
    ) -> Result<T, String> {
        let (reply_tx, reply_rx) = mpsc::channel();
        let job: SideJob = Box::new(move |session| {
            let _ = reply_tx.send(op(session));
        });
        self.tx
            .try_send(ActorMsg::Job(job))
            .map_err(|err| match err {
                mpsc::TrySendError::Full(_) => "SSH 后台队列已满，请稍后再试。",
                mpsc::TrySendError::Disconnected(_) => "SSH 会话已经关闭，请重新连接。",
            }.to_string())?;
        reply_rx.recv().map_err(|_| "SSH 会话已经关闭".to_string())
    }

    pub fn close(&self) {
        let _ = self.tx.send(ActorMsg::Close);
    }
}

/// 工作台事件总线的容量。必须是 2 的幂，和 tokio 广播实际使用的长度一致。
pub(crate) const EVENT_BUS_CAPACITY: usize = 256;
/// 给指标、目录变更这些控制事件留出的空位。终端字节把队列顶满时，广播会丢掉最旧的一条。
const EVENT_BUS_HEADROOM: usize = 16;
const EVENT_BUS_WAIT_SPINS: u32 = 200;
const EVENT_BUS_WAIT_STEP: Duration = Duration::from_millis(2);

/// 队列离容量只剩预留空位时，终端输出要等一等，而不是把已经读到的字节挤掉。
pub(crate) fn bus_is_congested(queued: usize, capacity: usize) -> bool {
    if capacity == 0 {
        return false;
    }
    let limit = capacity.saturating_sub(EVENT_BUS_HEADROOM).max(1);
    queued >= limit
}

const MAX_REPLAY_BYTES: usize = 2 * 1024 * 1024;

fn send_when_room(events: &broadcast::Sender<HubEvent>, payload: HubEvent, capacity: usize) {
    let mut spins = 0;
    while bus_is_congested(events.len(), capacity) {
        if events.receiver_count() == 0 || spins >= EVENT_BUS_WAIT_SPINS {
            break;
        }
        spins += 1;
        std::thread::sleep(EVENT_BUS_WAIT_STEP);
    }
    let _ = events.send(payload);
}

pub(crate) fn emit_data(events: &EventBus, session_id: &str, bytes: &[u8]) {
    events.send_term(session_id, bytes);
}

pub(crate) enum DrainResult {
    Closed,
    Idle,
    /// 本次读到了字节；`more` 为 true 表示读满本轮预算，应该立即继续排空而不进入等待。
    Data { bytes: usize, more: bool },
}

trait ShellIo {
    fn set_blocking(&mut self, blocking: bool);
    fn drain(&mut self) -> DrainResult;
    /// 由同一个线程串行发送按键并读取回显。
    fn writer(&mut self) -> &mut dyn Write;
    fn resize(&mut self, cols: u32, rows: u32);
    fn send_keepalive(&mut self) {}
    /// 停止处理后续按键，保留写入失败原因以便提示用户。
    fn shutdown(&mut self, error: Option<std::io::Error>);
}

/// 依次处理 SSH 回显和按键，写失败时不重放可能已送达的输入。
fn pty_actor_loop<I: ShellIo>(mut io: I, rx: Receiver<PtyMsg>, stop: Arc<AtomicBool>) {
    io.set_blocking(false);
    let mut last_keepalive = std::time::Instant::now();
    let write_error = loop {
        if stop.load(Ordering::Relaxed) {
            break None;
        }
        let (recent_output, more_output) = match io.drain() {
            DrainResult::Closed => break None,
            DrainResult::Idle => (false, false),
            DrainResult::Data { bytes, more } => (bytes > 0, more),
        };
        if last_keepalive.elapsed() >= Duration::from_secs(20) {
            io.send_keepalive();
            last_keepalive = std::time::Instant::now();
        }
        // 远端仍有数据可读时立即继续读取，避免把连续输出拆成 12ms 一次的慢速轮询；
        // 同时用 try_recv 保证用户输入不会被大量输出长期饿死。
        let msg: Result<PtyMsg, RecvTimeoutError> = if more_output {
            match rx.try_recv() {
                Ok(msg) => Ok(msg),
                Err(std::sync::mpsc::TryRecvError::Empty) => continue,
                Err(std::sync::mpsc::TryRecvError::Disconnected) => Err(RecvTimeoutError::Disconnected),
            }
        } else {
            let wait = if recent_output {
                Duration::from_millis(2)
            } else {
                Duration::from_millis(12)
            };
            rx.recv_timeout(wait)
        };
        match msg {
            Ok(PtyMsg::Write(data)) => {
                io.set_blocking(true);
                // libssh2 写入时也可能收包。flush 会丢弃这些未读回显，导致光标错位。
                if let Err(err) = io.writer().write_all(&data) {
                    break Some(err);
                }
                io.set_blocking(false);
            }
            Ok(PtyMsg::Resize(cols, rows)) => {
                io.set_blocking(true);
                io.resize(cols, rows);
                io.set_blocking(false);
            }
            Ok(PtyMsg::Close) | Err(RecvTimeoutError::Disconnected) => break None,
            Err(RecvTimeoutError::Timeout) => {}
        }
    };
    io.set_blocking(true);
    io.shutdown(write_error);
}

const SIDE_KEEPALIVE_INTERVAL: Duration = Duration::from_secs(20);

fn side_actor(session: Session, rx: Receiver<ActorMsg<SideJob>>) {
    session.set_blocking(true);
    // 侧通道空闲超过 20 秒自动发送 SSH Keepalive，避免被 NAT/防火墙掐断导致 SFTP 或 MCP 首次复用失败。
    side_actor_loop_with_keepalive(
        rx,
        SIDE_KEEPALIVE_INTERVAL,
        |job| job(&session),
        || {
            let _ = session.keepalive_send();
        },
    );
}

#[cfg(test)]
fn side_actor_loop<J>(rx: Receiver<ActorMsg<J>>, run: impl FnMut(J)) {
    side_actor_loop_with_keepalive(rx, SIDE_KEEPALIVE_INTERVAL, run, || {});
}

fn side_actor_loop_with_keepalive<J>(
    rx: Receiver<ActorMsg<J>>,
    keepalive_interval: Duration,
    mut run: impl FnMut(J),
    mut on_keepalive: impl FnMut(),
) {
    loop {
        match rx.recv_timeout(keepalive_interval) {
            Ok(ActorMsg::Job(job)) => run(job),
            Ok(ActorMsg::Close) | Err(RecvTimeoutError::Disconnected) => break,
            Err(RecvTimeoutError::Timeout) => on_keepalive(),
        }
    }
}

#[cfg(test)]
mod tests;
