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
    events: broadcast::Sender<HubEvent>,
    stop: Arc<AtomicBool>,
    interval: Arc<AtomicU64>,
    session_id: String,
    watch: Arc<Mutex<Option<String>>>,
) {
    let mut was_watched = false;
    let mut next_due = Instant::now();
    // 100ms 步进既能快速响应标签关闭，也能在用户切到监控页时立即开始采样；
    // 未在监控页查看的 SSH 标签完全不做远端 exec 探测。
    while !stop.load(Ordering::Relaxed) {
        let watched = lock(&watch).as_deref() == Some(session_id.as_str());
        if watched {
            if !was_watched {
                next_due = Instant::now();
            }
            if Instant::now() >= next_due {
                if let Ok(metrics) = sample_probe(&ssh, &probes) {
                    if let Ok(value) = serde_json::to_value(&metrics) {
                        let _ = events.send(HubEvent::text(
                            json!({"type": "metrics:update", "sessionId": session_id, "metrics": value}).to_string(),
                        ));
                    }
                }
                let wait = interval.load(Ordering::Relaxed).max(1000);
                next_due = Instant::now() + Duration::from_millis(wait);
            }
        }
        was_watched = watched;
        std::thread::sleep(Duration::from_millis(100));
    }
}
