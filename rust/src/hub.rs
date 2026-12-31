use std::collections::{HashMap, VecDeque};
use std::io::Read;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use base64::Engine;
use serde::Serialize;
use serde_json::{json, Value};
use ssh2::Session;
use tokio::sync::broadcast;
use uuid::Uuid;
use crate::history::{CommandHistory, HistoryDraft};
use crate::monitor::{poll_probe, ProbeHistory, PROBE_COMMAND};
use crate::pty::LocalShellSession;
use crate::screen::{note_cd, parse_end_marker, transcript_before_marker, LineAssembler, Screen, ShellKind};
use crate::shared_ssh::{emit_data, EventBus, HubEvent, PtySsh};
use crate::ssh::{connect_chain, exec_command, truncate_output};
use crate::util::lock;
use crate::store::HostStore;
use crate::terminal::TerminalView;
use crate::transfer::TransferPool;

#[derive(Debug, Clone, Serialize)]
pub struct ConnectInfo {
    #[serde(rename = "sessionId")]
    pub session_id: String,
    pub alias: String,
    pub username: String,
    pub host: String,
    pub port: u16,
    pub kind: String,
    /// posix：Ctrl+E 再 Ctrl+U。powershell：Ctrl+Home 再 Ctrl+End，删掉未提交的整行。
    pub shell: String,
    #[serde(rename = "hostId", skip_serializing_if = "Option::is_none")]
    pub host_id: Option<String>,
}

#[derive(Clone)]
struct AuxSsh {
    pool: Arc<TransferPool>,
    hosts: Arc<Mutex<HostStore>>,
    host_id: String,
}

impl AuxSsh {
    /// 从共享辅助连接池借出一条独立 SSH 连接执行一次非 PTY 操作，完后归还。
    /// 并发操作各自占用不同连接，互不排队；坏连接在错误后健康检查失败即丢弃。
    fn call<T: Send + 'static>(
        &self,
        op: impl FnOnce(&Session) -> Result<T, String> + Send + 'static,
    ) -> Result<T, String> {
        let (session, key, _chain, _reused) = self.pool.acquire(&self.hosts, &self.host_id)?;
        match op(&session) {
            Ok(value) => {
                self.pool.checkin(key, session);
                Ok(value)
            }
            // 操作失败可能来自断线或已损坏的通道状态；保守丢弃该连接，下次操作自动拨新连接，
            // 避免把半失效会话反复放回池里污染后续请求。
            Err(err) => Err(err),
        }
    }
}

#[derive(Clone)]
struct RemoteTab {
    pty: PtySsh,
    aux: AuxSsh,
    probes: Arc<Mutex<Option<ProbeHistory>>>,
}

#[derive(Clone)]
enum TabIo {
    Local(Arc<Mutex<LocalShellSession>>),
    Remote(RemoteTab),
}

struct Tab {
    info: ConnectInfo,
    host_id: Option<String>,
    io: TabIo,
    stop: Arc<AtomicBool>,
}

struct TabMind {
    shell: ShellKind,
    cwd: Option<String>,
    last_exit: Option<i32>,
    screen: Screen,
    assembler: LineAssembler,
    job: Option<LiveJob>,
    alias: String,
    kind: String,
    host_id: Option<String>,
}

struct LiveJob {
    id: String,
    nonce: String,
    history_id: Option<String>,
    log_mark: u64,
    /// 已增量扫描到的日志偏移，避免每个输出分块都复制整段命令输出。
    scan_cursor: u64,
    scan_buffer: String,
    command: String,
    done: bool,
    cancelled: bool,
    exit_code: Option<i32>,
    cwd: Option<String>,
}

struct HistoryFinish {
    id: String,
    exit_code: Option<i32>,
    cwd: Option<String>,
    ok: Option<bool>,
}

pub const MAX_FINISHED_JOBS: usize = 200;
pub const MAX_JOB_INDEX: usize = 500;

/// 识别命令执行尚未结束时常见的阻塞交互提示（密码、二次确认、分页器），供 AI 及时处理而非傻等超时。
pub(crate) fn detect_interactive_prompt(tail: &str) -> Option<&'static str> {
    if looks_like_secret_prompt(tail) {
        return Some("password_prompt");
    }
    let last_line = tail.lines().rev().find(|l| !l.trim().is_empty())?.trim();
    let lower = last_line.to_ascii_lowercase();
    const CONFIRM_PATTERNS: [&str; 6] = [
        "[y/n]",
        "(y/n)",
        "yes/no",
        "continue connecting",
        "press enter",
        "do you want to continue",
    ];
    if CONFIRM_PATTERNS.iter().any(|p| lower.contains(p))
        || (lower.contains("are you sure") && last_line.ends_with('?'))
    {
        return Some("confirm_prompt");
    }
    if last_line == ":" || lower.contains("--more--") || lower.ends_with("(end)") {
        return Some("pager_prompt");
    }
    None
}

/// 按 UTF-8 字符边界安全截取自 `cursor` 起的增量输出；若发生滚动截断导致 `cursor > len` 则自动重置。
pub(crate) fn slice_from_cursor(stdout: &str, cursor: usize) -> (String, usize, bool) {
    let next = stdout.len();
    if cursor > next {
        return (stdout.to_string(), next, true);
    }
    let mut start = cursor;
    while start < next && !stdout.is_char_boundary(start) {
        start += 1;
    }
    (stdout[start..].to_string(), next, false)
}

/// 判断当前终端光标行是否处于密码/口令等敏感输入提示，避免明文落入历史记录。
fn looks_like_secret_prompt(screen_tail: &str) -> bool {
    let last_line = screen_tail.rsplit('\n').next().unwrap_or("").trim();
    if !(last_line.ends_with(':') || last_line.ends_with('：')) {
        return false;
    }
    let lower = last_line.to_ascii_lowercase();
    const KEYWORDS: [&str; 10] = [
        "password",
        "passphrase",
        "enter pin",
        "pin code",
        "verification code",
        "passcode",
        "otp",
        "secret",
        "密码",
        "口令",
    ];
    KEYWORDS.iter().any(|kw| lower.contains(kw))
}

/// 严格按插入顺序 FIFO 淘汰的有界映射，防止 HashMap 随机迭代误删最新或活跃的 job_id。
pub struct BoundedMap<V> {
    map: HashMap<String, V>,
    order: VecDeque<String>,
    cap: usize,
}

impl<V> BoundedMap<V> {
    pub fn new(cap: usize) -> Self {
        Self {
            map: HashMap::new(),
            order: VecDeque::new(),
            cap: cap.max(1),
        }
    }

    pub fn insert(&mut self, key: String, val: V) {
        if let std::collections::hash_map::Entry::Occupied(mut entry) = self.map.entry(key.clone()) {
            entry.insert(val);
            return;
        }
        while self.map.len() >= self.cap {
            let Some(oldest) = self.order.pop_front() else {
                break;
            };
            self.map.remove(&oldest);
        }
        self.order.push_back(key.clone());
        self.map.insert(key, val);
    }

    pub fn get(&self, key: &str) -> Option<&V> {
        self.map.get(key)
    }

    /// 按插入顺序读取未淘汰的记录。
    pub(crate) fn values(&self) -> impl Iterator<Item = &V> {
        self.order.iter().filter_map(|k| self.map.get(k))
    }

    pub fn len(&self) -> usize {
        self.map.len()
    }

    pub fn is_empty(&self) -> bool {
        self.map.is_empty()
    }
}

pub fn insert_finished_bounded(map: &mut HashMap<String, JobView>, key: String, val: JobView) {
    if map.len() >= MAX_FINISHED_JOBS && !map.contains_key(&key) {
        if let Some(old_key) = map.keys().next().cloned() {
            map.remove(&old_key);
        }
    }
    map.insert(key, val);
}

pub fn insert_job_index_bounded(map: &mut HashMap<String, String>, key: String, val: String) {
    if map.len() >= MAX_JOB_INDEX && !map.contains_key(&key) {
        if let Some(old_key) = map.keys().next().cloned() {
            map.remove(&old_key);
        }
    }
    map.insert(key, val);
}

#[derive(Debug, Clone, Serialize)]
pub struct JobView {
    #[serde(rename = "jobId")]
    pub job_id: String,
    #[serde(rename = "sessionId")]
    pub session_id: String,
    pub command: String,
    pub done: bool,
    pub cancelled: bool,
    #[serde(rename = "timedOut")]
    pub timed_out: bool,
    #[serde(rename = "exitCode")]
    pub exit_code: Option<i32>,
    pub cwd: Option<String>,
    pub stdout: String,
    pub truncated: bool,
    pub streams: String,
    #[serde(rename = "waitingForInput", skip_serializing_if = "Option::is_none")]
    pub waiting_for_input: Option<String>,
}

pub(crate) struct MetricsWatch {
    inner: Mutex<HashMap<String, String>>,
    changed: std::sync::Condvar,
}

impl MetricsWatch {
    fn new() -> Self {
        Self { inner: Mutex::new(HashMap::new()), changed: std::sync::Condvar::new() }
    }

    fn is_watched(&self, session_id: &str) -> bool {
        lock(&self.inner).values().any(|watched| watched == session_id)
    }

    fn set(&self, connection_id: &str, session_id: Option<&str>) {
        let mut inner = lock(&self.inner);
        match session_id {
            Some(session_id) => {
                inner.insert(connection_id.to_string(), session_id.to_string());
            }
            None => {
                inner.remove(connection_id);
            }
        }
        self.changed.notify_all();
    }

    fn clear(&self, connection_id: &str) {
        if lock(&self.inner).remove(connection_id).is_some() {
            self.changed.notify_all();
        }
    }

    fn notify_all(&self) {
        self.changed.notify_all();
    }

    /// 最多等待 `timeout`，期间任何 watch 变更都会提前唤醒。
    fn wait_timeout(&self, timeout: Duration) {
        let guard = lock(&self.inner);
        let _ = self.changed.wait_timeout(guard, timeout);
    }
}

pub struct SessionHub {
    tabs: Mutex<HashMap<String, Tab>>,
    screens: Arc<Mutex<HashMap<String, Arc<Mutex<TabMind>>>>>,
    job_index: Arc<Mutex<BoundedMap<String>>>,
    finished: Arc<Mutex<BoundedMap<JobView>>>,
    history: Arc<Mutex<Option<Arc<CommandHistory>>>>,
    events: Arc<EventBus>,
    interval: Arc<AtomicU64>,
    /// 按 WebSocket 连接记录当前正在监控页查看的 SSH 会话，支持多窗口同时采样。
    metrics_watch: Arc<MetricsWatch>,
    /// 最近一次通过本进程广播的 catalog 类别时间，用于抑制文件监视器对自身写盘的回声。
    catalog_events: Mutex<HashMap<String, Instant>>,
    dir_cache: Arc<crate::sftp::DirListCache>,
    /// 独立于交互 PTY 的辅助 SSH 连接池：文件传输、目录/监控/MCP 短操作共享但并发时各占独立连接。
    transfer_pool: Arc<TransferPool>,
}

impl SessionHub {
    pub fn new(interval_ms: u64) -> Arc<Self> {
        let events = EventBus::new(crate::shared_ssh::EVENT_BUS_CAPACITY);
        let screens = Arc::new(Mutex::new(HashMap::new()));
        let history = Arc::new(Mutex::new(None));
        let finished = Arc::new(Mutex::new(BoundedMap::new(MAX_FINISHED_JOBS)));
        let (pump_tx, pump_rx) = std::sync::mpsc::channel::<HubEvent>();
        events.set_pump(pump_tx);
        let hub = Arc::new(Self {
            tabs: Mutex::new(HashMap::new()),
            screens,
            job_index: Arc::new(Mutex::new(BoundedMap::new(MAX_JOB_INDEX))),
            finished,
            history,
            events,
            interval: Arc::new(AtomicU64::new(interval_ms.clamp(1000, 10_000))),
            metrics_watch: Arc::new(MetricsWatch::new()),
            catalog_events: Mutex::new(HashMap::new()),
            dir_cache: Arc::new(crate::sftp::DirListCache::new()),
            transfer_pool: Arc::new(TransferPool::new()),
        });
        // 回放线程不能持有永久发送端，否则最后一个工作台关闭后仍会阻塞。
        let weak = Arc::downgrade(&hub);
        std::thread::Builder::new()
            .name("term-screen".into())
            .spawn(move || loop {
                let raw = match pump_rx.recv() {
                    Ok(raw) => raw,
                    Err(_) => break,
                };
                let Some(hub) = weak.upgrade() else { break };
                apply_terminal_output(&raw, &hub);
            })
            .expect("无法启动终端回放线程");
        hub
    }

    pub fn set_history(&self, history: Arc<CommandHistory>) {
        *lock(&self.history) = Some(history);
    }

    pub fn set_interval(&self, ms: u64) {
        self.interval.store(ms.clamp(1000, 10_000), Ordering::Relaxed);
    }

    pub fn subscribe(&self) -> broadcast::Receiver<HubEvent> {
        self.events.subscribe()
    }

    pub fn dir_cache(&self) -> Arc<crate::sftp::DirListCache> {
        self.dir_cache.clone()
    }

    pub fn transfer_pool(&self) -> Arc<TransferPool> {
        self.transfer_pool.clone()
    }

    pub(crate) fn replay_session(&self, session_id: &str) -> Option<crate::shared_ssh::ReplaySnapshot> {
        self.events.replay_session(session_id)
    }

    pub fn broadcast(&self, event: Value) {
        if event.get("type").and_then(Value::as_str) == Some("catalog:changed") {
            if let Some(kind) = event.get("kind").and_then(Value::as_str) {
                lock(&self.catalog_events).insert(kind.to_string(), Instant::now());
            }
        }
        self.events.send_text(event.to_string());
    }

    pub fn catalog_event_recent(&self, kind: &str, window: Duration) -> bool {
        lock(&self.catalog_events)
            .get(kind)
            .is_some_and(|at| at.elapsed() < window)
    }

    pub(crate) fn set_metrics_watch(&self, connection_id: &str, session_id: Option<&str>) {
        self.metrics_watch.set(connection_id, session_id);
    }

    pub(crate) fn clear_metrics_watch(&self, connection_id: &str) {
        self.metrics_watch.clear(connection_id);
    }

    pub fn list_sessions(&self) -> Vec<ConnectInfo> {
        lock(&self.tabs).values().map(|tab| tab.info.clone()).collect()
    }

    pub fn host_id(&self, session_id: &str) -> Result<Option<String>, String> {
        let tabs = lock(&self.tabs);
        let tab = tabs.get(session_id).ok_or_else(|| "找不到这个会话".to_string())?;
        Ok(tab.host_id.clone())
    }

    pub fn tab_is_powershell(&self, session_id: &str) -> bool {
        lock(&self.screens)
            .get(session_id)
            .map(|mind| lock(mind).shell == ShellKind::PowerShell)
            .unwrap_or(false)
    }

    pub fn open_local(&self, cols: u32, rows: u32) -> Result<ConnectInfo, String> {
        let cols = clamp_cols(cols, 80);
        let rows = clamp_rows(rows, 24);
        let (session, mut reader) = LocalShellSession::open(None, cols, rows).map_err(|err| err.to_string())?;
        let session = Arc::new(Mutex::new(session));
        let id = Uuid::new_v4().to_string();
        let cwd = dirs::home_dir().map(|path| path.to_string_lossy().to_string());
        self.register_mind(&id, ShellKind::local_default(), cwd, "local", "本机终端", None);
        let events = self.events.clone();
        let id_reader = id.clone();
        std::thread::spawn(move || {
            let mut buf = [0u8; 4096];
            loop {
                match reader.read(&mut buf) {
                    Ok(0) => break,
                    Ok(n) => emit_data(&events, &id_reader, &buf[..n]),
                    Err(_) => break,
                }
            }
            events.send_text(json!({"type": "term:closed", "sessionId": id_reader}).to_string());
        });
        let info = ConnectInfo {
            session_id: id.clone(),
            alias: "本机终端".into(),
            username: "local".into(),
            host: "localhost".into(),
            port: 0,
            kind: "local".into(),
            shell: match ShellKind::local_default() {
                ShellKind::PowerShell => "powershell".into(),
                ShellKind::Posix => "posix".into(),
                ShellKind::Fish => "fish".into(),
            },
            host_id: None,
        };
        lock(&self.tabs).insert(
            id,
            Tab {
                info: info.clone(),
                host_id: None,
                io: TabIo::Local(session),
                stop: Arc::new(AtomicBool::new(false)),
            },
        );
        self.broadcast(json!({"type": "session:opened", "session": info}));
        Ok(info)
    }

    pub fn open_ssh(&self, hosts: &Arc<Mutex<HostStore>>, host_id: &str, cols: u32, rows: u32) -> Result<ConnectInfo, String> {
        let chain = {
            let guard = lock(hosts);
            crate::ssh::resolve_targets(&guard, host_id)?
        };
        let leaf = chain.last().cloned().ok_or_else(|| "跳板机链为空".to_string())?;
        // Shell and SFTP/metrics log in with the same chain on two libssh2
        // sessions. A probe or transfer cannot sit on the PTY actor. The
        // password is dropped when `connect_chain` returns.
        let chain_side = chain.clone();
        let side_handshake = std::thread::Builder::new()
            .name("ssh-side-handshake".into())
            .spawn(move || connect_chain(&chain_side))
            .map_err(|err| format!("无法启动监控连接: {err}"))?;
        let pty_result = connect_chain(&chain);
        let side_joined = side_handshake.join();
        let (pty_session, learned) = pty_result.map_err(|err| err.to_string())?;
        let side_result = side_joined.map_err(|_| "监控和 SFTP 连接在握手时中断".to_string())?;
        let (side_session, learned_side) = side_result.map_err(|err| {
            format!("监控和 SFTP 连接失败: {err}。这一步和终端分开登录；失败时不会打开只有一半功能的标签。")
        })?;
        // 首次连接也要确保终端和文件通道看到的是相同的主机身份。
        if learned != learned_side {
            return Err("终端与文件通道收到的主机指纹不同，请核对服务器身份后再连接。".into());
        }
        remember_fingerprints(hosts, &learned)?;

        let cols = clamp_cols(cols, 80);
        let rows = clamp_rows(rows, 24);
        let channel = open_shell(&pty_session, cols, rows)?;
        // 侧通道连接直接放入共享辅助池：首个目录列举/监控探针零握手复用，并可与其它并发操作各占连接。
        // 首次连接刚记住主机指纹，池键必须用更新后的主机记录重新解析，否则键不一致会永久复用不到。
        let pool_key = {
            let guard = lock(hosts);
            match crate::ssh::resolve_targets(&guard, &leaf.id) {
                Ok(refreshed) => TransferPool::chain_key(&refreshed),
                Err(_) => TransferPool::chain_key(&chain),
            }
        };
        self.transfer_pool.checkin(pool_key, side_session);

        let id = Uuid::new_v4().to_string();
        let shell_kind = {
            let guard = lock(hosts);
            let rec = guard.list().iter().find(|h| h.id == leaf.id || h.id == host_id).cloned();
            if let Some(r) = rec {
                if r.tags.iter().any(|t| t.eq_ignore_ascii_case("fish"))
                    || r.notes.as_deref().is_some_and(fish_note)
                {
                    ShellKind::Fish
                } else {
                    ShellKind::Posix
                }
            } else {
                ShellKind::Posix
            }
        };
        let shell_name = shell_kind.as_str().to_string();
        self.register_mind(&id, shell_kind, None, "ssh", &leaf.alias, Some(leaf.id.clone()));
        let stop = Arc::new(AtomicBool::new(false));
        let pty = PtySsh::spawn(pty_session, channel, self.events.clone(), id.clone(), stop.clone());
        let probes = Arc::new(Mutex::new(None));
        let aux = AuxSsh {
            pool: self.transfer_pool.clone(),
            hosts: hosts.clone(),
            host_id: leaf.id.clone(),
        };
        let remote = RemoteTab { pty, aux: aux.clone(), probes: probes.clone() };

        let metrics_id = id.clone();
        let metrics_stop = stop.clone();
        let metrics_events = self.events.clone();
        let interval = self.interval.clone();
        let watch = Arc::clone(&self.metrics_watch);
        std::thread::spawn(move || metrics_loop(aux, probes, metrics_events, metrics_stop, interval, metrics_id, watch));

        let info = ConnectInfo {
            session_id: id.clone(),
            alias: leaf.alias.clone(),
            username: leaf.username,
            host: leaf.host,
            port: leaf.port,
            kind: "ssh".into(),
            shell: shell_name,
            host_id: Some(leaf.id.clone()),
        };
        lock(&self.tabs).insert(
            id,
            Tab {
                info: info.clone(),
                host_id: Some(leaf.id),
                io: TabIo::Remote(remote),
                stop,
            },
        );
        self.broadcast(json!({"type": "session:opened", "session": info}));
        Ok(info)
    }

    pub fn close_session(&self, session_id: &str) -> bool {
        let tab = lock(&self.tabs).remove(session_id);
        let Some(tab) = tab else { return false };
        let closing_host_id = tab.host_id.clone();
        self.broadcast(json!({"type": "session:closed", "sessionId": session_id}));
        self.events.forget_session(session_id);
        self.metrics_watch.notify_all();
        let mut unfinished = None;
        let removed = lock(&self.screens).remove(session_id);
        if let Some(mind) = removed {
            let mut mind = lock(&mind);
            if let Some(job) = mind.job.as_mut() {
                if !job.done {
                    unfinished = job.history_id.clone();
                    job.done = true;
                    job.cancelled = true;
                }
            }
            if let Some(view) = snapshot(session_id, &mind) {
                lock(&self.finished).insert(view.job_id.clone(), view);
            }
        }
        if let Some(id) = unfinished {
            self.apply_finish(Some(HistoryFinish { id, ok: Some(false), exit_code: None, cwd: None }));
        }
        tab.stop.store(true, Ordering::Relaxed);
        match tab.io {
            TabIo::Local(session) => {
                let _ = lock(&session).kill();
            }
            TabIo::Remote(remote) => {
                remote.pty.close();
            }
        }
        // 该主机不再有任何打开标签时同步释放目录快照，避免缓存与已结束会话一起滞留。
        if let Some(host_id) = closing_host_id {
            let still_open = lock(&self.tabs)
                .values()
                .any(|tab| tab.host_id.as_deref() == Some(host_id.as_str()));
            if !still_open {
                self.dir_cache.invalidate_host(&host_id);
            }
        }
        true
    }

    pub fn close_all(&self) {
        let ids: Vec<String> = lock(&self.tabs).keys().cloned().collect();
        for id in ids {
            self.close_session(&id);
        }
        self.dir_cache.clear();
    }

    pub fn dispatch(&self, raw: &str) {
        let Ok(msg) = serde_json::from_str::<Value>(raw) else { return };
        self.dispatch_value(msg);
    }

    /// 带连接标识的入口：metrics:watch 按连接记录，避免多个窗口互相覆盖。
    pub(crate) fn dispatch_connection(&self, connection_id: &str, raw: &str) {
        let Ok(msg) = serde_json::from_str::<Value>(raw) else { return };
        if msg.get("type").and_then(Value::as_str) == Some("metrics:watch") {
            let next = msg.get("sessionId").and_then(Value::as_str);
            self.set_metrics_watch(connection_id, next);
            return;
        }
        self.dispatch_value(msg);
    }

    fn dispatch_value(&self, msg: Value) {
        let kind = msg.get("type").and_then(|v| v.as_str()).unwrap_or("");
        match kind {
            "term:input" => {
                if let (Some(id), Some(data)) = (
                    msg.get("sessionId").and_then(|v| v.as_str()),
                    msg.get("data").and_then(|v| v.as_str()),
                ) {
                    let _ = self.write_input(id, data, "interactive");
                }
            }
            "term:broadcast" => {
                let data = msg.get("data").and_then(|v| v.as_str()).unwrap_or("");
                if let Some(ids) = msg.get("sessionIds").and_then(|v| v.as_array()) {
                    for id in ids.iter().filter_map(|v| v.as_str()) {
                        let _ = self.write_input(id, data, "interactive");
                    }
                }
            }
            "term:resize" => {
                if let Some(id) = msg.get("sessionId").and_then(|v| v.as_str()) {
                    match terminal_size(&msg, (80, 24)) {
                        Ok((cols, rows)) => self.resize(id, cols, rows),
                        Err(err) => eprintln!("{err}"),
                    }
                }
            }
            _ => {}
        }
    }

    fn resize(&self, session_id: &str, cols: u32, rows: u32) {
        let io = {
            let tabs = lock(&self.tabs);
            tabs.get(session_id).map(|tab| tab.io.clone())
        };
        match io {
            Some(TabIo::Remote(remote)) => remote.pty.resize(clamp_cols(cols, 80), clamp_rows(rows, 24)),
            Some(TabIo::Local(session)) => {
                let _ = lock(&session).resize(clamp_cols(cols, 80), clamp_rows(rows, 24));
            }
            None => {}
        }
    }

    pub fn list_views(&self) -> Vec<TerminalView> {
        let tabs = lock(&self.tabs);
        let screens = lock(&self.screens);
        tabs.values()
            .map(|tab| {
                let mind = screens.get(&tab.info.session_id).map(|mind| lock(mind));
                TerminalView {
                    session_id: tab.info.session_id.clone(),
                    kind: tab.info.kind.clone(),
                    alias: tab.info.alias.clone(),
                    username: tab.info.username.clone(),
                    host: tab.info.host.clone(),
                    port: tab.info.port,
                    host_id: tab.host_id.clone(),
                    cwd: mind.as_ref().and_then(|item| item.cwd.clone()),
                    last_exit: mind.as_ref().and_then(|item| item.last_exit),
                    busy: mind.as_ref().and_then(|item| item.job.as_ref()).map(|job| !job.done).unwrap_or(false),
                }
            })
            .collect()
    }

    pub fn read_screen(&self, session_id: &str, max_chars: usize) -> Result<Value, String> {
        let mind = self.mind(session_id)?;
        let view = self.list_views().into_iter().find(|item| item.session_id == session_id);
        let mind = lock(&mind);
        let (text, truncated) = mind.screen.text(max_chars.clamp(1, 100_000));
        Ok(json!({
            "sessionId": session_id,
            "kind": mind.kind,
            "alias": mind.alias,
            "hostId": mind.host_id,
            "cwd": mind.cwd,
            "lastExit": mind.last_exit,
            "busy": mind.job.as_ref().map(|job| !job.done).unwrap_or(false),
            "text": text,
            "truncated": truncated,
            "attached": view.is_some()
        }))
    }

    pub fn write_input(&self, session_id: &str, data: &str, source: &str) -> Result<(), String> {
        let mind = self.mind(session_id)?;
        self.write_raw(session_id, data)?;
        let submitted = {
            let mut mind = lock(&mind);
            let (tail, _) = mind.screen.text(256);
            // 一次粘贴里的后续行可能是尚未回显提示符的密码回答。
            let multiline = data.trim_end_matches(['\r', '\n']).contains(['\r', '\n']);
            if multiline || looks_like_secret_prompt(&tail) {
                // 处于密码/口令交互提示行时仅清空行缓冲，严禁将敏感输入记入命令历史。
                mind.assembler.feed("\u{15}");
                Vec::new()
            } else {
                let lines = mind.assembler.feed(data);
                for line in &lines {
                    note_cd(&mut mind.cwd, line);
                }
                lines
            }
        };
        if !submitted.is_empty() {
            let meta = self.tab_meta(session_id);
            if let Some(history) = self.history_handle() {
                for line in submitted {
                    history.record(HistoryDraft {
                        host_id: meta.host_id.clone(),
                        alias: meta.alias.clone(),
                        session_kind: meta.kind.clone(),
                        session_id: Some(session_id.to_string()),
                        command: line,
                        cwd: meta.cwd.clone(),
                        exit_code: None,
                        ok: None,
                        source: source.to_string(),
                    });
                }
                self.broadcast(serde_json::json!({"type": "catalog:changed", "kind": "history"}));
            }
        }
        Ok(())
    }

    pub fn begin_command(&self, session_id: &str, command: &str, source: &str) -> Result<JobView, String> {
        let command = command.trim();
        if command.is_empty() {
            return Err("命令是空的".into());
        }
        if command.chars().count() > 8000 {
            return Err("命令太长了（上限 8000 个字符）".into());
        }
        if command.contains('\0') || command.contains("__TS_END_") {
            return Err("命令里不能有空字符或结果标记".into());
        }
        let mind = self.mind(session_id)?;
        let shell = lock(&mind).shell;
        if lock(&mind).job.as_ref().map(|job| !job.done).unwrap_or(false) {
            return Err("这个终端还有一条命令在跑。先 poll_command，或 interrupt_terminal。".into());
        }
        let nonce = command_nonce();
        let job_id = Uuid::new_v4().to_string();
        let meta = self.tab_meta(session_id);
        let redacted = self
            .history_handle()
            .map(|history| history.redact_text(command))
            .unwrap_or_else(|| command.to_string());
        {
            let mut mind = lock(&mind);
            if mind.job.as_ref().map(|job| !job.done).unwrap_or(false) {
                return Err("这个终端还有一条命令在跑。先 poll_command，或 interrupt_terminal。".into());
            }
            if let Some(view) = snapshot(session_id, &mind) {
                lock(&self.finished).insert(view.job_id.clone(), view);
            }
            // 只有抢到当前任务位置的请求才允许写历史。
            let history_id = self.history_handle().and_then(|history| {
                let id = history.record(HistoryDraft {
                    host_id: meta.host_id.clone(),
                    alias: meta.alias.clone(),
                    session_kind: meta.kind.clone(),
                    session_id: Some(session_id.to_string()),
                    command: command.to_string(),
                    cwd: meta.cwd.clone(),
                    exit_code: None,
                    ok: None,
                    source: source.to_string(),
                });
                self.broadcast(serde_json::json!({"type": "catalog:changed", "kind": "history"}));
                id
            });
            let mark = mind.screen.mark();
            mind.job = Some(LiveJob {
                id: job_id.clone(),
                nonce: nonce.clone(),
                history_id,
                log_mark: mark,
                scan_cursor: mark,
                scan_buffer: String::new(),
                command: redacted,
                done: false,
                cancelled: false,
                exit_code: None,
                cwd: None,
            });
        }
        lock(&self.job_index).insert(job_id.clone(), session_id.to_string());
        // 先发送清行前缀避免拼接未提交脏输入，并在 PowerShell 下清零 LASTEXITCODE 再下发命令。
        let payload = format!(
            "{}{}\r{}\r",
            shell.clear_line_prefix(),
            shell.prepare_command(command),
            shell.trailer(&nonce)
        );
        if let Err(err) = self.write_raw(session_id, &payload) {
            let mut mind = lock(&mind);
            if let Some(job) = mind.job.as_mut() {
                job.done = true;
                job.cancelled = true;
            }
            return Err(err);
        }
        self.poll_job(&job_id)
    }

    pub fn wait_job(&self, job_id: &str, timeout: Duration) -> Result<JobView, String> {
        let deadline = Instant::now() + timeout;
        loop {
            // 回放线程会在收到结束标记时发布快照；等待中不复制整份输出。
            if let Some(view) = lock(&self.finished).get(job_id).filter(|v| v.done).cloned() {
                return Ok(view);
            }
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() || lock(&self.job_index).get(job_id).is_none() {
                let mut view = self.poll_job(job_id)?;
                view.timed_out = !view.done;
                return Ok(view);
            }
            std::thread::sleep(left.min(Duration::from_millis(40)));
        }
    }

    pub fn poll_job(&self, job_id: &str) -> Result<JobView, String> {
        let session_id = lock(&self.job_index)
            .get(job_id)
            .cloned()
            .ok_or_else(|| "没有这条命令。它可能属于另一个进程。".to_string())?;
        let Some(mind) = lock(&self.screens).get(&session_id).cloned() else {
            return lock(&self.finished)
                .get(job_id)
                .cloned()
                .ok_or_else(|| "这条命令所在的终端已经关闭".to_string());
        };
        let finish = {
            let mut mind = lock(&mind);
            let finish = observe_job(&mut mind);
            if let Some(view) = snapshot(&session_id, &mind).filter(|view| view.job_id == job_id) {
                lock(&self.finished).insert(view.job_id.clone(), view);
            }
            finish
        };
        self.apply_finish(finish);
        lock(&self.finished)
            .get(job_id)
            .cloned()
            .ok_or_else(|| "没有这条命令".to_string())
    }

    pub fn cancel_job(&self, job_id: &str) -> Result<JobView, String> {
        let session_id = lock(&self.job_index)
            .get(job_id)
            .cloned()
            .ok_or_else(|| "没有这条命令".to_string())?;
        self.request_interrupt(&session_id, Some(job_id))?;
        self.poll_job(job_id)
    }

    /// 用户主动中断当前终端，发送成功不代表远程进程已经结束。
    pub fn interrupt(&self, session_id: &str) -> Result<(), String> {
        self.request_interrupt(session_id, None)
    }

    /// 先取 IO 再锁任务，避免与列出标签时的加锁顺序相反。
    fn request_interrupt(&self, id: &str, expected: Option<&str>) -> Result<(), String> {
        let io = lock(&self.tabs).get(id).map(|tab| tab.io.clone())
            .ok_or("终端已关闭，请重新打开后再操作。")?;
        let mind = self.mind(id)?;
        let mut state = lock(&mind);
        let current = state.job.as_mut().filter(|j| !j.done);
        if let Some(job_id) = expected {
            if !current.as_ref().is_some_and(|j| j.id == job_id && !j.cancelled) {
                return Ok(());
            }
        }
        Self::send_raw(io, "\u{3}")?;
        if let Some(job) = current {
            job.cancelled = true;
        }
        Ok(())
    }

    fn register_mind(
        &self,
        id: &str,
        shell: ShellKind,
        cwd: Option<String>,
        kind: &str,
        alias: &str,
        host_id: Option<String>,
    ) {
        lock(&self.screens).insert(
            id.to_string(),
            Arc::new(Mutex::new(TabMind {
                shell,
                cwd,
                last_exit: None,
                screen: Screen::new(),
                assembler: LineAssembler::new(),
                job: None,
                alias: alias.to_string(),
                kind: kind.to_string(),
                host_id,
            })),
        );
    }

    fn mind(&self, session_id: &str) -> Result<Arc<Mutex<TabMind>>, String> {
        lock(&self.screens)
            .get(session_id)
            .cloned()
            .ok_or_else(|| "找不到这个会话".to_string())
    }

    fn write_raw(&self, session_id: &str, data: &str) -> Result<(), String> {
        let io = {
            let tabs = lock(&self.tabs);
            tabs.get(session_id)
                .map(|tab| tab.io.clone())
                .ok_or_else(|| "找不到这个会话".to_string())?
        };
        Self::send_raw(io, data)
    }

    /// 将输入交给已经选定的终端。
    fn send_raw(io: TabIo, data: &str) -> Result<(), String> {
        let ok = match io {
            TabIo::Local(session) => lock(&session).write(data.as_bytes()).is_ok(),
            TabIo::Remote(remote) => remote.pty.write(data.as_bytes()),
        };
        if ok {
            Ok(())
        } else {
            Err("终端已经关闭".into())
        }
    }

    fn tab_meta(&self, session_id: &str) -> TabMeta {
        let tabs = lock(&self.tabs);
        let screens = lock(&self.screens);
        let cwd = screens.get(session_id).and_then(|mind| lock(mind).cwd.clone());
        if let Some(tab) = tabs.get(session_id) {
            TabMeta {
                alias: Some(tab.info.alias.clone()),
                host_id: tab.host_id.clone(),
                kind: tab.info.kind.clone(),
                cwd,
            }
        } else {
            TabMeta {
                alias: None,
                host_id: None,
                kind: "local".into(),
                cwd,
            }
        }
    }

    fn history_handle(&self) -> Option<Arc<CommandHistory>> {
        lock(&self.history).clone()
    }

    fn apply_finish(&self, finish: Option<HistoryFinish>) {
        let Some(finish) = finish else { return };
        if let Some(history) = self.history_handle() {
            history.finish(&finish.id, finish.exit_code, finish.cwd, finish.ok);
        }
    }

    /// 非 PTY 操作通过共享辅助连接池执行；并发操作各占一条独立 SSH 连接，不会被单线程 actor 串行化。
    pub fn with_ssh<T: Send + 'static>(
        &self,
        session_id: &str,
        op: impl FnOnce(&Session) -> Result<T, String> + Send + 'static,
    ) -> Result<T, String> {
        self.remote(session_id)?.aux.call(op)
    }

    /// 兼容旧调用：辅助池本身没有 30 秒短请求墙钟限制，由具体 SSH 操作自身控制超时。
    pub fn with_ssh_unbounded<T: Send + 'static>(
        &self,
        session_id: &str,
        op: impl FnOnce(&Session) -> Result<T, String> + Send + 'static,
    ) -> Result<T, String> {
        self.remote(session_id)?.aux.call(op)
    }

    pub fn sample_metrics(&self, session_id: &str) -> Result<crate::monitor::ServerMetrics, String> {
        let remote = self.remote(session_id)?;
        sample_probe(&remote.aux, &remote.probes)
    }

    fn remote(&self, session_id: &str) -> Result<RemoteTab, String> {
        let tabs = lock(&self.tabs);
        let tab = tabs.get(session_id).ok_or_else(|| "找不到这个会话".to_string())?;
        match &tab.io {
            TabIo::Remote(remote) => Ok(remote.clone()),
            TabIo::Local(_) => Err("会话未连接到 SSH 主机".into()),
        }
    }
}

struct TabMeta {
    alias: Option<String>,
    host_id: Option<String>,
    kind: String,
    cwd: Option<String>,
}

/// 统一终端尺寸的入口默认值。
pub(crate) fn terminal_size(input: &Value, defaults: (u32, u32)) -> Result<(u32, u32), String> {
    let dimension = |key: &str, default| match input.get(key) {
        None => Ok(default),
        Some(value) => value.as_u64().and_then(|n| u32::try_from(n).ok())
            .ok_or_else(|| "终端行列数无效，请调整窗口大小后重试。".to_string()),
    };
    Ok((dimension("cols", defaults.0)?, dimension("rows", defaults.1)?))
}

pub(crate) fn clamp_cols(value: u32, fallback: u32) -> u32 {
    let fb = fallback.max(20).min(512);
    if value < 20 { fb } else { value.min(512) }
}

pub(crate) fn clamp_rows(value: u32, fallback: u32) -> u32 {
    let fb = fallback.max(5).min(256);
    if value < 5 { fb } else { value.min(256) }
}

/// 只认明确的 shell 提示。
fn fish_note(note: &str) -> bool {
    note.trim().eq_ignore_ascii_case("fish")
        || note.split_whitespace().any(|word| word.eq_ignore_ascii_case("shell=fish"))
}

#[test]
fn shell_notes_only_use_explicit_markers() {
    assert!(!fish_note("fishery application"));
    assert!(fish_note("fish"));
    assert!(fish_note("host shell=fish"));
    assert!(!fish_note("shell=fishery"));
}

fn command_nonce() -> String {
    Uuid::new_v4().simple().to_string().chars().take(8).collect()
}

fn observe_job(mind: &mut TabMind) -> Option<HistoryFinish> {
    let TabMind { job, screen, cwd, last_exit, .. } = mind;
    let job = job.as_mut()?;
    if job.done {
        return None;
    }
    let now_mark = screen.mark();
    if now_mark < job.scan_cursor {
        job.scan_cursor = job.log_mark;
        job.scan_buffer.clear();
    }
    let (chunk, wrapped) = screen.since(job.scan_cursor);
    job.scan_cursor = now_mark;
    if wrapped {
        job.scan_buffer.clear();
    }
    job.scan_buffer.push_str(&chunk);
    let (code, new_cwd) = scan_end_marker(&mut job.scan_buffer, &job.nonce)?;
    job.done = true;
    job.exit_code = Some(code);
    job.cwd = Some(new_cwd.clone());
    *cwd = Some(new_cwd.clone());
    *last_exit = Some(code);
    job.history_id.clone().map(|id| HistoryFinish {
        id,
        exit_code: Some(code),
        cwd: Some(new_cwd),
        ok: Some(code == 0),
    })
}

/// 增量查找命令结束标记。只保留可能是标记前缀的尾部，跨分块拼接时不会漏判。
fn scan_end_marker(buffer: &mut String, nonce: &str) -> Option<(i32, String)> {
    const MAX_PENDING_MARKER: usize = 4096;
    let key = format!("__TS_END_{nonce}__ ec=");
    if let Some(idx) = buffer.rfind(&key) {
        if !buffer[idx..].contains('\n') {
            if idx > 0 {
                buffer.drain(..idx);
            }
            if buffer.len() > MAX_PENDING_MARKER {
                let mut cut = buffer.len() - MAX_PENDING_MARKER;
                while cut < buffer.len() && !buffer.is_char_boundary(cut) {
                    cut += 1;
                }
                buffer.drain(..cut);
            }
            return None;
        }
        let candidate = buffer[idx..].to_string();
        let found = parse_end_marker(&candidate, nonce);
        buffer.clear();
        return found;
    }
    let keep = (0..key.len()).rev().find(|&len| buffer.ends_with(&key[..len])).unwrap_or(0);
    if keep == 0 {
        buffer.clear();
    } else if buffer.len() > keep {
        let cut = buffer.len() - keep;
        if buffer.is_char_boundary(cut) {
            buffer.drain(..cut);
        } else {
            buffer.clear();
        }
    }
    None
}

fn snapshot(session_id: &str, mind: &TabMind) -> Option<JobView> {
    let job = mind.job.as_ref()?;
    let (raw, log_cut) = mind.screen.since(job.log_mark);
    let marker = parse_end_marker(&raw, &job.nonce);
    let (stdout, cut) = truncate_output(transcript_before_marker(&raw, &job.nonce), 200_000);
    let done = job.done || marker.is_some();
    let waiting_for_input = if done {
        None
    } else {
        detect_interactive_prompt(&stdout).map(str::to_string)
    };
    Some(JobView {
        job_id: job.id.clone(),
        session_id: session_id.to_string(),
        command: job.command.clone(),
        done,
        cancelled: job.cancelled && done && job.exit_code != Some(0),
        timed_out: false,
        exit_code: job.exit_code.or_else(|| marker.as_ref().map(|(code, _)| *code)),
        cwd: job.cwd.clone().or_else(|| marker.map(|(_, cwd)| cwd)).or(mind.cwd.clone()),
        stdout,
        truncated: log_cut || cut,
        streams: "merged".into(),
        waiting_for_input,
    })
}

fn apply_terminal_output(event: &HubEvent, hub: &SessionHub) {
    match event {
        HubEvent::Term { session_id, data, .. } => ingest_terminal_bytes(session_id, data, hub),
        HubEvent::Text(raw) => {
            let Ok(msg) = serde_json::from_str::<Value>(raw) else { return };
            let Some(session_id) = msg.get("sessionId").and_then(Value::as_str) else { return };
            match msg["type"].as_str() {
                Some("term:closed") => { hub.close_session(session_id); }
                Some("term:data") => {
                    // 兼容旧事件格式；新 PTY 输出直接走 HubEvent::Term，不再做 Base64/JSON 往返。
                    let Some(data) = msg.get("data").and_then(Value::as_str) else { return };
                    let Ok(bytes) = base64::engine::general_purpose::STANDARD.decode(data) else { return };
                    ingest_terminal_bytes(session_id, &bytes, hub);
                }
                _ => {}
            }
        }
    }
}

fn ingest_terminal_bytes(session_id: &str, bytes: &[u8], hub: &SessionHub) {
    let Some(mind) = lock(&hub.screens).get(session_id).cloned() else { return };
    let (finish, view) = {
        let mut mind = lock(&mind);
        mind.screen.ingest(bytes);
        // 没有新完成事件时不要为每帧复制整个终端记录。
        if mind.job.as_ref().is_none_or(|job| job.done) { return; }
        let finish = observe_job(&mut mind);
        if !mind.job.as_ref().is_some_and(|job| job.done) { return; }
        let view = snapshot(session_id, &mind);
        (finish, view)
    };
    if let Some(view) = view {
        lock(&hub.finished).insert(view.job_id.clone(), view);
    }
    if let Some(finish) = finish {
        if let Some(history) = lock(&hub.history).clone() {
            history.finish(&finish.id, finish.exit_code, finish.cwd, finish.ok);
            hub.broadcast(json!({"type": "catalog:changed", "kind": "history"}));
        }
    }
}

fn remember_fingerprints(hosts: &Arc<Mutex<HostStore>>, learned: &[(String, String)]) -> Result<(), String> {
    let mut guard = lock(hosts);
    for (id, fingerprint) in learned {
        if !fingerprint.is_empty() {
            guard.remember_fingerprint(id, fingerprint).map_err(|err| err.to_string())?;
        }
    }
    Ok(())
}

fn open_shell(session: &Session, cols: u32, rows: u32) -> Result<ssh2::Channel, String> {
    session.set_blocking(true);
    let mut channel = session.channel_session().map_err(|err| err.to_string())?;
    channel
        .request_pty("xterm-256color", None, Some((cols, rows, 0, 0)))
        .map_err(|err| format!("无法打开远程终端: {err}"))?;
    channel.shell().map_err(|err| format!("无法启动远程 Shell: {err}"))?;
    Ok(channel)
}

mod metrics;
use metrics::{metrics_loop, sample_probe};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn terminal_size_rejects_wrapping_coordinates() {
        assert!(terminal_size(&json!({"cols": 4294967380_u64}), (80, 24)).is_err());
        assert!(terminal_size(&json!({"rows": -1}), (80, 24)).is_err());
        assert_eq!(terminal_size(&json!({}), (80, 24)).unwrap(), (80, 24));
    }

    #[test]
    fn test_clamp_cols_rejects_tiny_values() {
        assert_eq!(clamp_cols(0, 80), 80);
        assert_eq!(clamp_cols(1, 80), 80);
        assert_eq!(clamp_cols(2, 80), 80);
        assert_eq!(clamp_cols(19, 80), 80);
        assert_eq!(clamp_cols(20, 80), 20);
        assert_eq!(clamp_cols(100, 80), 100);
        assert_eq!(clamp_cols(1000, 80), 512);
    }

    #[test]
    fn test_clamp_rows_rejects_tiny_values() {
        assert_eq!(clamp_rows(0, 24), 24);
        assert_eq!(clamp_rows(1, 24), 24);
        assert_eq!(clamp_rows(4, 24), 24);
        assert_eq!(clamp_rows(5, 24), 5);
        assert_eq!(clamp_rows(30, 24), 30);
        assert_eq!(clamp_rows(500, 24), 256);
    }

    #[test]
    fn test_insert_finished_bounded_evicts_old_entries_on_capacity() {
        let mut map = HashMap::new();
        for i in 0..MAX_FINISHED_JOBS + 50 {
            let key = format!("job_{i}");
            let view = JobView {
                job_id: key.clone(),
                session_id: "sess_1".into(),
                command: "echo test".into(),
                done: true,
                cancelled: false,
                timed_out: false,
                exit_code: Some(0),
                cwd: Some("/root".into()),
                stdout: "output".into(),
                truncated: false,
                streams: "output".into(),
                waiting_for_input: None,
            };
            insert_finished_bounded(&mut map, key, view);
        }
        assert_eq!(map.len(), MAX_FINISHED_JOBS);
    }

    #[test]
    fn test_insert_job_index_bounded_evicts_old_entries_on_capacity() {
        let mut map = HashMap::new();
        for i in 0..MAX_JOB_INDEX + 100 {
            let key = format!("job_{i}");
            insert_job_index_bounded(&mut map, key, "sess_1".into());
        }
        assert_eq!(map.len(), MAX_JOB_INDEX);
    }

    #[test]
    fn test_write_input_skips_history_on_secret_prompt() {
        let history = Arc::new(crate::history::CommandHistory::memory());
        let hub = SessionHub::new(2000);
        hub.set_history(history.clone());

        let mut screen = Screen::new();
        screen.ingest(b"[sudo] password for ops: ");
        {
            let mut screens = lock(&hub.screens);
            screens.insert(
                "sess_secret".into(),
                Arc::new(Mutex::new(TabMind {
                    shell: ShellKind::Posix,
                    kind: "ssh".into(),
                    alias: "prod".into(),
                    host_id: None,
                    cwd: None,
                    last_exit: None,
                    screen,
                    assembler: LineAssembler::new(),
                    job: None,
                })),
            );
        }

        let _ = hub.write_input("sess_secret", "SuperSecretPass!\n", "user");
        assert!(
            history.search(None, None, 10).is_empty(),
            "password typed at secret prompt must not be saved in command history"
        );
    }

    #[test]
    fn bounded_map_evicts_oldest_fifo_and_keeps_newest() {
        let mut map = BoundedMap::new(3);
        for i in 0..10 {
            map.insert(format!("job_{i}"), i);
        }
        assert_eq!(map.len(), 3);
        assert!(map.get("job_0").is_none());
        assert!(map.get("job_6").is_none());
        assert_eq!(map.get("job_7"), Some(&7));
        assert_eq!(map.get("job_8"), Some(&8));
        assert_eq!(map.get("job_9"), Some(&9));
    }

    #[test]
    fn detect_interactive_prompt_identifies_password_confirm_and_pager() {
        assert_eq!(detect_interactive_prompt("[sudo] password for ops: "), Some("password_prompt"));
        assert_eq!(
            detect_interactive_prompt("Do you want to continue? [Y/n] "),
            Some("confirm_prompt")
        );
        assert_eq!(
            detect_interactive_prompt("Are you sure you want to continue connecting (yes/no/[fingerprint])? "),
            Some("confirm_prompt")
        );
        assert_eq!(detect_interactive_prompt("line 1\nline 2\n--More--"), Some("pager_prompt"));
        assert_eq!(detect_interactive_prompt("lines 1-20/40 (END)"), Some("pager_prompt"));
        assert_eq!(detect_interactive_prompt("Compiling tianshell v0.0.1\nFinished"), None);
    }

    #[test]
    fn slice_from_cursor_handles_utf8_boundaries_and_resets_when_truncated() {
        let text = "进度：50%\n完成";
        let (delta, next, reset) = slice_from_cursor(text, 0);
        assert_eq!(delta, text);
        assert_eq!(next, text.len());
        assert!(!reset);

        // 落在多字节中文中间位置时应向后对齐字符边界，不 panic
        let (aligned, next2, reset2) = slice_from_cursor(text, 1);
        assert_eq!(aligned, "度：50%\n完成");
        assert_eq!(next2, text.len());
        assert!(!reset2);

        // cursor 超过当前长度时重置并返回全文
        let (full, next3, reset3) = slice_from_cursor(text, 9999);
        assert_eq!(full, text);
        assert_eq!(next3, text.len());
        assert!(reset3);
    }
}

#[test]
fn cancel_requires_delivery_and_stays_pending_until_completion() {
    let hub = SessionHub::new(2000);
    let id = hub.open_local(80, 24).unwrap().session_id;
    // shell 尚未安装信号处理时，Ctrl+C 会直接终止 Unix 子进程。
    // 仅在确实收到执行结果后中断，避免把输入回显当成就绪信号。
    let probe = if cfg!(windows) { "Write-Output ('TIAN_' + 'READY')\r" } else { "printf 'TIAN_%s\\n' READY\r" };
    hub.write_raw(&id, probe).unwrap();
    let deadline = std::time::Instant::now() + Duration::from_secs(10);
    while !hub.read_screen(&id, 2048).unwrap()["text"].as_str().unwrap().contains("TIAN_READY") {
        assert!(std::time::Instant::now() < deadline, "本地 shell 未就绪");
        std::thread::sleep(Duration::from_millis(20));
    }
    let mind = hub.mind(&id).unwrap();
    lock(&mind).job = Some(LiveJob {
        id: "live".into(), nonce: "test".into(), history_id: None, log_mark: 0,
        scan_cursor: 0, scan_buffer: String::new(),
        command: "pwd".into(), done: false, cancelled: false, exit_code: None, cwd: None,
    });
    lock(&hub.job_index).insert("live".into(), id.clone());
    let view = hub.cancel_job("live").unwrap();
    hub.close_session(&id);
    assert!(!view.done);
}

#[test]
fn multiline_paste_does_not_store_unconfirmed_prompt_responses() {
    let history = Arc::new(crate::history::CommandHistory::memory());
    let hub = SessionHub::new(1000);
    hub.set_history(history.clone());
    let id = hub.open_local(80, 24).unwrap().session_id;
    hub.write_input(&id, "echo ok\recho second\r", "user").unwrap();
    hub.close_all();
    assert!(history.search(None, None, 10).iter().all(|entry| !entry.command.contains("second")));
}

#[test]
fn close_marks_outstanding_history_as_failed() {
    let history = Arc::new(crate::history::CommandHistory::memory());
    let hub = SessionHub::new(1000);
    hub.set_history(history.clone());
    let id = hub.open_local(80, 24).unwrap().session_id;
    hub.begin_command(&id, if cfg!(windows) { "Start-Sleep 10" } else { "sleep 10" }, "test").unwrap();
    hub.close_session(&id);
    assert_eq!(history.search(None, None, 1)[0].ok, Some(false));
}

#[test]
fn terminal_pump_releases_bus_and_closed_tab() {
    let hub = SessionHub::new(1000);
    let tab = hub.open_local(80, 24).unwrap();
    hub.broadcast(json!({"type":"term:closed","sessionId":tab.session_id}));
    for _ in 0..100 {
        if hub.list_sessions().is_empty() { break; }
        std::thread::sleep(Duration::from_millis(10));
    }
    let removed = hub.list_sessions().is_empty();
    hub.close_all();
    let events = hub.subscribe();
    drop(hub);
    for _ in 0..100 {
        if events.is_closed() { break; }
        std::thread::sleep(Duration::from_millis(10));
    }
    assert!(removed && events.is_closed());
}

#[test]
fn observe_job_scans_marker_incrementally_across_single_byte_chunks() {
    let screen = Screen::new();
    let mark = screen.mark();
    let mut mind = TabMind {
        shell: ShellKind::Posix,
        cwd: None,
        last_exit: None,
        screen,
        assembler: LineAssembler::new(),
        job: Some(LiveJob {
            id: "job-1".into(),
            nonce: "abcd1234".into(),
            history_id: Some("history-1".into()),
            log_mark: mark,
            scan_cursor: mark,
            scan_buffer: String::new(),
            command: "echo hi".into(),
            done: false,
            cancelled: false,
            exit_code: None,
            cwd: None,
        }),
        alias: "test".into(),
        kind: "ssh".into(),
        host_id: None,
    };
    let output = b"old output line\n__TS_END_abcd1234__ ec=0 cwd=/srv/app\n";
    let split = output.len() / 2;
    for chunk in [&output[..split], &output[split..]] {
        mind.screen.ingest(chunk);
        let _ = observe_job(&mut mind);
    }
    let job = mind.job.as_ref().unwrap();
    assert!(job.done);
    assert_eq!(job.exit_code, Some(0));
    assert_eq!(mind.cwd.as_deref(), Some("/srv/app"));
    assert!(!mind.screen.since(job.log_mark).1);
}

#[test]
fn metrics_watch_is_tracked_per_connection_for_multiple_windows() {
    let hub = SessionHub::new(1000);
    assert!(!hub.metrics_watch.is_watched("s1"));
    hub.dispatch_connection("conn-a", r#"{"type":"metrics:watch","sessionId":"s1"}"#);
    hub.dispatch_connection("conn-b", r#"{"type":"metrics:watch","sessionId":"s2"}"#);
    assert!(hub.metrics_watch.is_watched("s1"));
    assert!(hub.metrics_watch.is_watched("s2"));
    hub.dispatch_connection("conn-a", r#"{"type":"metrics:watch","sessionId":null}"#);
    assert!(!hub.metrics_watch.is_watched("s1"));
    assert!(hub.metrics_watch.is_watched("s2"), "窗口 A 离开监控页不能停掉窗口 B 的采样");
    hub.clear_metrics_watch("conn-b");
    assert!(!hub.metrics_watch.is_watched("s2"));
}

#[test]
fn scan_end_marker_ignores_echoed_format_string_in_same_chunk() {
    let mut buffer = String::from(
        "printf '\\n__TS_END_abcd1234__ ec=%s cwd=%s\\n' \"$?\" \"$PWD\"\r\nhello\r\n__TS_END_abcd1234__ ec=0 cwd=/srv\r\n",
    );
    assert_eq!(scan_end_marker(&mut buffer, "abcd1234"), Some((0, "/srv".to_string())));
    let mut only_echo = String::from("printf '__TS_END_abcd1234__ ec=%s cwd=%s' \\n\r\n");
    assert!(scan_end_marker(&mut only_echo, "abcd1234").is_none());
}

#[test]
fn scan_end_marker_handles_byte_by_byte_and_ignores_absent_marker() {
    let mut buffer = String::new();
    let output = "prefix\n__TS_END_abcd1234__ ec=7 cwd=/tmp/x\n";
    let mut found = None;
    for ch in output.chars() {
        buffer.push(ch);
        if let Some(value) = scan_end_marker(&mut buffer, "abcd1234") {
            found = Some(value);
            break;
        }
    }
    assert_eq!(found, Some((7, "/tmp/x".to_string())));
    let mut noise = String::from("some ordinary output without the marker");
    for _ in 0..100 {
        assert!(scan_end_marker(&mut noise, "abcd1234").is_none());
    }
    assert!(noise.len() <= 32);
}
