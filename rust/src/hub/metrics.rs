use super::*;

/// One probe on the side session. A stuck `df` or `ps` gives up after 5s so the
/// next SFTP job can run. The shell actor never sees it. The timeout is cleared
/// before the call returns, so a later transfer is not cut off at 5 seconds.
fn exec_probe(ssh: &SideSsh) -> Result<String, String> {
    ssh.call(|session| {
        let _reset = ResetTimeout::arm(session, 5_000);
        exec_command(session, PROBE_COMMAND).map(|item| item.stdout).map_err(|err| err.to_string())
    })?
}

struct ResetTimeout<'a>(&'a Session, u32);

impl<'a> ResetTimeout<'a> {
    fn arm(session: &'a Session, timeout_ms: u32) -> Self {
        let previous = session.timeout();
        session.set_timeout(timeout_ms);
        Self(session, previous)
    }
}

impl Drop for ResetTimeout<'_> {
    fn drop(&mut self) {
        self.0.set_timeout(self.1);
    }
}

/// 远端采样在锁外完成，锁内只更新上一拍数据。
pub(super) fn sample_probe(ssh: &SideSsh, probes: &Mutex<Option<ProbeHistory>>) -> Result<crate::monitor::ServerMetrics, String> {
    let raw = exec_probe(ssh)?;
    let mut previous = lock(probes);
    poll_probe(&mut previous, Instant::now(), || Ok(raw))
}

pub(super) fn metrics_loop(
    ssh: SideSsh,
    probes: Arc<Mutex<Option<ProbeHistory>>>,
    events: broadcast::Sender<String>,
    stop: Arc<AtomicBool>,
    interval: Arc<AtomicU64>,
    session_id: String,
) {
    // These 200ms steps only notice tab close. They are not a second probe
    // and they do not run on the PTY thread.
    while !stop.load(Ordering::Relaxed) {
        let sample = sample_probe(&ssh, &probes);
        if let Ok(metrics) = sample {
            if let Ok(value) = serde_json::to_value(&metrics) {
                let _ = events.send(
                    json!({"type": "metrics:update", "sessionId": session_id, "metrics": value}).to_string(),
                );
            }
        }
        let wait = interval.load(Ordering::Relaxed).max(1000);
        let steps = (wait / 200).max(1);
        for _ in 0..steps {
            if stop.load(Ordering::Relaxed) {
                return;
            }
            std::thread::sleep(Duration::from_millis(200));
        }
    }
}
