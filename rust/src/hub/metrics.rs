use super::*;

/// One probe on a pooled auxiliary connection. A stuck `df` or `ps` gives up after 5s so
/// the next SFTP/monitor job is not delayed. The PTY shell actor never sees it. The timeout
/// is cleared before the call returns, so a later transfer is not cut off at 5 seconds.
fn exec_probe(ssh: &AuxSsh) -> Result<String, String> {
    ssh.call(|session| {
        let _reset = ResetTimeout::arm(session, 5_000);
        exec_command(session, PROBE_COMMAND).map(|item| item.stdout).map_err(|err| err.to_string())
    })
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
pub(super) fn sample_probe(ssh: &AuxSsh, probes: &Mutex<Option<ProbeHistory>>) -> Result<crate::monitor::ServerMetrics, String> {
    let raw = exec_probe(ssh)?;
    let mut previous = lock(probes);
    poll_probe(&mut previous, Instant::now(), || Ok(raw))
}

pub(super) fn metrics_loop(
    ssh: AuxSsh,
    probes: Arc<Mutex<Option<ProbeHistory>>>,
    events: Arc<EventBus>,
    stop: Arc<AtomicBool>,
    interval: Arc<AtomicU64>,
    session_id: String,
    watch: Arc<MetricsWatch>,
) {
    let mut next_due: Option<Instant> = None;
    // 未被监控页查看时阻塞等待 watch 变化，不产生定时唤醒或远端探测；被查看时也只在采样间隔到期后执行。
    while !stop.load(Ordering::Relaxed) {
        if watch.is_watched(&session_id) {
            let now = Instant::now();
            if next_due.is_none_or(|due| now >= due) {
                if let Ok(metrics) = sample_probe(&ssh, &probes) {
                    if let Ok(value) = serde_json::to_value(&metrics) {
                        events.send_text(
                            json!({"type": "metrics:update", "sessionId": session_id, "metrics": value}).to_string(),
                        );
                    }
                }
                let wait = interval.load(Ordering::Relaxed).max(1000);
                next_due = Some(Instant::now() + Duration::from_millis(wait));
            }
            let wait = next_due
                .map(|due| due.saturating_duration_since(Instant::now()))
                .unwrap_or_else(|| Duration::from_millis(100));
            if wait.is_zero() {
                continue;
            }
            watch.wait_timeout(wait);
        } else {
            next_due = None;
            // 2 秒上限只用于会话关闭等无法唤醒 Condvar 的异常路径，正常情况由 watch 变更立即唤醒。
            watch.wait_timeout(Duration::from_secs(2));
        }
    }
}
