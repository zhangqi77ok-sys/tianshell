use super::*;
use std::sync::atomic::AtomicU64;
use std::sync::Mutex;
use std::time::Instant;
use tokio::sync::broadcast;

#[derive(Default)]
struct FakeShell {
    drains: Arc<AtomicU64>,
    writes: Arc<Mutex<Vec<Vec<u8>>>>,
    pending: Vec<u8>,
    received: Arc<Mutex<Vec<u8>>>,
    fail_write: bool,
    failure: Arc<Mutex<Option<std::io::ErrorKind>>>,
}

impl Write for FakeShell {
    // libssh2 在写入时也会读网络，上一按键的回显可能此时刚到。
    fn write(&mut self, data: &[u8]) -> std::io::Result<usize> {
        self.writes.lock().unwrap().push(data.to_vec());
        if self.fail_write {
            return Err(std::io::ErrorKind::BrokenPipe.into());
        }
        if data == b"\x1b[D" {
            self.pending.push(b'\x08');
        }
        Ok(data.len())
    }

    // libssh2_channel_flush_ex 丢弃尚未交给上层的通道数据。
    fn flush(&mut self) -> std::io::Result<()> {
        self.pending.clear();
        Ok(())
    }
}

impl ShellIo for FakeShell {
    fn set_blocking(&mut self, _blocking: bool) {}

    fn drain(&mut self) -> DrainResult {
        self.drains.fetch_add(1, Ordering::SeqCst);
        let bytes = self.pending.len();
        self.received.lock().unwrap().append(&mut self.pending);
        if bytes > 0 {
            DrainResult::Data { bytes, more: false }
        } else {
            DrainResult::Idle
        }
    }

    /// 复用带未读回显的测试通道。
    fn writer(&mut self) -> &mut dyn Write {
        self
    }

    fn resize(&mut self, _cols: u32, _rows: u32) {}

    /// 记录关闭时的写入错误，区分正常退出与异常断开。
    fn shutdown(&mut self, error: Option<std::io::Error>) {
        *self.failure.lock().unwrap() = error.map(|err| err.kind());
    }
}

/// 模拟长按左键，写入过程中到达的全部光标移动必须传到屏幕。
#[test]
fn repeated_left_preserves_unread_echo() {
    const MOVES: usize = 42;
    let shell = FakeShell::default();
    let received = shell.received.clone();
    let (tx, rx) = mpsc::channel();
    for _ in 0..MOVES {
        tx.send(PtyMsg::Write(b"\x1b[D".to_vec())).unwrap();
    }
    tx.send(PtyMsg::Close).unwrap();
    pty_actor_loop(shell, rx, Arc::default());
    assert_eq!(*received.lock().unwrap(), [b'\x08'; MOVES]);
}

/// 部分输入可能已送达，写失败后禁止重试或继续发送剩余按键。
#[test]
fn failed_write_reports_error_and_stops_queued_keys() {
    let shell = FakeShell { fail_write: true, ..Default::default() };
    let failure = shell.failure.clone();
    let writes = shell.writes.clone();
    let (tx, rx) = mpsc::channel();
    tx.send(PtyMsg::Write(vec![0x7f])).unwrap();
    tx.send(PtyMsg::Write(b"1".to_vec())).unwrap();
    drop(tx);
    pty_actor_loop(shell, rx, Arc::default());
    assert_eq!(*failure.lock().unwrap(), Some(std::io::ErrorKind::BrokenPipe));
    assert_eq!(*writes.lock().unwrap(), [vec![0x7f]]);
}

struct Release {
    release: Arc<AtomicBool>,
    stop: Arc<AtomicBool>,
    side_tx: mpsc::Sender<ActorMsg<Box<dyn FnOnce() + Send>>>,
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
                    ..Default::default()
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
fn saturated_drain_continues_without_waiting_for_input() {
    struct SaturatedShell {
        drains: Arc<AtomicU64>,
        stop: Arc<AtomicBool>,
    }
    impl Write for SaturatedShell {
        fn write(&mut self, data: &[u8]) -> std::io::Result<usize> {
            Ok(data.len())
        }
        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }
    impl ShellIo for SaturatedShell {
        fn set_blocking(&mut self, _blocking: bool) {}
        fn drain(&mut self) -> DrainResult {
            let count = self.drains.fetch_add(1, Ordering::SeqCst) + 1;
            if count >= 200 {
                self.stop.store(true, Ordering::SeqCst);
                return DrainResult::Data { bytes: 8192, more: true };
            }
            DrainResult::Data { bytes: 8192, more: true }
        }
        fn writer(&mut self) -> &mut dyn Write {
            self
        }
        fn resize(&mut self, _cols: u32, _rows: u32) {}
        fn shutdown(&mut self, _error: Option<std::io::Error>) {}
    }

    let (tx, rx) = mpsc::channel();
    let stop = Arc::new(AtomicBool::new(false));
    let drains = Arc::new(AtomicU64::new(0));
    let started = Instant::now();
    pty_actor_loop(
        SaturatedShell { drains: Arc::clone(&drains), stop: Arc::clone(&stop) },
        rx,
        stop,
    );
    drop(tx);
    assert!(drains.load(Ordering::SeqCst) >= 200);
    assert!(
        started.elapsed() < Duration::from_millis(250),
        "saturated output must not wait 12ms per drain, took {:?}",
        started.elapsed()
    );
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
                send_when_room(&tx, HubEvent::text(format!("c{index}")), 8);
            }
        });
        let mut got = Vec::new();
        for _ in 0..24 {
            match rx.blocking_recv() {
                Ok(HubEvent::Text(value)) => got.push(value),
                Ok(HubEvent::Term { .. }) => panic!("测试只发送控制文本事件"),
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
    let (tx, rx) = broadcast::channel::<HubEvent>(4);
    drop(rx);
    let started = Instant::now();
    send_when_room(&tx, HubEvent::text("gone"), 4);
    assert!(started.elapsed() < Duration::from_millis(80));
}

#[test]
fn event_bus_replay_tracks_sequence_and_bounds_memory() {
    let bus = EventBus::new(8);
    let mut rx = bus.subscribe();
    bus.send_term("s1", b"hello");
    bus.send_term("s2", b"world");
    match rx.blocking_recv().unwrap() {
        HubEvent::Term { seq, session_id, data } => {
            assert_eq!(seq, 1);
            assert_eq!(&*session_id, "s1");
            assert_eq!(&*data, b"hello");
        }
        HubEvent::Text(_) => panic!("expected terminal event"),
    }
    let snapshot = bus.replay_session("s1").unwrap();
    assert_eq!(snapshot.bytes, b"hello");
    assert_eq!(snapshot.last_seq, 1);
    assert!(!snapshot.truncated);

    let big = vec![b'x'; MAX_REPLAY_BYTES + 16];
    bus.send_term("s1", &big);
    let snapshot = bus.replay_session("s1").unwrap();
    assert_eq!(snapshot.bytes.len(), MAX_REPLAY_BYTES);
    assert!(snapshot.truncated, "超过上限后应标记回放已截断");
    assert!(snapshot.bytes.ends_with(&big[big.len() - 16..]));
    bus.forget_session("s1");
    assert!(bus.replay_session("s1").is_none());
}

#[test]
fn side_call_with_timeout_fails_instead_of_hanging() {
    let (tx, _rx) = mpsc::sync_channel::<ActorMsg<SideJob>>(1);
    let side = SideSsh { tx };
    let err = side
        .call_with_timeout(Duration::from_millis(30), |_| ())
        .expect_err("stalled side actor should time out");
    assert!(err.contains("超时"), "unexpected error: {err}");
}

#[test]
fn side_call_unbounded_completes_when_actor_replies() {
    let (tx, rx) = mpsc::sync_channel::<ActorMsg<SideJob>>(1);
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
    // 等待真实的保活回调，避免把工作线程的调度延迟算作空闲时间。
    let (tick, ticks) = mpsc::channel();
    const TICK_TIMEOUT: Duration = Duration::from_secs(2);
    let worker = std::thread::spawn(move || {
        side_actor_loop_with_keepalive(
            rx,
            Duration::from_millis(12),
            |_| {},
            move || {
                tick.send(()).expect("heartbeat receiver should stay open");
            },
        );
    });
    for _ in 0..2 {
        ticks.recv_timeout(TICK_TIMEOUT).expect("expected keepalive tick during idle");
    }
    tx.send(ActorMsg::Close).expect("side actor should accept Close");
    worker.join().expect("side actor must exit cleanly on Close");
}

#[test]
fn expired_side_operation_never_starts() {
    let side = SideSsh::spawn(ssh2::Session::new().unwrap(), "isolated".into());
    let (entered, ready) = std::sync::mpsc::channel();
    let (release, wait) = std::sync::mpsc::channel();
    let worker = side.clone();
    let active = std::thread::spawn(move || worker.call(move |_| {
        entered.send(()).unwrap();
        wait.recv().unwrap();
    }));
    ready.recv_timeout(Duration::from_secs(2)).unwrap();
    let (ran, probe) = std::sync::mpsc::channel();
    assert!(side.call_with_timeout(Duration::from_millis(10), move |_| ran.send(())).is_err());
    release.send(()).unwrap();
    active.join().unwrap().unwrap();
    side.call(|_| ()).unwrap();
    assert!(probe.try_recv().is_err());
    side.close();
}
