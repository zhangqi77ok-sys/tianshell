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
use std::io::Write;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, SyncSender};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::broadcast;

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
    Term { session_id: Arc<str>, data: Bytes },
}

impl HubEvent {
    pub fn text(value: impl Into<String>) -> Self {
        Self::Text(value.into())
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

pub(crate) fn emit_data(events: &broadcast::Sender<HubEvent>, session_id: &str, bytes: &[u8]) {
    if bytes.is_empty() {
        return;
    }
    let payload = HubEvent::Term {
        session_id: Arc::from(session_id),
        data: Bytes::copy_from_slice(bytes),
    };
    send_when_room(events, payload, EVENT_BUS_CAPACITY);
}

trait ShellIo {
    fn set_blocking(&mut self, blocking: bool);
    fn drain(&mut self) -> bool;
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
        if stop.load(Ordering::Relaxed) || !io.drain() {
            break None;
        }
        if last_keepalive.elapsed() >= Duration::from_secs(20) {
            io.send_keepalive();
            last_keepalive = std::time::Instant::now();
        }
        match rx.recv_timeout(Duration::from_millis(12)) {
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
