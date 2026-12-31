//! 交互终端独占 PTY SSH 会话，文件传输、目录、监控和 MCP 可并发操作共享独立的辅助连接池。
//!
//! libssh2 会话不是线程安全的。过去每个标签只有一条侧通道 actor，目录列举、监控探针和 MCP
//! 调用会互相排队；现在所有非 PTY 操作从共享连接池各借独立连接，PTY 线程只负责终端读写。

use bytes::Bytes;
use std::collections::{HashMap, VecDeque};
use std::io::Write;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex, OnceLock};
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
///
/// 屏幕解析线程（pump）走独立无损通道，不再依赖有界广播队列；PTY 线程发送事件永不等待
/// 慢 WebSocket 订阅者。广播队列满时 tokio 自动丢弃最旧事件，慢订阅者收到 `Lagged` 后
/// 通过回放缓冲重同步。
pub struct EventBus {
    tx: broadcast::Sender<HubEvent>,
    replay: Mutex<ReplayStore>,
    pump: OnceLock<mpsc::Sender<HubEvent>>,
}

impl EventBus {
    pub fn new(capacity: usize) -> Arc<Self> {
        let (tx, _) = broadcast::channel(capacity);
        Arc::new(Self {
            tx,
            replay: Mutex::new(ReplayStore::default()),
            pump: OnceLock::new(),
        })
    }

    /// 注册终端屏幕解析的无损接收端；只允许注册一次。
    pub fn set_pump(&self, tx: mpsc::Sender<HubEvent>) {
        let _ = self.pump.set(tx);
    }

    pub fn subscribe(&self) -> broadcast::Receiver<HubEvent> {
        self.tx.subscribe()
    }

    fn dispatch(&self, event: HubEvent) {
        if let Some(pump) = self.pump.get() {
            let _ = pump.send(event.clone());
        }
        // 非阻塞：队列满时由 tokio 覆盖最旧事件，慢订阅者靠 replay 重同步。
        let _ = self.tx.send(event);
    }

    pub fn send_text(&self, text: String) {
        self.dispatch(HubEvent::Text(text));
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
        self.dispatch(HubEvent::Term { seq, session_id: Arc::from(session_id), data });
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

/// 工作台事件总线的容量。必须是 2 的幂，和 tokio 广播实际使用的长度一致。
pub(crate) const EVENT_BUS_CAPACITY: usize = 256;

const MAX_REPLAY_BYTES: usize = 2 * 1024 * 1024;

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

#[cfg(test)]
mod tests;
