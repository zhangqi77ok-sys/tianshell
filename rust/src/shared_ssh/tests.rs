use super::*;
use std::sync::atomic::AtomicU64;
use std::sync::Mutex;
use std::time::Instant;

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
fn slow_broadcast_subscriber_never_blocks_sender_and_replay_keeps_full_output() {
    let bus = EventBus::new(8);
    let (pump_tx, pump_rx) = mpsc::channel();
    bus.set_pump(pump_tx);
    let mut slow = bus.subscribe();
    let started = Instant::now();
    for index in 0..64 {
        bus.send_term("s1", format!("chunk-{index};").as_bytes());
    }
    assert!(
        started.elapsed() < Duration::from_millis(80),
        "PTY producer must not wait for a slow broadcast subscriber"
    );
    let mut received = Vec::new();
    while let Ok(event) = pump_rx.try_recv() {
        match event {
            HubEvent::Term { data, .. } => received.extend_from_slice(&data),
            HubEvent::Text(_) => panic!("expected terminal chunk only"),
        }
    }
    let mut expected = Vec::new();
    for index in 0..64 {
        expected.extend_from_slice(format!("chunk-{index};").as_bytes());
    }
    assert_eq!(received, expected, "screen pump must receive every chunk losslessly");
    assert!(matches!(slow.try_recv(), Err(tokio::sync::broadcast::error::TryRecvError::Lagged(_))));
    let snapshot = bus.replay_session("s1").expect("replay buffer exists");
    assert_eq!(snapshot.bytes, expected);
    assert_eq!(snapshot.last_seq, 64);
}

#[test]
fn event_bus_pump_receives_text_control_events() {
    let bus = EventBus::new(4);
    let (pump_tx, pump_rx) = mpsc::channel();
    bus.set_pump(pump_tx);
    bus.send_text(r#"{"type":"term:closed","sessionId":"s1"}"#.into());
    match pump_rx.try_recv().expect("queued text") {
        HubEvent::Text(text) => assert!(text.contains("term:closed")),
        HubEvent::Term { .. } => panic!("expected text event"),
    }
}

#[test]
fn publish_does_not_wait_when_nobody_is_listening() {
    let bus = EventBus::new(4);
    let started = Instant::now();
    bus.send_text("gone".into());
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
