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
