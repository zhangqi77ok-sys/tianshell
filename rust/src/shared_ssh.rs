//! Two libssh2 sessions per interactive tab, each owned by one thread.
//!
//! libssh2 sessions are not safe to use from two threads. A blocking exec or
//! SFTP transfer on the session that owns the shell also stops PTY reads and
//! writes until it returns, because that work used to be a `Call` on the same
//! actor. The shell therefore has its own session and a mailbox that can only
//! write, resize, or close. Metrics and SFTP use a second session — same
//! login, not a second tab — and a separate actor. A probe, a directory
//! listing, or a transfer can occupy only that second actor.

use base64::Engine;
use serde_json::json;
use ssh2::{Channel, Session};
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::broadcast;

enum PtyMsg {
    Write(Vec<u8>),
    Resize(u32, u32),
    Close,
}

enum ActorMsg<J> {
    Job(J),
    Close,
}

type SideJob = Box<dyn FnOnce(&Session) + Send>;

#[derive(Clone)]
pub struct PtySsh {
    tx: Sender<PtyMsg>,
}

#[derive(Clone)]
pub struct SideSsh {
    tx: Sender<ActorMsg<SideJob>>,
}

impl PtySsh {
    pub fn spawn(
        session: Session,
        channel: Channel,
        events: broadcast::Sender<String>,
        id: String,
        stop: Arc<AtomicBool>,
    ) -> Self {
        let (tx, rx) = mpsc::channel();
        std::thread::Builder::new()
            .name(format!("ssh-{id}"))
            .spawn(move || {
                let shell = SshShell {
                    session,
                    channel,
                    events,
                    id,
                    buf: [0u8; 8192],
                };
                pty_actor_loop(shell, rx, stop);
            })
            .expect("无法启动 SSH 会话线程");
        Self { tx }
    }

    pub fn write(&self, data: &[u8]) -> bool {
        self.tx.send(PtyMsg::Write(data.to_vec())).is_ok()
    }

    pub fn resize(&self, cols: u32, rows: u32) {
        let _ = self.tx.send(PtyMsg::Resize(cols, rows));
    }

    pub fn close(&self) {
        let _ = self.tx.send(PtyMsg::Close);
    }
}

impl SideSsh {
    pub fn spawn(session: Session, id: String) -> Self {
        let (tx, rx) = mpsc::channel();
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
        let job: SideJob = Box::new(move |session| {
            let _ = reply_tx.send(op(session));
        });
        self.tx
            .send(ActorMsg::Job(job))
            .map_err(|_| "SSH 会话已经关闭".to_string())?;
        reply_rx.recv_timeout(timeout).map_err(|err| match err {
            RecvTimeoutError::Timeout => "SSH 后台操作超时，请检查网络连接".to_string(),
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
            .send(ActorMsg::Job(job))
            .map_err(|_| "SSH 会话已经关闭".to_string())?;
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

fn send_when_room(events: &broadcast::Sender<String>, payload: String, capacity: usize) {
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

pub(crate) fn emit_data(events: &broadcast::Sender<String>, session_id: &str, bytes: &[u8]) {
    let data = base64::engine::general_purpose::STANDARD.encode(bytes);
    send_when_room(
        events,
        json!({"type": "term:data", "sessionId": session_id, "data": data}).to_string(),
        EVENT_BUS_CAPACITY,
    );
}

trait ShellIo {
    fn set_blocking(&mut self, blocking: bool);
    fn drain(&mut self) -> bool;
    fn write_all(&mut self, data: &[u8]);
    fn resize(&mut self, cols: u32, rows: u32);
    fn send_keepalive(&mut self) {}
    fn shutdown(&mut self);
}

struct SshShell {
    session: Session,
    channel: Channel,
    events: broadcast::Sender<String>,
    id: String,
    buf: [u8; 8192],
}

impl ShellIo for SshShell {
    fn set_blocking(&mut self, blocking: bool) {
        self.session.set_blocking(blocking);
    }

    fn drain(&mut self) -> bool {
        drain_shell(&mut self.channel, &mut self.buf, &self.events, &self.id)
    }

    fn write_all(&mut self, data: &[u8]) {
        let _ = self.channel.write_all(data);
        let _ = self.channel.flush();
    }

    fn resize(&mut self, cols: u32, rows: u32) {
        if let Err(err) = self.channel.request_pty_size(cols, rows, None, None) {
            eprintln!("[ssh-{}] 调整 PTY 尺寸 ({}x{}) 失败: {err}", self.id, cols, rows);
        }
    }

    fn send_keepalive(&mut self) {
        let _ = self.session.keepalive_send();
    }

    fn shutdown(&mut self) {
        let _ = self.channel.close();
        let _ = self.channel.wait_close();
        let _ = self
            .events
            .send(json!({"type": "term:closed", "sessionId": self.id}).to_string());
    }
}

fn pty_actor_loop<I: ShellIo>(mut io: I, rx: Receiver<PtyMsg>, stop: Arc<AtomicBool>) {
    io.set_blocking(false);
    let mut last_keepalive = std::time::Instant::now();
    loop {
        if stop.load(Ordering::Relaxed) {
            break;
        }
        if !io.drain() {
            break;
        }
        if last_keepalive.elapsed() >= Duration::from_secs(20) {
            io.send_keepalive();
            last_keepalive = std::time::Instant::now();
        }
        match rx.recv_timeout(Duration::from_millis(12)) {
            Ok(PtyMsg::Write(data)) => {
                io.set_blocking(true);
                io.write_all(&data);
                io.set_blocking(false);
            }
            Ok(PtyMsg::Resize(cols, rows)) => {
                io.set_blocking(true);
                io.resize(cols, rows);
                io.set_blocking(false);
            }
            Ok(PtyMsg::Close) => break,
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => break,
        }
    }
    io.set_blocking(true);
    io.shutdown();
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

fn drain_shell(
    channel: &mut Channel,
    buf: &mut [u8],
    events: &broadcast::Sender<String>,
    id: &str,
) -> bool {
    loop {
        match channel.read(buf) {
            Ok(0) => return false,
            Ok(n) => emit_data(events, id, &buf[..n]),
            Err(err) if is_retry(&err) => break,
            Err(_) => return false,
        }
    }
    let mut stderr = channel.stderr();
    match stderr.read(buf) {
        Ok(n) if n > 0 => emit_data(events, id, &buf[..n]),
        Ok(_) => {}
        Err(err) if is_retry(&err) => {}
        Err(_) => {}
    }
    true
}

fn is_retry(err: &std::io::Error) -> bool {
    matches!(
        err.kind(),
        std::io::ErrorKind::WouldBlock
            | std::io::ErrorKind::TimedOut
            | std::io::ErrorKind::Interrupted
    ) || err.to_string().to_ascii_lowercase().contains("eagain")
        || err.to_string().to_ascii_lowercase().contains("would block")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicU64;
    use std::sync::Mutex;
    use std::time::Instant;
    use tokio::sync::broadcast;

    struct FakeShell {
        drains: Arc<AtomicU64>,
        writes: Arc<Mutex<Vec<Vec<u8>>>>,
    }

    impl ShellIo for FakeShell {
        fn set_blocking(&mut self, _blocking: bool) {}

        fn drain(&mut self) -> bool {
            self.drains.fetch_add(1, Ordering::SeqCst);
            true
        }

        fn write_all(&mut self, data: &[u8]) {
            self.writes.lock().expect("writes").push(data.to_vec());
        }

        fn resize(&mut self, _cols: u32, _rows: u32) {}

        fn shutdown(&mut self) {}
    }

    struct Release {
        release: Arc<AtomicBool>,
        stop: Arc<AtomicBool>,
        side_tx: Sender<ActorMsg<Box<dyn FnOnce() + Send>>>,
    }

    impl Drop for Release {
        fn drop(&mut self) {
            self.release.store(true, Ordering::SeqCst);
            self.stop.store(true, Ordering::SeqCst);
            let _ = self.side_tx.send(ActorMsg::Close);
        }
    }

    /// Metrics probes and SFTP listings are side jobs (`SideSsh::call` →
    /// `side_actor_loop`). The shell actor only drains and writes. The side
    /// job below does not return until the test has observed the PTY write, so
    /// a single shared actor would deadlock instead of recording that write.
    #[test]
    fn metrics_or_sftp_job_does_not_block_pty_write_or_drain() {
        let stop = Arc::new(AtomicBool::new(false));
        let release = Arc::new(AtomicBool::new(false));
        let started = Arc::new(AtomicBool::new(false));
        let finished = Arc::new(AtomicBool::new(false));
        let drains = Arc::new(AtomicU64::new(0));
        let writes = Arc::new(Mutex::new(Vec::new()));
        let (pty_tx, pty_rx) = mpsc::channel();
        let (side_tx, side_rx) = mpsc::channel::<ActorMsg<Box<dyn FnOnce() + Send>>>();

        let started_job = Arc::clone(&started);
        let release_job = Arc::clone(&release);
        let finished_job = Arc::clone(&finished);
        let drains_loop = Arc::clone(&drains);
        let writes_loop = Arc::clone(&writes);
        let stop_loop = Arc::clone(&stop);

        std::thread::scope(|scope| {
            scope.spawn(move || {
                pty_actor_loop(
                    FakeShell {
                        drains: drains_loop,
                        writes: writes_loop,
                    },
                    pty_rx,
                    stop_loop,
                );
            });
            scope.spawn(move || side_actor_loop(side_rx, |job| job()));
            let _release = Release {
                release: Arc::clone(&release),
                stop: Arc::clone(&stop),
                side_tx: side_tx.clone(),
            };

            side_tx
                .send(ActorMsg::Job(Box::new(move || {
                    started_job.store(true, Ordering::SeqCst);
                    while !release_job.load(Ordering::SeqCst) {
                        std::thread::sleep(Duration::from_millis(5));
                    }
                    finished_job.store(true, Ordering::SeqCst);
                })))
                .expect("side mailbox open");

            let wait_start = Instant::now();
            while !started.load(Ordering::SeqCst) {
                assert!(
                    wait_start.elapsed() < Duration::from_secs(2),
                    "side job did not start"
                );
                std::thread::sleep(Duration::from_millis(5));
            }

            assert!(pty_tx.send(PtyMsg::Write(b"uname\n".to_vec())).is_ok());
            let wait_write = Instant::now();
            loop {
                let seen = writes
                    .lock()
                    .expect("writes")
                    .iter()
                    .any(|chunk| chunk == b"uname\n");
                if seen {
                    break;
                }
                assert!(
                    wait_write.elapsed() < Duration::from_millis(800),
                    "pty write sat behind the side job"
                );
                std::thread::sleep(Duration::from_millis(5));
            }
            assert!(
                !finished.load(Ordering::SeqCst),
                "side job finished before the pty write"
            );

            let drains_at_write = drains.load(Ordering::SeqCst);
            std::thread::sleep(Duration::from_millis(120));
            assert!(
                drains.load(Ordering::SeqCst) > drains_at_write,
                "pty drain stopped while the side job was still running"
            );
            assert!(
                !finished.load(Ordering::SeqCst),
                "side job ended while checking pty drain"
            );
        });
    }

    #[test]
    fn terminal_output_waits_before_the_bus_runs_out_of_room() {
        assert!(EVENT_BUS_CAPACITY.is_power_of_two());
        assert!(!bus_is_congested(0, 256));
        assert!(!bus_is_congested(239, 256));
        assert!(bus_is_congested(240, 256));
        assert!(bus_is_congested(256, 256));
        assert!(bus_is_congested(1, 8));
        assert!(!bus_is_congested(0, 0));
    }

    #[test]
    fn slow_subscriber_still_receives_every_terminal_chunk() {
        let (tx, mut rx) = broadcast::channel(8);
        std::thread::scope(|scope| {
            scope.spawn(|| {
                for index in 0..24 {
                    send_when_room(&tx, format!("c{index}"), 8);
                }
            });
            let mut got = Vec::new();
            for _ in 0..24 {
                match rx.blocking_recv() {
                    Ok(value) => got.push(value),
                    Err(err) => panic!("终端字节被丢掉了: {err}"),
                }
                std::thread::sleep(Duration::from_millis(2));
            }
            assert_eq!(got.len(), 24);
            assert_eq!(got[0], "c0");
            assert_eq!(got[23], "c23");
        });
    }

    #[test]
    fn publish_does_not_wait_when_nobody_is_listening() {
        let (tx, rx) = broadcast::channel::<String>(4);
        drop(rx);
        let started = Instant::now();
        send_when_room(&tx, "gone".into(), 4);
        assert!(started.elapsed() < Duration::from_millis(80));
    }

    #[test]
    fn side_call_with_timeout_fails_instead_of_hanging() {
        let (tx, _rx) = mpsc::channel::<ActorMsg<SideJob>>();
        let side = SideSsh { tx };
        let err = side
            .call_with_timeout(Duration::from_millis(30), |_| ())
            .expect_err("stalled side actor should time out");
        assert!(err.contains("超时"), "unexpected error: {err}");
    }

    #[test]
    fn side_call_unbounded_completes_when_actor_replies() {
        let (tx, rx) = mpsc::channel::<ActorMsg<SideJob>>();
        let side = SideSsh { tx };
        std::thread::spawn(move || {
            if let Ok(ActorMsg::Job(job)) = rx.recv() {
                std::thread::sleep(Duration::from_millis(25));
                if let Ok(sess) = Session::new() {
                    job(&sess);
                }
            }
        });
        let value = side.call_unbounded(|_| 42usize).expect("unbounded call must succeed");
        assert_eq!(value, 42);
    }

    #[test]
    fn side_actor_sends_keepalive_while_idle_and_exits_on_close() {
        let (tx, rx) = mpsc::channel::<ActorMsg<()>>();
        let ticks = Arc::new(AtomicU64::new(0));
        let ticks_worker = ticks.clone();
        let worker = std::thread::spawn(move || {
            side_actor_loop_with_keepalive(
                rx,
                Duration::from_millis(12),
                |_| {},
                move || {
                    ticks_worker.fetch_add(1, Ordering::SeqCst);
                },
            );
        });
        std::thread::sleep(Duration::from_millis(55));
        let _ = tx.send(ActorMsg::Close);
        worker.join().expect("side actor must exit cleanly on Close");
        assert!(ticks.load(Ordering::SeqCst) >= 2, "expected keepalive ticks during idle");
    }
}
