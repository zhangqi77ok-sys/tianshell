use std::cell::RefCell;
use std::collections::HashMap;
use std::io::{BufRead, Write};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use crate::bindings::BindingStore;
use crate::history::{load_token_quietly, CommandHistory};
use crate::hub::SessionHub;
use crate::monitor::sample_remote_metrics;
use crate::paths::resolve_data_dir;
use crate::redact::{redact_json_value, redact_secrets};
use crate::runtime::MCP_PROTOCOL;
use crate::sftp::{
    filter_list_entries, list_dir, mkdir, patch_text, read_text_range, sha256_hex, slice_text_lines,
    write_text, ListQuery, SftpError,
};
use crate::ssh::{connect_chain, resolve_targets, HostProfile, SshError, SshTarget};
use crate::state::lock;
use crate::store::{HostStore, SettingsStore, SnippetStore, TunnelStore};
use crate::tunnel::TunnelManager;
use crate::vault::load_or_create_master_key;
use crate::VERSION;

const SUPPORTED_PROTOCOLS: &[&str] = &["2025-06-18", "2025-03-26", "2024-11-05"];
const SSH_POOL_TTL: Duration = Duration::from_secs(60);
const SSH_POOL_MAX_IDLE: usize = 16;
pub(crate) const HOST_PROFILE_TTL: Duration = Duration::from_secs(600);
pub(crate) const MAX_HOST_PROFILES: usize = 64;

thread_local! {
    static CURRENT_MCP_REQUEST_KEY: RefCell<Option<String>> = const { RefCell::new(None) };
}

struct RequestScope<'a> {
    handler: &'a McpHandler,
    key: String,
    prev: Option<String>,
}

impl<'a> RequestScope<'a> {
    fn enter(handler: &'a McpHandler, key: String) -> Self {
        let prev = CURRENT_MCP_REQUEST_KEY.with(|slot| slot.borrow_mut().replace(key.clone()));
        Self { handler, key, prev }
    }
}

impl Drop for RequestScope<'_> {
    fn drop(&mut self) {
        lock(&self.handler.active_jobs).remove(&self.key);
        CURRENT_MCP_REQUEST_KEY.with(|slot| {
            *slot.borrow_mut() = self.prev.take();
        });
    }
}

struct PoolEntry<T> {
    conn: T,
    last_used: Instant,
}

/// 轻量空闲连接池：checkout 取出独占使用（网络 IO 期间不持池锁），完成后健康归还，超 TTL 或超容量自动淘汰。
pub(crate) struct ConnectionPool<T> {
    entries: Mutex<HashMap<String, PoolEntry<T>>>,
    ttl: Duration,
    max_idle: usize,
}

impl<T> ConnectionPool<T> {
    pub(crate) fn new(ttl: Duration, max_idle: usize) -> Self {
        Self {
            entries: Mutex::new(HashMap::new()),
            ttl,
            max_idle: max_idle.max(1),
        }
    }

    pub(crate) fn checkout(&self, key: &str) -> Option<T> {
        let mut map = lock(&self.entries);
        self.prune_expired(&mut map);
        map.remove(key).map(|entry| entry.conn)
    }

    pub(crate) fn checkin(&self, key: String, conn: T) {
        let mut map = lock(&self.entries);
        self.prune_expired(&mut map);
        if map.len() >= self.max_idle && !map.contains_key(&key) {
            if let Some(oldest_key) = map
                .iter()
                .min_by_key(|(_, entry)| entry.last_used)
                .map(|(k, _)| k.clone())
            {
                map.remove(&oldest_key);
            }
        }
        map.insert(
            key,
            PoolEntry {
                conn,
                last_used: Instant::now(),
            },
        );
    }

    #[cfg(test)]
    pub(crate) fn len(&self) -> usize {
        let mut map = lock(&self.entries);
        self.prune_expired(&mut map);
        map.len()
    }

    fn prune_expired(&self, map: &mut HashMap<String, PoolEntry<T>>) {
        let ttl = self.ttl;
        map.retain(|_, entry| entry.last_used.elapsed() <= ttl);
    }
}

/// 区分底层传输断开、不可重试的会话污染（如执行超时）与业务错误：
/// - `Transport`: 仅复用连接发生传输断开时丢弃并重拨重试 1 次；
/// - `Discard`: 丢弃当前连接防止半关闭状态污染连接池，但不重试（防止超时命令被执行两次）；
/// - `App`: 业务错误直接返回并保留健康连接。
pub(crate) enum SshOpError {
    Transport(String),
    Discard(String),
    App(String),
}

impl SshOpError {
    pub(crate) fn from_sftp(prefix: &str, err: SftpError) -> Self {
        let msg = format!("{prefix}: {err}");
        let is_transport = match &err {
            SftpError::Ssh(e) => matches!(e.code(), ssh2::ErrorCode::Session(_)),
            SftpError::Io(e) => matches!(
                e.kind(),
                std::io::ErrorKind::BrokenPipe
                    | std::io::ErrorKind::ConnectionReset
                    | std::io::ErrorKind::ConnectionAborted
                    | std::io::ErrorKind::UnexpectedEof
                    | std::io::ErrorKind::TimedOut
            ),
            SftpError::Utf8(_) | SftpError::Rejected(_) => false,
        };
        if is_transport {
            Self::Transport(msg)
        } else {
            Self::App(msg)
        }
    }

    pub(crate) fn from_ssh(prefix: &str, err: SshError) -> Self {
        let msg = format!("{prefix}: {err}");
        let lower = msg.to_ascii_lowercase();
        if lower.contains("timeout") || lower.contains("timed out") {
            return Self::Discard(msg);
        }
        let is_transport = matches!(err, SshError::Ssh(_) | SshError::Io(_));
        if is_transport {
            Self::Transport(msg)
        } else {
            Self::App(msg)
        }
    }
}

pub(crate) fn pool_key_for_chain(chain: &[SshTarget]) -> String {
    chain
        .iter()
        .map(|t| format!("{}@{}:{}:{}", t.id, t.username, t.host, t.port))
        .collect::<Vec<_>>()
        .join("->")
}

mod sudo;
mod contract;

pub fn tool_names() -> &'static [&'static str] {
    &[
        "workbench_overview",
        "list_hosts",
        "add_host",
        "read_host_credentials",
        "sudo_run",
        "list_groups",
        "list_terminal_sessions",
        "open_terminal",
        "close_terminal",
        "read_terminal",
        "write_terminal",
        "interrupt_terminal",
        "run_command",
        "start_command",
        "poll_command",
        "cancel_command",
        "session_status",
        "search_history",
        "list_snippets",
        "save_snippet",
        "run_snippet",
        "list_tunnels",
        "start_tunnel",
        "stop_tunnel",
        "open_ephemeral_tunnel",
        "close_ephemeral_tunnel",
        "get_settings",
        "list_bindings",
        "save_binding",
        "delete_binding",
        "set_host_note",
        "sftp_list",
        "sftp_stat",
        "sftp_mkdir",
        "sftp_rename",
        "sftp_chmod",
        "sftp_delete",
        "sftp_read",
        "sftp_patch",
        "sftp_write",
        "sftp_download",
        "sftp_upload",
        "sftp_transfer",
        "remote_grep",
        "remote_find",
        "batch_run",
        "probe_host",
        "system_metrics",
    ]
}

#[derive(Debug, Serialize, Deserialize)]
pub struct JsonRpcRequest {
    pub jsonrpc: String,
    pub id: Option<Value>,
    pub method: String,
    #[serde(default)]
    pub params: Option<Value>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionRecord {
    pub id: String,
    pub alias: String,
    pub host: String,
    pub command: String,
    pub status: String,
    #[serde(rename = "exitCode")]
    pub exit_code: Option<i32>,
    #[serde(rename = "timedOut", skip_serializing_if = "Option::is_none")]
    pub timed_out: Option<bool>,
    pub error: Option<String>,
}

pub struct WorkbenchMcp {
    pub hosts: Arc<Mutex<HostStore>>,
    pub snippets: Arc<Mutex<SnippetStore>>,
    pub tunnel_rules: Arc<Mutex<TunnelStore>>,
    pub tunnels: Arc<TunnelManager>,
    pub settings: Arc<Mutex<SettingsStore>>,
    pub bindings: Arc<BindingStore>,
    pub hub: Arc<SessionHub>,
    pub history: Arc<CommandHistory>,
    pub token: String,
}

const MAX_EXEC_RECORDS: usize = 256;

pub struct McpHandler {
    pub(crate) hosts: Arc<Mutex<HostStore>>,
    pub(crate) snippets: Option<Arc<Mutex<SnippetStore>>>,
    pub(crate) tunnel_rules: Option<Arc<Mutex<TunnelStore>>>,
    pub(crate) tunnels: Option<Arc<TunnelManager>>,
    pub(crate) settings: Option<Arc<Mutex<SettingsStore>>>,
    pub(crate) bindings: Option<Arc<BindingStore>>,
    pub(crate) terminals: Option<Arc<SessionHub>>,
    pub(crate) history: Arc<CommandHistory>,
    pub(crate) token: String,
    pub(crate) sessions: Mutex<crate::hub::BoundedMap<SessionRecord>>,
    pub(crate) ssh_pool: ConnectionPool<ssh2::Session>,
    pub(crate) host_profiles: Mutex<HashMap<String, (HostProfile, Instant)>>,
    pub(crate) active_jobs: Mutex<HashMap<String, String>>,
}

impl McpHandler {
    pub fn new() -> Result<Self, Box<dyn std::error::Error>> {
        let data_dir = resolve_data_dir();
        std::fs::create_dir_all(&data_dir)?;
        let key = load_or_create_master_key(&data_dir.join("vault.key"))?;
        let hosts = HostStore::load(data_dir.join("hosts.json"), key)?;
        let snippets = SnippetStore::load(data_dir.join("snippets.json"))?;
        let tunnel_rules = TunnelStore::load(data_dir.join("tunnels.json"))?;
        let settings = SettingsStore::load(data_dir.join("settings.json"))?;
        let bindings = BindingStore::open(data_dir.join("bindings.json"))?;
        let history = CommandHistory::open(data_dir.join("command-history.json"))?;
        let token = load_token_quietly(&data_dir);
        history.set_token(&token);
        Ok(Self {
            hosts: Arc::new(Mutex::new(hosts)),
            snippets: Some(Arc::new(Mutex::new(snippets))),
            tunnel_rules: Some(Arc::new(Mutex::new(tunnel_rules))),
            tunnels: Some(Arc::new(TunnelManager::new())),
            settings: Some(Arc::new(Mutex::new(settings))),
            bindings: Some(Arc::new(bindings)),
            terminals: None,
            history: Arc::new(history),
            token,
            sessions: Mutex::new(crate::hub::BoundedMap::new(MAX_EXEC_RECORDS)),
            ssh_pool: ConnectionPool::new(SSH_POOL_TTL, SSH_POOL_MAX_IDLE),
            host_profiles: Mutex::new(HashMap::new()),
            active_jobs: Mutex::new(HashMap::new()),
        })
    }

    pub fn from_hosts(hosts: Arc<Mutex<HostStore>>) -> Self {
        Self::with_terminals(hosts, None)
    }

    pub fn with_terminals(hosts: Arc<Mutex<HostStore>>, terminals: Option<Arc<SessionHub>>) -> Self {
        Self {
            hosts,
            snippets: None,
            tunnel_rules: None,
            tunnels: None,
            settings: None,
            bindings: None,
            terminals,
            history: Arc::new(CommandHistory::memory()),
            token: String::new(),
            sessions: Mutex::new(crate::hub::BoundedMap::new(MAX_EXEC_RECORDS)),
            ssh_pool: ConnectionPool::new(SSH_POOL_TTL, SSH_POOL_MAX_IDLE),
            host_profiles: Mutex::new(HashMap::new()),
            active_jobs: Mutex::new(HashMap::new()),
        }
    }

    pub fn for_workbench(parts: WorkbenchMcp) -> Self {
        parts.history.set_token(&parts.token);
        Self {
            hosts: parts.hosts,
            snippets: Some(parts.snippets),
            tunnel_rules: Some(parts.tunnel_rules),
            tunnels: Some(parts.tunnels),
            settings: Some(parts.settings),
            bindings: Some(parts.bindings),
            terminals: Some(parts.hub),
            history: parts.history,
            token: parts.token,
            sessions: Mutex::new(crate::hub::BoundedMap::new(MAX_EXEC_RECORDS)),
            ssh_pool: ConnectionPool::new(SSH_POOL_TTL, SSH_POOL_MAX_IDLE),
            host_profiles: Mutex::new(HashMap::new()),
            active_jobs: Mutex::new(HashMap::new()),
        }
    }

    pub fn handle_request(&self, req: JsonRpcRequest) -> Option<Value> {
        let Some(id) = req.id.clone() else {
            self.handle_notification(&req);
            return None;
        };
        let _scope = RequestScope::enter(self, id.to_string());
        let result = match req.method.as_str() {
            "initialize" => Ok(self.handle_initialize(req.params.as_ref())),
            "tools/list" => Ok(self.handle_tools_list()),
            "tools/call" => {
                let mut params = req.params.unwrap_or_else(|| json!({}));
                let grant = params["name"] == "read_host_credentials";
                Ok(match contract::validate(self.catalog(), &mut params) {
                    Err(message) => contract::response(tool_text(self.scrub(&message), true), true),
                    Ok(()) => match self.handle_tools_call(params) {
                        // 明文授权仍仅由原有专用接口处理，不在结构化结果中复制凭据。
                        Ok(value) if grant => value,
                        Ok(value) => contract::response(self.scrub_tool(value), false),
                        Err(message) => contract::response(tool_text(self.scrub(&message), true), false),
                    }
                })
            }
            "ping" | "logging/setLevel" | "notifications/initialized" => Ok(json!({})),
            "resources/list" => Ok(json!({
                "resources": [
                    {
                        "uri": "tianshell://overview",
                        "name": "TianShell 工作台全景上下文",
                        "description": "一次性获取当前 MCP 安全策略、活跃交互终端、公开主机列表（含分组/标签/备注，零凭据）、项目绑定与活跃隧道。",
                        "mimeType": "application/json"
                    }
                ]
            })),
            "resources/read" => self.handle_resources_read(req.params.as_ref()),
            "resources/templates/list" => Ok(json!({"resourceTemplates": []})),
            "prompts/list" => Ok(json!({"prompts": []})),
            _ => Err((-32601, format!("未识别的方法: {}", req.method))),
        };
        match result {
            Ok(result) => Some(json!({"jsonrpc": "2.0", "id": id, "result": result})),
            Err((code, message)) => Some(json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": {"code": code, "message": message}
            })),
        }
    }

    /// 处理 JSON-RPC 无 `id` 通知；收到 `notifications/cancelled` 时联动取消对应正在运行的交互终端任务。
    pub fn handle_notification(&self, req: &JsonRpcRequest) {
        if req.method != "notifications/cancelled" {
            return;
        }
        let Some(req_id) = req.params.as_ref().and_then(|p| p.get("requestId")) else {
            return;
        };
        let key = req_id.to_string();
        let job_id = lock(&self.active_jobs).remove(&key);
        if let (Some(job_id), Some(hub)) = (job_id, &self.terminals) {
            let _ = hub.cancel_job(&job_id);
        }
    }

    pub(crate) fn track_active_job(&self, job_id: &str) {
        let key = CURRENT_MCP_REQUEST_KEY.with(|slot| slot.borrow().clone());
        if let Some(req_key) = key {
            lock(&self.active_jobs).insert(req_key, job_id.to_string());
        }
    }

    fn handle_resources_read(&self, params: Option<&Value>) -> Result<Value, (i32, String)> {
        let uri = params
            .and_then(|p| p.get("uri"))
            .and_then(|v| v.as_str())
            .map(str::trim)
            .unwrap_or("");
        if uri != "tianshell://overview" {
            return Err((-32602, format!("未知的资源 URI: {uri}，当前支持 tianshell://overview")));
        }
        let mut overview = self.build_workbench_overview_json();
        let token = self.token.trim();
        let extra: Vec<&str> = if token.len() >= 8 { vec![token] } else { Vec::new() };
        redact_json_value(&mut overview, &extra);
        let text = serde_json::to_string_pretty(&overview).unwrap_or_else(|_| "{}".into());
        Ok(json!({
            "contents": [
                {
                    "uri": "tianshell://overview",
                    "mimeType": "application/json",
                    "text": text
                }
            ]
        }))
    }

    fn handle_initialize(&self, params: Option<&Value>) -> Value {
        let requested = params.and_then(|value| value.get("protocolVersion")).and_then(|v| v.as_str()).unwrap_or("");
        let protocol = if SUPPORTED_PROTOCOLS.contains(&requested) {
            requested
        } else {
            MCP_PROTOCOL
        };
        json!({
            "protocolVersion": protocol,
            "capabilities": {
                "tools": {"listChanged": false},
                "resources": {"subscribe": false, "listChanged": false}
            },
            "serverInfo": {"name": "tianshell", "version": VERSION},
            "instructions": "TianShell 是 SSH/SFTP 交互工作台与记忆中枢。按场景直达首选工具：\n1. 摸底现场：首次操作优先调用 workbench_overview（或读取资源 tianshell://overview），1 次拿到权限策略、已开终端、主机列表、项目绑定与活跃隧道。\n2. 定位与新增主机：host 参数支持别名、id、唯一 IP、host:port 或 user@host；若用户提供了新服务器连接信息且不在列表，直接调用 add_host 加密入库（私钥优先传 private_key_path）。\n3. 执行与看屏：优先复用已打开终端（用户实时可见）；短命令用 run_command，长命令用 start_command + poll_command(cursor) + cancel_command；不想干扰用户交互终端时传 isolate=true。\n4. 文件与只读探索：搜日志用 remote_grep，找文件用 remote_find，修改配置优先用 sftp_patch（保留其它行与密钥，勿盲覆写），任意大文件/整目录直传用 sftp_transfer。\n5. 批量与绑定：多机巡检用 batch_run；已有项目绑定直接传 binding 自动补齐 host 与 cwd。\n6. 安全边界：严格遵守 mcpPolicy（full/readonly/paused）及主机标签 ai:deny / ai:readonly；需要 sudo 时直接调用 sudo_run(host,command)，传不含 sudo 的命令，无需先 sudo -v。只有用户明确要求获取密码时才使用 read_host_credentials，切勿把密码写入命令、日志或普通回复。"
        })
    }

    fn handle_tools_list(&self) -> Value {
        self.catalog().clone()
    }

    /// 目录不含工作台数据，避免每次参数验证重复生成全部工具描述。
    fn catalog(&self) -> &'static Value {
        static CATALOG: std::sync::OnceLock<Value> = std::sync::OnceLock::new();
        CATALOG.get_or_init(|| json!({
            "tools": [
                tool_def("workbench_overview", "【推荐首调】一次性返回工作台全景状态：当前 mcpPolicy、已打开终端（含 cwd/忙碌态）、公开主机列表（含分组/标签/备注，零凭据）、项目绑定与活跃隧道，1 跳掌握现场。One-shot overview of policy, open tabs, saved hosts, bindings, and active tunnels.", json!({"type": "object", "properties": {}}), json!([])),
                tool_def("list_hosts", "列出本机保存的 SSH 主机（含分组与跳板机关联，不含密码私钥）。List saved SSH hosts without secrets.", json!({"type": "object", "properties": {}}), json!([])),
                tool_def("read_host_credentials", "仅限桌面端已明确授权的单台主机。返回明文登录和 sudo 账号密码，绝不返回私钥。仅用户要求读取时调用，提权请用 sudo_run。", json!({
                    "type":"object", "properties":{"host":{"type":"string","description":"已授权的主机 ID 或唯一别名"}},
                    "required":["host"],"additionalProperties":false
                }), json!(["host"])),
                tool_def("sudo_run", "用主机保存的凭据自动提权执行单条非交互命令。独立通道，不改变当前终端，禁止在参数中输入密码。", json!({
                    "type":"object","properties":{
                        "host":{"type":"string","description":"目标主机 ID 或别名"},
                        "command":{"type":"string","description":"不带 sudo 前缀的非交互 shell 命令，如 id -u"}
                    },"required":["host","command"],"additionalProperties":false
                }), json!(["host","command"])),
                tool_def("add_host", "向本机主机列表新增一台 SSH 服务器（仅新增，不覆盖或修改已有主机；凭据经 AES-256-GCM 加密落盘且绝不回显；私钥建议优先传 private_key_path 由后端直读避免明文进上下文；受 mcpPolicy 与 ai:deny 护栏约束）。Add a new SSH host to the saved list without modifying existing entries.", json!({
                    "type": "object",
                    "properties": {
                        "alias": {"type": "string", "description": "主机别名（唯一，1-64 字符）"},
                        "host": {"type": "string", "description": "服务器 IP 或域名"},
                        "port": {"type": "integer", "description": "SSH 端口，默认 22"},
                        "username": {"type": "string", "description": "SSH 登录用户名"},
                        "auth_type": {"type": "string", "enum": ["password", "privateKey"], "description": "可选认证方式，不传时按是否提供私钥自动推断"},
                        "password": {"type": "string", "description": "密码认证时的登录密码（加密保存，不回显）"},
                        "private_key_path": {"type": "string", "description": "私钥认证推荐：本机私钥文件路径（如 ~/.ssh/id_ed25519），由后端直读加密，明文不进上下文"},
                        "private_key": {"type": "string", "description": "私钥认证备选：OpenSSH 或 PEM 格式私钥内容"},
                        "passphrase": {"type": "string", "description": "可选私钥口令（加密保存，不回显）"},
                        "group": {"type": "string", "description": "可选分组 ID 或分组名称（未命中时自动新建分组）"},
                        "jump_host": {"type": "string", "description": "可选跳板机 ID 或别名（不能引用 ai:deny 主机）"},
                        "tags": {"type": "array", "items": {"type": "string"}, "description": "可选标签列表"},
                        "notes": {"type": "string", "description": "可选非机密备注（拒绝密码/私钥/令牌）"},
                        "test_connection": {"type": "boolean", "description": "可选，为 true 时先验证 SSH 连通与认证成功再写入主机列表，默认 false"}
                    },
                    "required": ["alias", "host", "username"]
                }), json!(["alias", "host", "username"])),
                tool_def("list_terminal_sessions", "列出工作台里已经打开的交互终端。run_command 会优先打进这里。List open interactive tabs, including cwd and last exit.", json!({"type": "object", "properties": {}}), json!([])),
                tool_def("run_command", "优先把命令打进已经打开的匹配终端并等待退出码，支持 binding（自动解析主机与远端工作目录）、cwd 与 non_interactive（禁用分页器）。没有标签，或 new_session 为 true 时，才另开一条 SSH。Prefer an open tab; dial only when none matches or new_session is true.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id、别名，或 local"},
                        "binding": {"type": "string", "description": "可选项目绑定名/id/本地路径，自动补齐 host 与默认 cwd"},
                        "command": {"type": "string", "description": "要执行的命令"},
                        "cwd": {"type": "string", "description": "可选工作目录，执行前自动切换"},
                        "non_interactive": {"type": "boolean", "description": "可选。设为 true 时注入 PAGER=cat GIT_PAGER=cat 等非交互环境变量防止分页卡死"},
                        "session_id": {"type": "string", "description": "指定已经打开的终端"},
                        "timeout_seconds": {"type": "integer", "description": "超时秒数，默认 30，最大 120"},
                        "new_session": {"type": "boolean", "description": "为 true 时不复用已打开的终端"},
                        "isolate": {"type": "boolean", "description": "为 true 时跳过界面交互终端改用独立连接，避免打断用户当前操作"},
                        "wait": {"type": "boolean", "description": "为 false 时立刻返回 jobId，用 poll_command 接着看"}
                    },
                    "required": ["command"]
                }), json!(["command"])),
                tool_def("open_terminal", "按主机别名或唯一 IP 打开交互终端；已有匹配标签时直接返回它。Open or reuse an interactive tab.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id、别名、唯一 IP/user@host，或 local"},
                        "kind": {"type": "string", "enum": ["ssh", "local"], "description": "终端类型：ssh 或 local"},
                        "new_session": {"type": "boolean", "description": "为 true 时不复用已有标签，强制新开一个终端，默认 false"},
                        "cols": {"type": "integer", "description": "终端列宽，默认 120"},
                        "rows": {"type": "integer", "description": "终端行数，默认 32"}
                    }
                }), json!([])),
                tool_def("close_terminal", "关闭一个交互终端。Close an interactive tab.", json!({
                    "type": "object",
                    "properties": {
                        "session_id": {"type": "string", "description": "要关闭的交互终端 sessionId"}
                    },
                    "required": ["session_id"]
                }), json!(["session_id"])),
                tool_def("read_terminal", "读取已打开终端的近期屏幕、cwd 和上次退出码。Read the live screen of an open tab.", json!({
                    "type": "object",
                    "properties": {
                        "session_id": {"type": "string", "description": "可选：指定交互终端 sessionId"},
                        "host": {"type": "string", "description": "可选：按主机别名/IP 或 local 定位已开终端"},
                        "max_chars": {"type": "integer", "description": "最多返回的屏幕字符数，默认 12000"}
                    }
                }), json!([])),
                tool_def("write_terminal", "向已打开的终端发送文本或结构化按键序列（如 keys: [\"Ctrl+C\", \"Up\", \"Enter\"]）。submit 为 true 时补上回车。Type text or structured keys into an open tab.", json!({
                    "type": "object",
                    "properties": {
                        "session_id": {"type": "string", "description": "可选：指定交互终端 sessionId"},
                        "host": {"type": "string", "description": "可选：按主机别名/IP 或 local 定位已开终端"},
                        "data": {"type": "string", "description": "要输入的文本内容"},
                        "keys": {"type": "array", "items": {"type": "string"}, "description": "可选结构化按键序列，如 Ctrl+C、Ctrl+D、Enter、Tab、Escape、Up/Down/Left/Right"},
                        "submit": {"type": "boolean", "description": "为 true 时在 data 末尾自动补回车提交，默认 false"}
                    }
                }), json!([])),
                tool_def("interrupt_terminal", "向已打开的终端发送 Ctrl+C。Interrupt the foreground command in a tab.", json!({
                    "type": "object",
                    "properties": {
                        "session_id": {"type": "string", "description": "可选：指定交互终端 sessionId"},
                        "host": {"type": "string", "description": "可选：按主机别名/IP 或 local 定位已开终端"}
                    }
                }), json!([])),
                tool_def("start_command", "把命令打进已打开的终端并立刻返回 jobId，支持 cwd 与 non_interactive，不阻塞。Start a command on an open tab without waiting.", json!({
                    "type": "object",
                    "properties": {
                        "session_id": {"type": "string", "description": "可选：指定交互终端 sessionId"},
                        "host": {"type": "string", "description": "可选：按主机别名/IP 或 local 定位已开终端"},
                        "command": {"type": "string", "description": "要在终端中异步执行的命令"},
                        "cwd": {"type": "string", "description": "可选工作目录，执行前自动切换"},
                        "non_interactive": {"type": "boolean", "description": "可选，设为 true 禁用分页器"}
                    },
                    "required": ["command"]
                }), json!(["command"])),
                tool_def("poll_command", "查看 start_command 或 run_command 的 jobId；传入上次返回的 cursor 可只拉增量输出 delta 并自动探测交互阻塞提示 waitingForInput。Poll a command started on an open tab with optional incremental cursor.", json!({
                    "type": "object",
                    "properties": {
                        "job_id": {"type": "string", "description": "start_command 或 run_command 返回的任务 jobId"},
                        "cursor": {"type": "integer", "description": "可选，传入上次返回的 nextCursor 仅获取新增输出 delta"}
                    },
                    "required": ["job_id"]
                }), json!(["job_id"])),
                tool_def("cancel_command", "取消一条还在跑的命令（Ctrl+C）。Cancel a running tab command.", json!({
                    "type": "object",
                    "properties": {
                        "job_id": {"type": "string", "description": "可选：要取消的任务 jobId"},
                        "session_id": {"type": "string", "description": "可选：直接指定要中断的终端 sessionId"}
                    }
                }), json!([])),
                tool_def("search_history", "搜索数据目录里的命令历史，最近的在前。Search persistent command history.", json!({
                    "type": "object",
                    "properties": {
                        "query": {"type": "string", "description": "可选命令关键字（不区分大小写）"},
                        "host": {"type": "string", "description": "可选按主机别名/IP 或 local 筛选"},
                        "limit": {"type": "integer", "description": "最多返回条数，默认 50"}
                    }
                }), json!([])),
                tool_def("list_groups", "列出主机分组，不含凭据。List host groups.", json!({"type":"object","properties":{}}), json!([])),
                tool_def("list_snippets", "列出快捷命令。秘密样式的参数会被抹掉。List snippets without secret values.", json!({"type":"object","properties":{}}), json!([])),
                tool_def("save_snippet", "保存一条快捷命令。拒绝私钥、密码和令牌。Save a snippet.", json!({
                    "type": "object",
                    "properties": {
                        "name": {"type": "string", "description": "快捷命令名称"},
                        "command": {"type": "string", "description": "命令文本（不含敏感凭据）"},
                        "category": {"type": "string", "description": "可选分类名称"},
                        "description": {"type": "string", "description": "可选用途说明"}
                    },
                    "required": ["name", "command"]
                }), json!(["name","command"])),
                tool_def("run_snippet", "按名称或 id 执行已保存的快捷命令，优先打进已打开的终端。Run a saved snippet.", json!({
                    "type": "object",
                    "properties": {
                        "name": {"type": "string", "description": "快捷命令名称（与 id 二选一）"},
                        "id": {"type": "string", "description": "快捷命令 id（与 name 二选一）"},
                        "host": {"type": "string", "description": "目标主机 id/别名/唯一 IP 或 local"},
                        "session_id": {"type": "string", "description": "可选：指定交互终端 sessionId"},
                        "timeout_seconds": {"type": "integer", "description": "超时秒数，默认 30，最大 120"},
                        "new_session": {"type": "boolean", "description": "为 true 时不复用已打开终端"}
                    }
                }), json!([])),
                tool_def("list_tunnels", "列出端口转发规则（含活跃临时隧道）和是否在跑。不含凭据。List persistent and ephemeral tunnels.", json!({"type":"object","properties":{}}), json!([])),
                tool_def("start_tunnel", "按规则 id 或名称启动已保存的端口转发。这条连接独立于交互终端。Start a saved port forward.", json!({
                    "type": "object",
                    "properties": {
                        "id": {"type": "string", "description": "隧道规则 id（与 name 二选一）"},
                        "name": {"type": "string", "description": "隧道规则名称（与 id 二选一）"}
                    }
                }), json!([])),
                tool_def("stop_tunnel", "停止一条端口转发。Stop a port forward.", json!({
                    "type": "object",
                    "properties": {
                        "id": {"type": "string", "description": "隧道规则 id（与 name 二选一）"},
                        "name": {"type": "string", "description": "隧道规则名称（与 id 二选一）"}
                    }
                }), json!([])),
                tool_def("open_ephemeral_tunnel", "按需建立一条仅监听 127.0.0.1 的临时本地端口转发（不写入 tunnels.json，默认自动分配空闲本地端口，进程退出自动关闭）。Open an ephemeral loopback port forward.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id、别名或唯一 IP（也可通过 binding 自动解析）"},
                        "binding": {"type": "string", "description": "可选项目绑定名/id/本地路径"},
                        "remote_host": {"type": "string", "description": "远端目标地址，默认 127.0.0.1"},
                        "remote_port": {"type": "integer", "description": "远端服务端口（1..=65535）"},
                        "local_port": {"type": "integer", "description": "可选本地监听端口，默认 0 表示自动分配空闲端口"}
                    },
                    "required": ["remote_port"]
                }), json!(["remote_port"])),
                tool_def("close_ephemeral_tunnel", "关闭由 open_ephemeral_tunnel 创建的临时端口转发。Close an ephemeral port forward.", json!({
                    "type": "object",
                    "properties": {
                        "id": {"type": "string", "description": "临时隧道 id（以 eph- 开头）"}
                    },
                    "required": ["id"]
                }), json!(["id"])),
                tool_def("get_settings", "读取非机密的工作台设置。Read non-secret settings.", json!({"type":"object","properties":{}}), json!([])),
                tool_def("list_bindings", "列出本地项目路径和远端目录的绑定。List project path bindings.", json!({"type":"object","properties":{}}), json!([])),
                tool_def("save_binding", "记住本地路径对应哪台主机的哪个远端目录（兼容 local_path/localPath 与 remote_path/remotePath）。Save a project path binding.", json!({
                    "type": "object",
                    "properties": {
                        "name": {"type": "string", "description": "绑定名称（如项目名），默认 project"},
                        "local_path": {"type": "string", "description": "本地项目目录路径（也兼容驼峰 localPath）"},
                        "localPath": {"type": "string", "description": "local_path 的驼峰别名"},
                        "host": {"type": "string", "description": "目标主机 id、别名或唯一 IP"},
                        "remote_path": {"type": "string", "description": "远端项目目录路径（也兼容驼峰 remotePath）"},
                        "remotePath": {"type": "string", "description": "remote_path 的驼峰别名"},
                        "note": {"type": "string", "description": "可选非机密备注"},
                        "id": {"type": "string", "description": "可选：更新已有绑定时传入其 id"}
                    },
                    "required": ["host"]
                }), json!(["host"])),
                tool_def("delete_binding", "删除一条路径绑定。Delete a project path binding.", json!({
                    "type": "object",
                    "properties": {
                        "id": {"type": "string", "description": "要删除的项目绑定 id"}
                    },
                    "required": ["id"]
                }), json!(["id"])),
                tool_def("set_host_note", "写主机备注（端口、服务名、注意事项）。拒绝私钥、密码和令牌。Set a host note without secrets.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id、别名或唯一 IP"},
                        "notes": {"type": "string", "description": "备注文本（传 null 清空；拒绝敏感凭据）"}
                    },
                    "required": ["host"]
                }), json!(["host"])),
                tool_def("session_status", "查看 run_command 留下的命令记录。不含界面里的交互终端，那些用 list_terminal_sessions。Read exec records for this MCP process.", json!({
                    "type": "object",
                    "properties": {"session_id": {"type": "string", "description": "可选会话 ID"}}
                }), json!([])),
                tool_def("sftp_list", "通过 SFTP 列远端目录，支持 glob 过滤、类型过滤、排序和分页，返回 total/hasMore/entries。List a remote directory with optional filtering, sorting, and pagination.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id 或别名"},
                        "path": {"type": "string", "description": "POSIX 远端路径，默认 /"},
                        "glob": {"type": "string", "description": "可选文件名通配符（支持 * 和 ?），如 *.log"},
                        "kind": {"type": "string", "enum": ["file", "dir", "symlink"], "description": "可选按条目类型过滤"},
                        "sort_by": {"type": "string", "enum": ["name", "size", "mtime"], "description": "排序字段，默认 name"},
                        "order": {"type": "string", "enum": ["asc", "desc"], "description": "排序方向，默认 asc"},
                        "offset": {"type": "integer", "description": "分页偏移量，默认 0"},
                        "limit": {"type": "integer", "description": "每页最大返回条数（1..=1000）"}
                    },
                    "required": ["host"]
                }), json!(["host"])),
                tool_def("sftp_stat", "查看远端文件/目录/软链的元数据（类型、大小、权限、修改时间与软链目标）。Stat a remote path over SFTP.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id 或别名"},
                        "path": {"type": "string", "description": "远端 POSIX 路径"}
                    },
                    "required": ["host", "path"]
                }), json!(["host", "path"])),
                tool_def("sftp_mkdir", "通过 SFTP 新建远端目录。Create a remote directory over SFTP.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id 或别名"},
                        "path": {"type": "string", "description": "要创建的 POSIX 目录"}
                    },
                    "required": ["host", "path"]
                }), json!(["host", "path"])),
                tool_def("sftp_rename", "通过 SFTP 重命名或移动远端文件/目录。Rename or move a remote path over SFTP.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id 或别名"},
                        "old_path": {"type": "string", "description": "原远端路径"},
                        "new_path": {"type": "string", "description": "新远端路径"}
                    },
                    "required": ["host", "old_path", "new_path"]
                }), json!(["host", "old_path", "new_path"])),
                tool_def("sftp_chmod", "通过 SFTP 修改远端路径的 POSIX 权限位（仅接受八进制字符串如 0644/0755）。Change remote POSIX permissions over SFTP.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id 或别名"},
                        "path": {"type": "string", "description": "远端路径"},
                        "mode": {"type": "string", "description": "八进制权限字符串，如 0644、0755"}
                    },
                    "required": ["host", "path", "mode"]
                }), json!(["host", "path", "mode"])),
                tool_def("sftp_delete", "通过 SFTP 删除远端文件、符号链接或目录（禁止删 /；非空目录需显式传 recursive=true）。Delete a remote path over SFTP.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id 或别名"},
                        "path": {"type": "string", "description": "远端路径"},
                        "recursive": {"type": "boolean", "description": "删除非空目录时必须显式设为 true，默认 false"}
                    },
                    "required": ["host", "path"]
                }), json!(["host", "path"])),
                tool_def("sftp_read", "通过 SFTP 只读读取配置/日志等 UTF-8 文本文件。支持按行范围 (start_line/end_line)、尾部行数 (tail_lines)、行号显示 (numbered) 以及 tail/offset 分片读取。Read remote UTF-8 text file with line-range or byte-range support.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id 或别名"},
                        "path": {"type": "string", "description": "远端文件路径"},
                        "offset": {"type": "integer", "description": "可选起始字节偏移量 (从 0 开始)"},
                        "tail": {"type": "boolean", "description": "可选。设为 true 时直接从文件末尾向前截取最新内容"},
                        "max_bytes": {"type": "integer", "description": "单次读取字节数，默认 131072 (128KB)，最大 262144 (256KB)"},
                        "start_line": {"type": "integer", "description": "可选 1-based 起始行号"},
                        "end_line": {"type": "integer", "description": "可选 1-based 结束行号（含）"},
                        "tail_lines": {"type": "integer", "description": "可选读取末尾 N 行（大文件自动从文件尾部截取窗口）"},
                        "numbered": {"type": "boolean", "description": "可选。设为 true 时在每行前附带行号"}
                    },
                    "required": ["host", "path"]
                }), json!(["host", "path"])),
                tool_def("sftp_patch", "通过 SFTP 对远端 UTF-8 文本文件执行精确局部替换（保留其它行及密钥不被改写），支持 SHA-256 乐观锁校验。Patch a remote UTF-8 file in place.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id 或别名"},
                        "path": {"type": "string", "description": "远端文件路径"},
                        "old_text": {"type": "string", "description": "待替换的原始文本片段（非空）"},
                        "new_text": {"type": "string", "description": "替换后的新文本片段"},
                        "replace_all": {"type": "boolean", "description": "可选。设为 true 时替换全部匹配，否则要求唯一匹配"},
                        "expected_sha256": {"type": "string", "description": "可选。传入上次 sftp_read 返回的 sha256，防止并发覆盖"},
                        "allow_redacted_literal": {"type": "boolean", "description": "可选。仅在确需写入字面量 [redacted] 时显式设为 true"}
                    },
                    "required": ["host", "path", "old_text", "new_text"]
                }), json!(["host", "path", "old_text", "new_text"])),
                tool_def("sftp_write", "另开一条 SSH，把 UTF-8 文本写入远端文件（覆盖，上限 512KB；默认拦截含 [redacted] 占位符的误写，修改配置文件请优先使用 sftp_patch）。Write a UTF-8 file over a separate SSH login.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id 或别名"},
                        "path": {"type": "string", "description": "远端文件路径"},
                        "content": {"type": "string", "description": "完整文件内容（上限 512KB）"},
                        "allow_redacted_literal": {"type": "boolean", "description": "可选。仅在确需写入字面量 [redacted] 时显式设为 true"}
                    },
                    "required": ["host", "path", "content"]
                }), json!(["host", "path", "content"])),
                tool_def("sftp_download", "下载远端文件返回 base64（不设强制体积上限，自动拦截私钥；大文件建议优先用 sftp_transfer 直写本地磁盘以节省上下文）。Download a remote file as base64.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id、别名或唯一 IP"},
                        "path": {"type": "string", "description": "远端 POSIX 文件路径"},
                        "max_bytes": {"type": "integer", "description": "可选读取字节上限，不传则不限制"}
                    },
                    "required": ["host", "path"]
                }), json!(["host","path"])),
                tool_def("sftp_upload", "上传 base64 文件到远端（不设强制体积上限，自动拦截私钥；大文件建议优先用 sftp_transfer 从本地磁盘流式直传）。Upload a base64-encoded file.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id、别名或唯一 IP"},
                        "path": {"type": "string", "description": "远端目标 POSIX 文件路径"},
                        "content_base64": {"type": "string", "description": "Base64 编码的文件内容（也兼容 contentBase64）"}
                    },
                    "required": ["host", "path", "content_base64"]
                }), json!(["host","path","content_base64"])),
                tool_def("sftp_transfer", "在本地文件系统与远端 SFTP 之间流式直传任意大小文件或整个目录（O(1) 内存占用，默认不限大小与文件数，绕开 base64 与上下文上限，自动跳过软链并拦截私钥）。Stream files or directories of any size directly between local disk and remote SFTP.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id 或别名"},
                        "direction": {"type": "string", "enum": ["upload", "download"], "description": "upload（本地到远端）或 download（远端到本地）"},
                        "local_path": {"type": "string", "description": "本机文件或目录路径"},
                        "remote_path": {"type": "string", "description": "远端 POSIX 文件或目录路径（禁止直接传 /）"},
                        "overwrite": {"type": "boolean", "description": "目标已存在时是否覆盖，默认 true；false 时跳过"},
                        "max_bytes": {"type": "integer", "description": "可选安全上限（字节）；不传则不限制总大小"},
                        "max_files": {"type": "integer", "description": "可选安全上限（文件数）；不传则不限制文件数"}
                    },
                    "required": ["host", "direction", "local_path", "remote_path"]
                }), json!(["host", "direction", "local_path", "remote_path"])),
                tool_def("remote_grep", "在远端主机指定路径下只读检索文本内容（自动优先 rg 否则回退 grep -rnI，返回结构化 file/line/text，自动脱敏且不干扰交互终端）。Search text on a remote host.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id 或别名"},
                        "path": {"type": "string", "description": "远端文件或目录路径"},
                        "pattern": {"type": "string", "description": "搜索模式（正则或字面量）"},
                        "fixed_strings": {"type": "boolean", "description": "为 true 时按纯字面量匹配，默认 false"},
                        "ignore_case": {"type": "boolean", "description": "为 true 时忽略大小写，默认 false"},
                        "glob": {"type": "string", "description": "可选文件名通配过滤，如 *.conf"},
                        "max_results": {"type": "integer", "description": "最多返回命中行数，默认 100，最大 500"}
                    },
                    "required": ["host", "path", "pattern"]
                }), json!(["host", "path", "pattern"])),
                tool_def("remote_find", "在远端主机指定目录下只读查找文件/目录（支持名称通配、类型与深度限制，不干扰交互终端）。Find files or directories on a remote host.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id 或别名"},
                        "path": {"type": "string", "description": "远端起始目录"},
                        "name": {"type": "string", "description": "可选文件名通配符（find -name），如 *.yml"},
                        "kind": {"type": "string", "enum": ["file", "dir", "symlink"], "description": "可选类型过滤"},
                        "max_depth": {"type": "integer", "description": "最大递归深度（1..=16），默认 4"},
                        "max_results": {"type": "integer", "description": "最多返回路径数（1..=500），默认 100"}
                    },
                    "required": ["host", "path"]
                }), json!(["host", "path"])),
                tool_def("batch_run", "在多台主机上并发执行同一条巡检或运维命令（按 hosts/group/tag 筛选，逐台执行 ai:deny/ai:readonly 安全护栏，返回聚合摘要与各台结果）。Run a command concurrently across multiple hosts.", json!({
                    "type": "object",
                    "properties": {
                        "command": {"type": "string", "description": "要执行的命令"},
                        "hosts": {"type": "array", "items": {"type": "string"}, "description": "可选目标主机 id 或别名列表"},
                        "group": {"type": "string", "description": "可选按主机分组名称或 id 筛选"},
                        "tag": {"type": "string", "description": "可选按主机标签筛选"},
                        "cwd": {"type": "string", "description": "可选工作目录"},
                        "non_interactive": {"type": "boolean", "description": "默认 true，注入 PAGER=cat 等防分页阻塞"},
                        "timeout_seconds": {"type": "integer", "description": "单台超时秒数，默认 20，最大 120"},
                        "max_concurrency": {"type": "integer", "description": "最大并发数，默认 5，最大 16"}
                    },
                    "required": ["command"]
                }), json!(["command"])),
                tool_def("probe_host", "探测并缓存目标主机基础环境画像（发行版、内核、架构、Shell、包管理器、可用 CLI 工具、CPU/内存/根分区），缓存 10 分钟。Probe and cache remote host environment profile.", json!({
                    "type": "object",
                    "properties": {
                        "host": {"type": "string", "description": "主机 id 或别名"},
                        "refresh": {"type": "boolean", "description": "设为 true 时跳过缓存重新探测"}
                    },
                    "required": ["host"]
                }), json!(["host"])),
                tool_def("system_metrics", "采集目标主机 CPU、内存、Swap、磁盘挂载、网卡和 Top 进程状态。Sample server system metrics.", json!({
                    "type": "object",
                    "properties": {"host": {"type": "string", "description": "主机 id 或别名"}},
                    "required": ["host"]
                }), json!(["host"]))
            ]
        }))
    }

    fn handle_tools_call(&self, params: Value) -> Result<Value, String> {
        let name = params.get("name").and_then(|v| v.as_str()).ok_or("缺少工具名称")?;
        let raw_args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
        // 先解析项目 binding 上下文（补齐 host / cwd / 相对路径），再进入策略与高危护栏校验，杜绝绕过主机标签隔离。
        let args = self.apply_binding_context(name, raw_args)?;

        // 统一执行全局策略（paused/readonly）、主机标签隔离（ai:deny / ai:readonly）与高危命令护栏。
        self.enforce_mcp_policy(name, &args)?;

        // 桌面端协同感知：向工作台前端广播外部 AI 智能体的 MCP 调用动作
        // 性能降噪：过滤 poll_command、session_status 等高频自动化轮询工具，节约 90%+ 的 WebSocket 流量并避免前端重绘风暴
        if !matches!(name, "poll_command" | "session_status") {
            if let Some(hub) = &self.terminals {
                let host = args.get("host").and_then(|v| v.as_str()).unwrap_or("");
                let session_id = args.get("session_id").and_then(|v| v.as_str()).unwrap_or("");
                let command = args.get("command").and_then(|v| v.as_str()).unwrap_or("");
                let path = args
                    .get("path")
                    .or_else(|| args.get("remote_path"))
                    .or_else(|| args.get("remotePath"))
                    .or_else(|| args.get("old_path"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("");
                let raw_detail = if !command.is_empty() { command } else { path };
                let safe_detail = self.scrub(raw_detail);
                let ts = std::time::SystemTime::now()
                    .duration_since(std::time::UNIX_EPOCH)
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or(0);
                hub.broadcast(json!({
                    "type": "mcp:activity",
                    "tool": name,
                    "host": host,
                    "sessionId": session_id,
                    "detail": safe_detail,
                    "timestamp": ts,
                }));
            }
        }

        match name {
            "workbench_overview" => self.tool_workbench_overview(),
            "list_hosts" => self.tool_list_hosts(),
            "read_host_credentials" => self.read_credentials(&args),
            "sudo_run" => self.sudo_run(&args),
            "add_host" => self.tool_add_host(args),
            "list_groups" => self.tool_list_groups(),
            "list_terminal_sessions" => self.tool_terminal_sessions(),
            "open_terminal" => self.tool_open_terminal(args),
            "close_terminal" => self.tool_close_terminal(args),
            "read_terminal" => self.tool_read_terminal(args),
            "write_terminal" => self.tool_write_terminal(args),
            "interrupt_terminal" => self.tool_interrupt_terminal(args),
            "run_command" => self.tool_run_command(args),
            "start_command" => self.tool_start_command(args),
            "poll_command" => self.tool_poll_command(args),
            "cancel_command" => self.tool_cancel_command(args),
            "session_status" => self.tool_session_status(args.get("session_id").and_then(|v| v.as_str())),
            "search_history" => self.tool_search_history(args),
            "list_snippets" => self.tool_list_snippets(),
            "save_snippet" => self.tool_save_snippet(args),
            "run_snippet" => self.tool_run_snippet(args),
            "list_tunnels" => self.tool_list_tunnels(),
            "start_tunnel" => self.tool_start_tunnel(args),
            "stop_tunnel" => self.tool_stop_tunnel(args),
            "open_ephemeral_tunnel" => self.tool_open_ephemeral_tunnel(args),
            "close_ephemeral_tunnel" => self.tool_close_ephemeral_tunnel(args),
            "get_settings" => self.tool_get_settings(),
            "list_bindings" => self.tool_list_bindings(),
            "save_binding" => self.tool_save_binding(args),
            "delete_binding" => self.tool_delete_binding(args),
            "set_host_note" => self.tool_set_host_note(args),
            "sftp_list" => self.tool_sftp_list(args),
            "sftp_stat" => self.tool_sftp_stat(args),
            "sftp_mkdir" => self.tool_sftp_mkdir(args),
            "sftp_rename" => self.tool_sftp_rename(args),
            "sftp_chmod" => self.tool_sftp_chmod(args),
            "sftp_delete" => self.tool_sftp_delete(args),
            "sftp_read" => self.tool_sftp_read(args),
            "sftp_patch" => self.tool_sftp_patch(args),
            "sftp_write" => self.tool_sftp_write(args),
            "sftp_download" => self.tool_sftp_download(args),
            "sftp_upload" => self.tool_sftp_upload(args),
            "sftp_transfer" => self.tool_sftp_transfer(args),
            "remote_grep" => self.tool_remote_grep(args),
            "remote_find" => self.tool_remote_find(args),
            "batch_run" => self.tool_batch_run(args),
            "probe_host" => self.tool_probe_host(args),
            "system_metrics" => self.tool_system_metrics(args),
            _ => Err(format!("未知的工具: {name}")),
        }
    }

    pub(crate) fn tool_list_hosts(&self) -> Result<Value, String> {
        let hosts = lock(&self.hosts);
        let items: Vec<Value> = hosts
            .list_public()
            .into_iter()
            .map(|host| {
                let mut value = serde_json::to_value(&host).unwrap_or(json!({}));
                if let Some(notes) = value.get("notes").and_then(|item| item.as_str()) {
                    value["notes"] = json!(self.scrub(notes));
                }
                value
            })
            .collect();
        Ok(tool_text(serde_json::to_string_pretty(&items).unwrap_or_else(|_| "[]".into()), false))
    }

    pub(crate) fn scrub(&self, text: &str) -> String {
        let token = self.token.trim();
        let extra: Vec<&str> = if token.len() >= 8 { vec![token] } else { Vec::new() };
        redact_secrets(text, &extra)
    }

    fn scrub_tool(&self, mut value: Value) -> Value {
        let token = self.token.trim();
        let extra: Vec<&str> = if token.len() >= 8 { vec![token] } else { Vec::new() };
        if let Some(text) = value.pointer("/content/0/text").and_then(|item| item.as_str()) {
            // 若返回载荷本身是 JSON，则递归脱敏其字符串叶子节点并紧凑序列化，杜绝吞掉 JSON 引号。
            let clean = match serde_json::from_str::<Value>(text) {
                Ok(mut parsed) => {
                    redact_json_value(&mut parsed, &extra);
                    let serialized = if text.contains('\n') {
                        serde_json::to_string_pretty(&parsed)
                    } else {
                        serde_json::to_string(&parsed)
                    };
                    serialized.unwrap_or_else(|_| self.scrub(text))
                }
                Err(_) => self.scrub(text),
            };
            if let Some(slot) = value.pointer_mut("/content/0/text") {
                *slot = json!(clean);
            }
        }
        value
    }

    pub(crate) fn resolve_host_chain(&self, host_query: &str) -> Result<Vec<SshTarget>, String> {
        let hosts = lock(&self.hosts);
        resolve_targets(&hosts, host_query)
    }

    fn connect_resolved(&self, chain: &[SshTarget]) -> Result<ssh2::Session, String> {
        let (session, learned) = connect_chain(chain).map_err(|err| err.to_string())?;
        let mut hosts = lock(&self.hosts);
        for (id, fingerprint) in learned {
            if !fingerprint.is_empty() {
                let _ = hosts.remember_fingerprint(&id, &fingerprint);
            }
        }
        Ok(session)
    }

    fn find_open_ssh_tab(&self, host_id: &str) -> Option<String> {
        let hub = self.terminals.as_ref()?;
        hub.list_views()
            .into_iter()
            .find(|v| v.kind == "ssh" && v.host_id.as_deref() == Some(host_id))
            .map(|v| v.session_id)
    }

    /// 统一获取主机 SSH 会话：短耗时操作优先复用工作台标签侧通道，其次借用空闲连接池，最后新建连接。
    /// 一旦交给会话就不再重放操作，传输异常只淘汰借出的连接。
    pub(crate) fn with_host_ssh<T, F>(
        &self,
        host_query: &str,
        prefer_tab_side: bool,
        op: F,
    ) -> Result<(T, &'static str), String>
    where
        T: Send + 'static,
        F: Fn(&ssh2::Session) -> Result<T, SshOpError> + Send + Sync + 'static,
    {
        let chain = self.resolve_host_chain(host_query)?;
        let leaf_id = chain.last().ok_or("跳板机链为空")?.id.clone();
        let pool_key = pool_key_for_chain(&chain);
        let op = Arc::new(op);

        if prefer_tab_side {
            if let (Some(hub), Some(tab_id)) = (&self.terminals, self.find_open_ssh_tab(&leaf_id)) {
                let op_clone = op.clone();
                match hub.with_ssh(&tab_id, move |sess| Ok(op_clone(sess))) {
                    Ok(Ok(val)) => return Ok((val, "tab_side")),
                    Ok(Err(SshOpError::App(msg))) | Ok(Err(SshOpError::Discard(msg))) => return Err(msg),
                    Ok(Err(SshOpError::Transport(msg))) => return Err(format!("连接中断，结果未确认，请先核对远端状态。{msg}")),
                    Err(hub_err) => return Err(hub_err),
                }
            }
        }

        if let Some(sess) = self.ssh_pool.checkout(&pool_key) {
            match op(&sess) {
                Ok(val) => {
                    self.ssh_pool.checkin(pool_key, sess);
                    return Ok((val, "pooled"));
                }
                Err(SshOpError::App(msg)) => {
                    self.ssh_pool.checkin(pool_key, sess);
                    return Err(msg);
                }
                Err(SshOpError::Discard(msg)) => return Err(msg),
                Err(SshOpError::Transport(msg)) => return Err(format!("连接中断，结果未确认，请先核对远端状态。{msg}")),
            }
        }

        let sess = self.connect_resolved(&chain)?;
        match op(&sess) {
            Ok(val) => {
                self.ssh_pool.checkin(pool_key, sess);
                Ok((val, "new"))
            }
            Err(SshOpError::App(msg)) => {
                self.ssh_pool.checkin(pool_key, sess);
                Err(msg)
            }
            Err(SshOpError::Transport(msg)) | Err(SshOpError::Discard(msg)) => Err(msg),
        }
    }

    fn tool_terminal_sessions(&self) -> Result<Value, String> {
        let Some(hub) = &self.terminals else {
            return Ok(tool_text(
                serde_json::to_string_pretty(&json!({
                    "attached": false,
                    "sessions": [],
                    "note": "这个 MCP 进程没有附着到工作台，看不到界面里的交互终端。请连接工作台的 Streamable HTTP，或用 tianshell-mcp --attach。"
                }))
                .unwrap_or_default(),
                false,
            ));
        };
        Ok(tool_text(
            serde_json::to_string_pretty(&json!({
                "attached": true,
                "sessions": hub.list_views(),
                "note": "这些是界面里的交互终端。run_command 会优先把命令打进匹配的标签。文件工具另开连接，避免堵住这个终端。"
            }))
            .unwrap_or_default(),
            false,
        ))
    }

    fn tool_session_status(&self, sid: Option<&str>) -> Result<Value, String> {
        let map = lock(&self.sessions);
        if let Some(id) = sid {
            let item = map.get(id).ok_or_else(|| format!("没有编号为 {id} 的会话"))?;
            Ok(tool_text(serde_json::to_string_pretty(item).unwrap_or_default(), false))
        } else {
            let list: Vec<&SessionRecord> = map.values().collect();
            Ok(tool_text(serde_json::to_string_pretty(&list).unwrap_or_default(), false))
        }
    }

    fn tool_sftp_list(&self, args: Value) -> Result<Value, String> {
        let host = args.get("host").and_then(|v| v.as_str()).ok_or("缺少 host 参数")?;
        let path = args.get("path").and_then(|v| v.as_str()).unwrap_or("/").to_string();
        let query = ListQuery {
            glob: args.get("glob").and_then(|v| v.as_str()).map(str::to_string),
            kind: args.get("kind").and_then(|v| v.as_str()).map(str::to_string),
            sort_by: args.get("sort_by").and_then(|v| v.as_str()).unwrap_or("name").to_ascii_lowercase(),
            desc: args
                .get("order")
                .and_then(|v| v.as_str())
                .map(|o| o.eq_ignore_ascii_case("desc"))
                .unwrap_or(false),
            offset: args.get("offset").and_then(|v| v.as_u64()).unwrap_or(0) as usize,
            limit: args.get("limit").and_then(|v| v.as_u64()).map(|l| l as usize),
        };
        let target = path.clone();
        let (entries, _) = self.with_host_ssh(host, true, move |session| {
            list_dir(session, &target).map_err(|err| SshOpError::from_sftp("SFTP 列目录错误", err))
        })?;
        let page = filter_list_entries(&path, entries, &query);
        Ok(tool_text(serde_json::to_string_pretty(&page).unwrap_or_default(), false))
    }

    fn tool_sftp_mkdir(&self, args: Value) -> Result<Value, String> {
        let host = args.get("host").and_then(|v| v.as_str()).ok_or("缺少 host 参数")?;
        let path = args.get("path").and_then(|v| v.as_str()).ok_or("缺少 path 参数")?.to_string();
        if path.is_empty() || path == "/" {
            return Err("不会创建空路径或根目录".into());
        }
        let target = path.clone();
        self.with_host_ssh(host, true, move |session| {
            mkdir(session, &target).map_err(|err| SshOpError::from_sftp("SFTP 建目录错误", err))
        })?;
        Ok(tool_text(format!("已创建目录 {path}"), false))
    }

    fn tool_sftp_read(&self, args: Value) -> Result<Value, String> {
        let host = args.get("host").and_then(|v| v.as_str()).ok_or("缺少 host 参数")?;
        let path = args.get("path").and_then(|v| v.as_str()).ok_or("缺少 path 参数")?.to_string();
        let max_bytes = args.get("max_bytes").and_then(|v| v.as_u64()).unwrap_or(131_072).clamp(256, 262_144) as usize;
        let offset = args.get("offset").and_then(|v| v.as_u64());
        let start_line = args.get("start_line").and_then(|v| v.as_u64()).map(|n| n as usize);
        let end_line = args.get("end_line").and_then(|v| v.as_u64()).map(|n| n as usize);
        let tail_lines = args.get("tail_lines").and_then(|v| v.as_u64()).map(|n| n as usize);
        let numbered = args.get("numbered").and_then(|v| v.as_bool()).unwrap_or(false);
        // 仅请求 tail_lines 且未指定 offset 时，直接启用字节尾窗，大日志无需从头拉取。
        let tail = args.get("tail").and_then(|v| v.as_bool()).unwrap_or(false)
            || (tail_lines.is_some() && offset.is_none());
        let (text, _) = self.with_host_ssh(host, true, move |session| {
            read_text_range(session, &path, offset, tail, max_bytes)
                .map_err(|err| SshOpError::from_sftp("SFTP 读文件错误", err))
        })?;
        let full_file_read = !text.truncated && text.offset_used.unwrap_or(0) == 0 && !text.has_more.unwrap_or(false);
        let sha256 = full_file_read.then(|| sha256_hex(text.content.as_bytes()));
        let want_lines = start_line.is_some() || end_line.is_some() || tail_lines.is_some() || numbered;
        let exact_line_numbers = text.offset_used.unwrap_or(0) == 0;
        let (rendered, line_meta) = if want_lines {
            let sliced = slice_text_lines(&text.content, start_line, end_line, tail_lines, numbered, exact_line_numbers);
            (sliced.content.clone(), Some(sliced))
        } else {
            (text.content.clone(), None)
        };
        let clean_content = self.scrub(&rendered);
        let was_redacted = clean_content != rendered;
        let mut payload = serde_json::to_value(&text).unwrap_or_else(|_| json!({}));
        if let Some(map) = payload.as_object_mut() {
            map.insert("content".into(), json!(clean_content));
            if let Some(meta) = line_meta {
                map.insert("startLine".into(), json!(meta.start_line));
                map.insert("endLine".into(), json!(meta.end_line));
                map.insert("totalLines".into(), json!(meta.total_lines));
                map.insert("exactLineNumbers".into(), json!(meta.exact_line_numbers));
            }
            if let Some(hash) = sha256 {
                map.insert("sha256".into(), json!(hash));
            }
            map.insert("redacted".into(), json!(was_redacted));
            if was_redacted {
                map.insert(
                    "warning".into(),
                    json!("文件内容包含已脱敏的敏感字段，请使用 sftp_patch 做局部修改，切勿用 sftp_write 整文件回写。"),
                );
            }
        }
        Ok(tool_text(serde_json::to_string(&payload).unwrap_or_default(), false))
    }

    fn tool_sftp_patch(&self, args: Value) -> Result<Value, String> {
        let host = args.get("host").and_then(|v| v.as_str()).ok_or("缺少 host 参数")?;
        let path = args.get("path").and_then(|v| v.as_str()).ok_or("缺少 path 参数")?.to_string();
        let old_text = args.get("old_text").and_then(|v| v.as_str()).ok_or("缺少 old_text 参数")?.to_string();
        let new_text = args.get("new_text").and_then(|v| v.as_str()).ok_or("缺少 new_text 参数")?.to_string();
        let replace_all = args.get("replace_all").and_then(|v| v.as_bool()).unwrap_or(false);
        let expected_sha256 = args.get("expected_sha256").and_then(|v| v.as_str()).map(str::to_string);
        let allow_redacted = args.get("allow_redacted_literal").and_then(|v| v.as_bool()).unwrap_or(false);
        if !allow_redacted && new_text.contains("[redacted]") {
            return Err("拒绝补丁：new_text 包含脱敏占位符 [redacted]。如确需写入该字面量，请显式设置 allow_redacted_literal: true。".into());
        }
        let (result, _) = self.with_host_ssh(host, true, move |session| {
            patch_text(session, &path, &old_text, &new_text, replace_all, expected_sha256.as_deref())
                .map_err(|err| SshOpError::from_sftp("SFTP 局部补丁错误", err))
        })?;
        Ok(tool_text(serde_json::to_string(&result).unwrap_or_default(), false))
    }

    fn tool_sftp_write(&self, args: Value) -> Result<Value, String> {
        let host = args.get("host").and_then(|v| v.as_str()).ok_or("缺少 host 参数")?;
        let path = args.get("path").and_then(|v| v.as_str()).ok_or("缺少 path 参数")?.to_string();
        let content = args.get("content").and_then(|v| v.as_str()).ok_or("缺少 content 参数")?.to_string();
        let allow_redacted = args.get("allow_redacted_literal").and_then(|v| v.as_bool()).unwrap_or(false);
        if !allow_redacted && content.contains("[redacted]") {
            return Err("拒绝写入：内容包含脱敏占位符 [redacted]，极易覆盖远端真实凭据。请改用 sftp_patch 做局部修改，或确认无误后显式传 allow_redacted_literal: true。".into());
        }
        if content.len() > 524_288 {
            return Err("内容超过 512KB 上限，请改用 sftp_transfer 流式直传大文件。".into());
        }
        let target_path = path.clone();
        let body = content.clone();
        self.with_host_ssh(host, true, move |session| {
            write_text(session, &target_path, &body).map_err(|err| SshOpError::from_sftp("SFTP 写文件错误", err))
        })?;
        let receipt = json!({
            "ok": true,
            "path": path,
            "bytes": content.len(),
            "sha256": sha256_hex(content.as_bytes()),
        });
        Ok(tool_text(serde_json::to_string(&receipt).unwrap_or_default(), false))
    }

    /// 当工具入参携带 `binding` 时，自动按绑定补齐 `host`、默认 `cwd` 与相对路径，避免 AI 重复拼装上下文。
    pub(crate) fn apply_binding_context(&self, tool_name: &str, mut args: Value) -> Result<Value, String> {
        let query = args
            .get("binding")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let Some(query) = query else {
            return Ok(args);
        };
        let store = self.bindings.as_ref().ok_or("当前进程未加载项目绑定库")?;
        let binding = find_binding_match(&store.list(), &query)?;
        let Some(obj) = args.as_object_mut() else {
            return Ok(args);
        };
        let has_host = obj
            .get("host")
            .and_then(|v| v.as_str())
            .map(|s| !s.trim().is_empty())
            .unwrap_or(false);
        if has_host {
            let hosts = lock(&self.hosts);
            let host = crate::ssh::find_host_record(&hosts, obj["host"].as_str().unwrap_or_default())?;
            if host.id != binding.host_id {
                return Err("指定主机与项目绑定不一致，请检查目标主机。".into());
            }
        } else {
            obj.insert("host".into(), json!(binding.host_id));
        }
        apply_binding_paths(tool_name, obj, &binding)?;
        Ok(args)
    }

    fn mcp_policy_snapshot(&self) -> (String, bool) {
        if let Some(settings) = &self.settings {
            let guard = lock(settings);
            let cfg = guard.get();
            return (cfg.mcp_policy.clone(), cfg.mcp_block_dangerous);
        }
        ("full".into(), true)
    }

    fn resolve_target_host_tags(&self, args: &Value) -> Vec<String> {
        let mut needle = args
            .get("host")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        if needle.is_none() {
            if let (Some(sid), Some(hub)) = (args.get("session_id").and_then(|v| v.as_str()), &self.terminals) {
                needle = hub
                    .list_views()
                    .into_iter()
                    .find(|v| v.session_id == sid)
                    .and_then(|v| v.host_id);
            }
        }
        let Some(query) = needle else {
            return Vec::new();
        };
        let hosts = lock(&self.hosts);
        crate::ssh::find_host_record(&hosts, &query)
            .map(|h| h.tags.clone())
            .unwrap_or_default()
    }

    pub(crate) fn enforce_mcp_policy(&self, name: &str, args: &Value) -> Result<(), String> {
        let (policy, block_dangerous) = self.mcp_policy_snapshot();
        if policy == "paused"
            && !matches!(
                name,
                "workbench_overview" | "list_hosts" | "list_groups" | "list_terminal_sessions" | "get_settings"
            )
        {
            return Err("MCP 已被用户暂停（mcpPolicy=paused），请在 TianShell 设置中恢复后再操作。".into());
        }
        let is_transfer_download = name == "sftp_transfer"
            && args
                .get("direction")
                .and_then(|v| v.as_str())
                .map(|d| d.trim().eq_ignore_ascii_case("download"))
                .unwrap_or(false);
        let read_only = is_read_only_tool(name) || is_transfer_download;
        if policy == "readonly" && !read_only {
            return Err(format!("当前处于 MCP 只读模式（mcpPolicy=readonly），已拦截写/执行工具 `{name}`。"));
        }
        if name != "add_host" {
            let tags = self.resolve_target_host_tags(args);
            if tags.iter().any(|t| t.eq_ignore_ascii_case("ai:deny")) {
                return Err("目标主机已配置标签 `ai:deny`，禁止 AI 工具访问。".into());
            }
            if !read_only && tags.iter().any(|t| t.eq_ignore_ascii_case("ai:readonly")) {
                return Err(format!("目标主机已配置标签 `ai:readonly`，仅允许只读查询，已拦截 `{name}`。"));
            }
        }
        if block_dangerous && matches!(name, "sudo_run" | "run_command" | "start_command" | "write_terminal" | "batch_run") {
            let input = args
                .get("command")
                .or_else(|| args.get("data"))
                .and_then(|v| v.as_str())
                .unwrap_or("");
            if let Some(reason) = detect_dangerous_command(input) {
                return Err(format!("已触发高危命令安全护栏（{reason}），已拦截执行。"));
            }
        }
        Ok(())
    }

    fn tool_system_metrics(&self, args: Value) -> Result<Value, String> {
        let host = args.get("host").and_then(|v| v.as_str()).ok_or("缺少 host 参数")?;
        let (metrics, _) = self.with_host_ssh(host, true, |session| {
            sample_remote_metrics(session).map_err(|err| SshOpError::from_ssh("监控采样错误", err))
        })?;
        Ok(tool_text(serde_json::to_string_pretty(&metrics).unwrap_or_default(), false))
    }
}

fn find_binding_match(
    bindings: &[crate::bindings::ProjectBinding],
    query: &str,
) -> Result<crate::bindings::ProjectBinding, String> {
    let norm_query = normalize_binding_path(query);
    if let Some(exact) = bindings.iter().find(|b| b.id == query) {
        return Ok(exact.clone());
    }
    let mut matches = bindings.iter().filter(|b| b.name.eq_ignore_ascii_case(query)
        || normalize_binding_path(&b.local_path) == norm_query);
    if let Some(found) = matches.next() {
        if matches.next().is_some() {
            return Err("找到多个项目绑定，请改用唯一绑定 ID。".into());
        }
        return Ok(found.clone());
    }
    let names: Vec<&str> = bindings.iter().map(|b| b.name.as_str()).collect();
    Err(format!(
        "未找到项目绑定「{query}」。可用绑定: {}",
        if names.is_empty() { "（空）".into() } else { names.join(", ") }
    ))
}

fn normalize_binding_path(raw: &str) -> String {
    let unified = raw.trim().replace('\\', "/");
    let trimmed = unified.trim_end_matches('/');
    if cfg!(windows) { trimmed.to_ascii_lowercase() } else { trimmed.to_string() }
}

fn join_binding_remote(base: &str, rel: &str) -> Result<String, String> {
    if rel.starts_with('/') {
        return Ok(rel.to_string());
    }
    if rel.split('/').any(|seg| seg == "..") {
        return Err("基于 binding 拼接的相对远端路径禁止包含 `..`".into());
    }
    let clean_rel = rel.trim_start_matches("./").trim_start_matches('/');
    let clean_base = base.trim_end_matches('/');
    if clean_rel.is_empty() {
        Ok(if clean_base.is_empty() { "/".into() } else { clean_base.into() })
    } else {
        Ok(format!("{clean_base}/{clean_rel}"))
    }
}

fn join_binding_local(base: &str, rel: &str) -> Result<String, String> {
    let path = std::path::Path::new(rel);
    if path.is_absolute() {
        return Ok(rel.to_string());
    }
    if path.components().any(|c| matches!(c, std::path::Component::ParentDir)) {
        return Err("基于 binding 拼接的相对本地路径禁止包含 `..`".into());
    }
    Ok(std::path::Path::new(base).join(rel).to_string_lossy().to_string())
}

fn resolve_obj_remote_field(
    obj: &mut serde_json::Map<String, Value>,
    key: &str,
    base: &str,
    fill_if_empty: bool,
) -> Result<(), String> {
    let raw = obj.get(key).and_then(|v| v.as_str()).map(str::trim).unwrap_or("");
    if raw.is_empty() {
        if fill_if_empty {
            obj.insert(key.into(), json!(base));
        }
        return Ok(());
    }
    let resolved = join_binding_remote(base, raw)?;
    obj.insert(key.into(), json!(resolved));
    Ok(())
}

fn apply_binding_paths(
    tool_name: &str,
    obj: &mut serde_json::Map<String, Value>,
    binding: &crate::bindings::ProjectBinding,
) -> Result<(), String> {
    match tool_name {
        "run_command" | "start_command" => {
            resolve_obj_remote_field(obj, "cwd", &binding.remote_path, true)?;
        }
        "sftp_list" | "remote_grep" | "remote_find" => {
            resolve_obj_remote_field(obj, "path", &binding.remote_path, true)?;
        }
        "sftp_read" | "sftp_patch" | "sftp_write" | "sftp_stat" | "sftp_mkdir" | "sftp_chmod"
        | "sftp_delete" | "sftp_download" | "sftp_upload" => {
            resolve_obj_remote_field(obj, "path", &binding.remote_path, false)?;
        }
        "sftp_rename" => {
            resolve_obj_remote_field(obj, "old_path", &binding.remote_path, false)?;
            resolve_obj_remote_field(obj, "new_path", &binding.remote_path, false)?;
        }
        "sftp_transfer" => {
            let local_raw = obj
                .get("local_path")
                .or_else(|| obj.get("localPath"))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .unwrap_or("");
            let resolved_local = if local_raw.is_empty() {
                binding.local_path.clone()
            } else {
                join_binding_local(&binding.local_path, local_raw)?
            };
            obj.insert("local_path".into(), json!(resolved_local));
            if let Some(alt) = obj.get("remotePath").and_then(|v| v.as_str()).map(str::to_string) {
                if !obj.contains_key("remote_path") {
                    obj.insert("remote_path".into(), json!(alt));
                }
            }
            resolve_obj_remote_field(obj, "remote_path", &binding.remote_path, true)?;
        }
        _ => {}
    }
    Ok(())
}

/// 判定工具是否属于只读查询类（供 MCP Annotations 与只读/主机标签护栏共同复用）。
fn is_read_only_tool(name: &str) -> bool {
    matches!(
        name,
        "workbench_overview"
            | "list_hosts"
            | "list_groups"
            | "list_terminal_sessions"
            | "read_terminal"
            | "poll_command"
            | "session_status"
            | "search_history"
            | "list_snippets"
            | "list_tunnels"
            | "get_settings"
            | "list_bindings"
            | "sftp_list"
            | "sftp_stat"
            | "sftp_read"
            | "sftp_download"
            | "remote_grep"
            | "remote_find"
            | "probe_host"
            | "system_metrics"
    )
}

/// 识别明显毁灭性命令（根分区递归删除、磁盘格式化、裸块设备覆写、Fork 炸弹），不误杀常规目录清理。
fn detect_dangerous_command(command: &str) -> Option<&'static str> {
    let compact: String = command.chars().filter(|c| !c.is_whitespace()).collect();
    if compact.contains(":(){:|:&};:") {
        return Some("Fork 炸弹");
    }
    let lower = command.to_ascii_lowercase();
    let tokens: Vec<&str> = lower
        .split(|c: char| c.is_whitespace() || matches!(c, ';' | '|' | '&'))
        .filter(|s| !s.is_empty())
        .collect();
    if tokens.iter().any(|t| *t == "mkfs" || t.starts_with("mkfs.")) {
        return Some("磁盘格式化命令 mkfs");
    }
    if tokens.contains(&"dd") && tokens.iter().any(|t| t.starts_with("of=/dev/")) {
        return Some("覆写裸块设备 dd of=/dev/*");
    }
    if tokens.contains(&"rm") {
        let has_recursive = tokens.iter().any(|t| {
            t.starts_with('-') && (t.contains('r') || *t == "--recursive")
        });
        let targets_root = tokens.iter().any(|t| {
            matches!(*t, "/" | "/*" | "\"/\"" | "'/'" | "--no-preserve-root")
        });
        if has_recursive && targets_root {
            return Some("根目录递归删除 rm -r /");
        }
    }
    None
}

/// 按 MCP 2025 规范为工具返回只读/破坏性/幂等注解，便于 AI 客户端对只读查询自动安全放行。
fn tool_annotations(name: &str) -> Value {
    let read_only = is_read_only_tool(name);
    let destructive = !read_only
        && !matches!(
            name,
            "add_host"
                | "open_terminal"
                | "save_snippet"
                | "save_binding"
                | "set_host_note"
                | "sftp_mkdir"
                | "sftp_chmod"
                | "sftp_patch"
                | "start_tunnel"
                | "open_ephemeral_tunnel"
                | "close_ephemeral_tunnel"
        );
    let idempotent = read_only
        || matches!(
            name,
            "sftp_mkdir" | "sftp_chmod" | "set_host_note"
        );
    json!({
        "readOnlyHint": read_only,
        "destructiveHint": destructive,
        "idempotentHint": idempotent,
        "openWorldHint": true
    })
}

fn tool_def(name: &str, description: &str, schema: Value, _required: Value) -> Value {
    json!({
        "name": name,
        "description": description,
        "inputSchema": contract::schema(name, schema),
        "annotations": tool_annotations(name)
    })
}

pub(crate) fn tool_text(text: String, is_error: bool) -> Value {
    json!({
        "content": [{"type": "text", "text": text}],
        "isError": is_error
    })
}

pub fn run_stdio_loop(handler: McpHandler) -> Result<(), Box<dyn std::error::Error>> {
    let stdin = std::io::stdin();
    let mut stdout = std::io::stdout();
    for line in stdin.lock().lines() {
        let line = match line {
            Ok(item) => item,
            Err(_) => break,
        };
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let req = match serde_json::from_str::<JsonRpcRequest>(trimmed) {
            Ok(req) => req,
            Err(err) => {
                let response = json!({
                    "jsonrpc": "2.0",
                    "id": null,
                    "error": {"code": -32700, "message": format!("无法解析 JSON-RPC: {err}")}
                });
                writeln!(stdout, "{}", response)?;
                stdout.flush()?;
                continue;
            }
        };
        if let Some(resp) = handler.handle_request(req) {
            writeln!(stdout, "{}", resp)?;
            stdout.flush()?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::HostStore;
    use crate::vault::load_or_create_master_key;

    #[test]
    fn tool_contract_rejects_invalid_input_before_dispatch() {
        let handler = test_handler();
        for args in [json!({"timeout_sec":5}), json!({"wait":"false"}), json!({"timeout_seconds":0})] {
            let request = json!({"id":1,"method":"tools/call","jsonrpc":"2.0",
                "params":{"name":"run_command","arguments":args}});
            let result = handler.handle_request(serde_json::from_value(request).unwrap()).unwrap();
            assert_eq!(result["result"]["structuredContent"]["error"]["code"], "INVALID_ARGUMENT");
        }
    }

    #[test]
    fn advertised_tools_match_documentation_and_effects() {
        let listed = test_handler().handle_tools_list();
        let tools = listed["tools"].as_array().unwrap();
        assert_eq!(tools.len(), tool_names().len());
        for name in tool_names() {
            let spec = tools.iter().find(|t| t["name"] == *name).unwrap();
            assert_eq!(spec["inputSchema"]["additionalProperties"], false, "{name}");
            assert!(include_str!("../../docs/mcp.md").contains(&format!("`{name}`")), "{name}");
            if matches!(*name, "save_binding" | "save_snippet") {
                assert_eq!(spec["annotations"]["idempotentHint"], false);
            }
        }
    }

    #[test]
    fn exec_records_evict_only_oldest() {
        let handler = test_handler();
        for i in 0..257 {
            let id = i.to_string();
            lock(&handler.sessions).insert(id.clone(), SessionRecord {
                id, alias: String::new(), host: String::new(), command: String::new(),
                status: "closed".into(), exit_code: Some(0), timed_out: None, error: None,
            });
        }
        let records = lock(&handler.sessions);
        assert_eq!(records.len(), 256);
        assert!(records.get("0").is_none());
        assert!(records.get("256").is_some());
    }

    fn test_handler() -> McpHandler {
        let dir = tempfile::tempdir().unwrap();
        let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
        let store = HostStore::load(dir.path().join("hosts.json"), key).unwrap();
        McpHandler::from_hosts(Arc::new(Mutex::new(store)))
    }

    #[test]
    fn sudo_permission_and_credentials_are_scoped() {
        let dir = tempfile::tempdir().unwrap();
        let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
        let store = HostStore::load(dir.path().join("hosts.json"), key).unwrap();
        let mut handler = McpHandler::with_terminals(Arc::new(Mutex::new(store)), Some(SessionHub::new(1000)));
        let settings = Arc::new(Mutex::new(SettingsStore::load(dir.path().join("settings.json")).unwrap()));
        handler.settings = Some(settings.clone());
        let mut draft = json!({"alias":"demo","host":"example.org","username":"ops","authType":"password","secret":"login-only"});
        let host = lock(&handler.hosts).save_draft(&draft).unwrap();
        draft["id"] = json!(host.id);
        let call = || handler.handle_tools_call(json!({"name":"read_host_credentials","arguments":{"host":"demo"}}));
        assert!(call().is_err());
        draft["allowCredentialRead"] = json!(true);
        lock(&handler.hosts).save_draft(&draft).unwrap();
        let credentials = || serde_json::from_str::<Value>(call().unwrap()["content"][0]["text"].as_str().unwrap()).unwrap();
        assert_eq!(credentials()["sudoPassword"], "login-only");
        draft["sudoUsername"] = json!("admin");
        draft["sudoPassword"] = json!("separate-test");
        draft["autoSudo"] = json!(false);
        lock(&handler.hosts).save_draft(&draft).unwrap();
        assert_eq!(credentials()["sudoUsername"], "admin");
        assert_eq!(credentials()["sudoPassword"], "separate-test");
        assert!(!handler.tool_list_hosts().unwrap().to_string().contains("separate-test"));
        let run = |cmd: &str| handler.handle_tools_call(json!({"name":"sudo_run","arguments":{"host":"demo","command":cmd}}));
        assert!(run("id").unwrap_err().contains("自动提权"));
        assert!(run("rm -rf /").unwrap_err().contains("高危"));
        for tag in ["ai:deny", "ai:readonly"] {
            draft["tags"] = json!([tag]);
            lock(&handler.hosts).save_draft(&draft).unwrap();
            assert!(call().is_err());
        }
        draft["tags"] = json!([]);
        draft["authType"] = json!("privateKey");
        draft["secret"] = json!("-----BEGIN PRIVATE KEY-----");
        draft["clearSudoPassword"] = json!(true);
        lock(&handler.hosts).save_draft(&draft).unwrap();
        assert!(credentials()["password"].is_null() && credentials()["sudoPassword"].is_null());
        assert!(!call().unwrap().to_string().contains("PRIVATE KEY"));
        for mode in ["readonly", "paused"] {
            lock(&settings).apply_patch(&json!({"mcpPolicy":mode})).unwrap();
            assert!(call().is_err());
            assert!(run("id").is_err());
        }
    }

    #[test]
    fn scrub_tool_preserves_valid_json_structure() {
        let handler = test_handler();
        let raw = serde_json::to_string_pretty(&json!({
            "stdout": "Authorization: Bearer secret-xyz\nAPI_KEY=abc123",
            "exitCode": 0
        }))
        .unwrap();
        let scrubbed = handler.scrub_tool(tool_text(raw, false));
        let text = scrubbed.pointer("/content/0/text").and_then(|v| v.as_str()).unwrap();
        let parsed: Value = serde_json::from_str(text).expect("scrubbed MCP payload must remain valid JSON");
        assert_eq!(parsed["exitCode"], 0);
        assert_eq!(parsed["stdout"], "Authorization: Bearer [redacted]\nAPI_KEY=[redacted]");
    }

    #[test]
    fn sftp_write_blocks_redacted_literal_by_default() {
        let handler = test_handler();
        let err = handler
            .tool_sftp_write(json!({
                "host": "demo",
                "path": "/etc/app.env",
                "content": "API_KEY=[redacted]\nPORT=8080\n"
            }))
            .unwrap_err();
        assert!(err.contains("sftp_patch") || err.contains("redacted"), "unexpected error: {err}");
    }

    #[test]
    fn tools_list_includes_sftp_patch() {
        assert!(tool_names().contains(&"sftp_patch"));
        let handler = test_handler();
        let listed = handler.handle_tools_list();
        let tools = listed["tools"].as_array().unwrap();
        assert!(tools.iter().any(|item| item["name"] == "sftp_patch"));
    }

    #[test]
    fn unknown_method_returns_standard_32601_error_code() {
        let handler = test_handler();
        let resp = handler
            .handle_request(JsonRpcRequest {
                jsonrpc: "2.0".into(),
                id: Some(json!(99)),
                method: "unknown/method".into(),
                params: None,
            })
            .unwrap();
        assert_eq!(resp["error"]["code"], -32601, "unexpected response: {resp}");
    }

    #[test]
    fn all_tools_expose_mcp_annotations() {
        let handler = test_handler();
        let listed = handler.handle_tools_list();
        let tools = listed["tools"].as_array().unwrap();
        assert_eq!(tools.len(), tool_names().len());
        for tool in tools {
            let ann = tool.get("annotations").expect("every tool must expose MCP annotations");
            assert!(ann.get("readOnlyHint").and_then(|v| v.as_bool()).is_some());
            assert!(ann.get("destructiveHint").and_then(|v| v.as_bool()).is_some());
        }
        let read_tool = tools.iter().find(|t| t["name"] == "sftp_read").unwrap();
        assert_eq!(read_tool["annotations"]["readOnlyHint"], true);
        let run_tool = tools.iter().find(|t| t["name"] == "run_command").unwrap();
        assert_eq!(run_tool["annotations"]["readOnlyHint"], false);
        assert_eq!(run_tool["annotations"]["destructiveHint"], true);
    }

    #[test]
    fn mcp_policy_paused_and_readonly_block_mutating_tools() {
        let dir = tempfile::tempdir().unwrap();
        let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
        let store = HostStore::load(dir.path().join("hosts.json"), key).unwrap();
        let settings = Arc::new(Mutex::new(SettingsStore::load(dir.path().join("settings.json")).unwrap()));
        let mut handler = McpHandler::from_hosts(Arc::new(Mutex::new(store)));
        handler.settings = Some(settings.clone());

        settings.lock().unwrap().apply_patch(&json!({"mcpPolicy": "paused"})).unwrap();
        let paused_err = handler
            .handle_tools_call(json!({"name": "sftp_read", "arguments": {"host": "demo", "path": "/etc/hosts"}}))
            .unwrap_err();
        assert!(paused_err.contains("暂停"), "unexpected error: {paused_err}");
        assert!(handler.handle_tools_call(json!({"name": "list_hosts", "arguments": {}})).is_ok());

        settings.lock().unwrap().apply_patch(&json!({"mcpPolicy": "readonly"})).unwrap();
        let ro_err = handler
            .handle_tools_call(json!({"name": "run_command", "arguments": {"host": "demo", "command": "ls"}}))
            .unwrap_err();
        assert!(ro_err.contains("只读"), "unexpected error: {ro_err}");
        assert!(handler.handle_tools_call(json!({"name": "list_hosts", "arguments": {}})).is_ok());
    }

    #[test]
    fn host_tags_enforce_ai_deny_and_ai_readonly() {
        let dir = tempfile::tempdir().unwrap();
        let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
        let mut store = HostStore::load(dir.path().join("hosts.json"), key).unwrap();
        store
            .save_draft(&json!({
                "alias": "prod-db",
                "host": "10.0.0.10",
                "username": "ops",
                "authType": "password",
                "secret": "pw",
                "tags": ["prod", "ai:deny"]
            }))
            .unwrap();
        store
            .save_draft(&json!({
                "alias": "prod-web",
                "host": "10.0.0.11",
                "username": "ops",
                "authType": "password",
                "secret": "pw",
                "tags": ["prod", "ai:readonly"]
            }))
            .unwrap();
        let handler = McpHandler::from_hosts(Arc::new(Mutex::new(store)));

        let denied_id = lock(&handler.hosts).list()[0].id.clone();
        handler.history.record(crate::history::HistoryDraft {
            host_id: Some(denied_id), alias: Some("prod-db".into()), command: "echo hidden".into(),
            session_id: None, session_kind: "ssh".into(), cwd: None, exit_code: None,
            ok: None, source: "test".into(),
        });
        let history = handler.tool_search_history(json!({})).unwrap();
        assert!(!history["content"][0]["text"].as_str().unwrap().contains("echo hidden"));
        let deny_err = handler
            .handle_tools_call(json!({"name": "sftp_read", "arguments": {"host": "prod-db", "path": "/etc/hosts"}}))
            .unwrap_err();
        assert!(deny_err.contains("ai:deny") || deny_err.contains("禁止"), "unexpected: {deny_err}");

        let ro_err = handler
            .handle_tools_call(json!({"name": "run_command", "arguments": {"host": "prod-web", "command": "uptime"}}))
            .unwrap_err();
        assert!(ro_err.contains("ai:readonly") || ro_err.contains("只读"), "unexpected: {ro_err}");
    }

    #[test]
    fn dangerous_command_guard_blocks_destructive_and_allows_safe_commands() {
        assert!(detect_dangerous_command("rm -rf /").is_some());
        assert!(detect_dangerous_command("sudo rm -rf /*").is_some());
        assert!(detect_dangerous_command("mkfs.ext4 /dev/sda1").is_some());
        assert!(detect_dangerous_command("dd if=/dev/zero of=/dev/sda bs=1M").is_some());
        assert!(detect_dangerous_command(":(){ :|:& };:").is_some());

        assert!(detect_dangerous_command("rm -rf ./dist").is_none());
        assert!(detect_dangerous_command("rm -rf /tmp/build-cache").is_none());
        assert!(detect_dangerous_command("docker ps -a").is_none());
    }

    #[test]
    fn connection_pool_enforces_ttl_capacity_and_key_isolation() {
        let pool: ConnectionPool<u32> = ConnectionPool::new(std::time::Duration::from_millis(40), 2);
        pool.checkin("h1@ops:10.0.0.1:22".into(), 101);
        std::thread::sleep(std::time::Duration::from_millis(5));
        pool.checkin("h2@ops:10.0.0.2:22".into(), 202);
        // 超出容量 2 时淘汰最久未使用的 h1
        std::thread::sleep(std::time::Duration::from_millis(5));
        pool.checkin("h3@ops:10.0.0.3:22".into(), 303);
        assert_eq!(pool.len(), 2);
        assert_eq!(pool.checkout("h1@ops:10.0.0.1:22"), None);
        assert_eq!(pool.checkout("h2@ops:10.0.0.2:22"), Some(202));

        // 同一主机端口变更后键不同，不会复用旧连接
        assert_eq!(pool.checkout("h3@ops:10.0.0.3:2222"), None);
        // 超过 TTL 后自动失效
        std::thread::sleep(std::time::Duration::from_millis(55));
        assert_eq!(pool.checkout("h3@ops:10.0.0.3:22"), None);
    }

    #[test]
    fn sftp_transfer_respects_policy_direction_and_annotations() {
        assert!(tool_names().contains(&"sftp_transfer"));

        let dir = tempfile::tempdir().unwrap();
        let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
        let mut store = HostStore::load(dir.path().join("hosts.json"), key).unwrap();
        store
            .save_draft(&json!({
                "alias": "ro-box",
                "host": "10.0.0.20",
                "username": "ops",
                "authType": "password",
                "secret": "pw",
                "tags": ["ai:readonly"]
            }))
            .unwrap();
        let settings = Arc::new(Mutex::new(SettingsStore::load(dir.path().join("settings.json")).unwrap()));
        let mut handler = McpHandler::from_hosts(Arc::new(Mutex::new(store)));
        handler.settings = Some(settings.clone());

        // ai:readonly 下允许 download 策略通过，拦截 upload
        assert!(handler
            .enforce_mcp_policy(
                "sftp_transfer",
                &json!({"host": "ro-box", "direction": "download", "local_path": "a", "remote_path": "/b"})
            )
            .is_ok());
        let up_err = handler
            .enforce_mcp_policy(
                "sftp_transfer",
                &json!({"host": "ro-box", "direction": "upload", "local_path": "a", "remote_path": "/b"})
            )
            .unwrap_err();
        assert!(up_err.contains("ai:readonly"), "{up_err}");

        // 全局 readonly 同样拦截 upload、放行 download
        settings.lock().unwrap().apply_patch(&json!({"mcpPolicy": "readonly"})).unwrap();
        assert!(handler
            .enforce_mcp_policy(
                "sftp_transfer",
                &json!({"host": "any", "direction": "download", "local_path": "a", "remote_path": "/b"})
            )
            .is_ok());
        assert!(handler
            .enforce_mcp_policy(
                "sftp_transfer",
                &json!({"host": "any", "direction": "upload", "local_path": "a", "remote_path": "/b"})
            )
            .is_err());

        // paused 全面拦截
        settings.lock().unwrap().apply_patch(&json!({"mcpPolicy": "paused"})).unwrap();
        assert!(handler
            .enforce_mcp_policy(
                "sftp_transfer",
                &json!({"host": "any", "direction": "download", "local_path": "a", "remote_path": "/b"})
            )
            .is_err());
    }

    #[test]
    fn batch_d2_exploration_tools_have_accurate_readonly_and_policy_guards() {
        for name in ["sftp_stat", "sftp_rename", "sftp_chmod", "sftp_delete", "remote_grep", "remote_find"] {
            assert!(tool_names().contains(&name), "missing tool {name}");
        }
        let dir = tempfile::tempdir().unwrap();
        let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
        let store = HostStore::load(dir.path().join("hosts.json"), key).unwrap();
        let settings = Arc::new(Mutex::new(SettingsStore::load(dir.path().join("settings.json")).unwrap()));
        let mut handler = McpHandler::from_hosts(Arc::new(Mutex::new(store)));
        handler.settings = Some(settings.clone());

        settings.lock().unwrap().apply_patch(&json!({"mcpPolicy": "readonly"})).unwrap();
        for ro in ["sftp_stat", "remote_grep", "remote_find"] {
            assert!(handler.enforce_mcp_policy(ro, &json!({"host": "x", "path": "/tmp"})).is_ok(), "{ro} should be allowed in readonly");
        }
        for rw in ["sftp_rename", "sftp_chmod", "sftp_delete"] {
            assert!(handler.enforce_mcp_policy(rw, &json!({"host": "x", "path": "/tmp"})).is_err(), "{rw} must be blocked in readonly");
        }
    }

    #[test]
    fn batch_run_and_probe_host_enforce_policy_and_dangerous_command_guard() {
        assert!(tool_names().contains(&"batch_run"));
        assert!(tool_names().contains(&"probe_host"));

        let dir = tempfile::tempdir().unwrap();
        let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
        let mut store = HostStore::load(dir.path().join("hosts.json"), key).unwrap();
        store
            .save_draft(&json!({
                "alias": "deny-box", "host": "10.0.2.1", "username": "ops",
                "authType": "password", "secret": "pw", "tags": ["ai:deny"]
            }))
            .unwrap();
        store
            .save_draft(&json!({
                "alias": "ro-box", "host": "10.0.2.2", "username": "ops",
                "authType": "password", "secret": "pw", "tags": ["ai:readonly"]
            }))
            .unwrap();
        let settings = Arc::new(Mutex::new(SettingsStore::load(dir.path().join("settings.json")).unwrap()));
        let mut handler = McpHandler::from_hosts(Arc::new(Mutex::new(store)));
        handler.settings = Some(settings.clone());

        // batch_run 必须受高危命令护栏拦截
        assert!(handler
            .enforce_mcp_policy("batch_run", &json!({"hosts": ["ro-box"], "command": "rm -rf /"}))
            .is_err());
        // batch_run 执行到 ai:deny / ai:readonly 主机时逐台标记 blocked，绝不拨号
        let res = handler
            .tool_batch_run(json!({"hosts": ["deny-box", "ro-box"], "command": "uptime"}))
            .unwrap();
        let body: Value = serde_json::from_str(res["content"][0]["text"].as_str().unwrap()).unwrap();
        assert_eq!(body["blocked"], 2);
        assert_eq!(body["succeeded"], 0);

        // readonly 模式下 probe_host 放行、batch_run 拦截
        settings.lock().unwrap().apply_patch(&json!({"mcpPolicy": "readonly"})).unwrap();
        assert!(handler.enforce_mcp_policy("probe_host", &json!({"host": "ro-box"})).is_ok());
        assert!(handler.enforce_mcp_policy("batch_run", &json!({"hosts": ["ro-box"], "command": "uptime"})).is_err());
    }

    #[test]
    fn binding_context_resolves_host_cwd_and_relative_paths_before_policy_check() {
        assert!(tool_names().contains(&"open_ephemeral_tunnel"));
        assert!(tool_names().contains(&"close_ephemeral_tunnel"));

        let dir = tempfile::tempdir().unwrap();
        let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
        let mut store = HostStore::load(dir.path().join("hosts.json"), key).unwrap();
        let saved_host = store
            .save_draft(&json!({
                "alias": "prod-api", "host": "10.0.5.1", "username": "ops",
                "authType": "password", "secret": "pw", "tags": ["ai:readonly"]
            }))
            .unwrap();
        let bindings = Arc::new(BindingStore::open(dir.path().join("bindings.json")).unwrap());
        bindings
            .save(None, "api", "C:\\proj\\api", &saved_host.id, "prod-api", "/srv/api", None)
            .unwrap();

        let mut handler = McpHandler::from_hosts(Arc::new(Mutex::new(store)));
        handler.bindings = Some(bindings);

        // run_command 自动补齐 host 与 cwd
        let resolved_run = handler
            .apply_binding_context("run_command", json!({"binding": "api", "command": "ls"}))
            .unwrap();
        assert_eq!(resolved_run["host"], saved_host.id);
        assert_eq!(resolved_run["cwd"], "/srv/api");

        // 通过 localPath 也能命中 binding，并自动拼接相对远端路径
        let resolved_read = handler
            .apply_binding_context("sftp_read", json!({"binding": "c:/proj/api/", "path": "conf/app.yml"}))
            .unwrap();
        assert_eq!(resolved_read["host"], saved_host.id);
        assert_eq!(resolved_read["path"], "/srv/api/conf/app.yml");

        // 相对路径禁止 .. 逃逸
        assert!(handler
            .apply_binding_context("sftp_read", json!({"binding": "api", "path": "../etc/passwd"}))
            .is_err());

        // sftp_transfer 同时解析 local_path 与 remote_path
        let resolved_tx = handler
            .apply_binding_context(
                "sftp_transfer",
                json!({"binding": "api", "direction": "upload", "local_path": "dist", "remote_path": "public"}),
            )
            .unwrap();
        assert_eq!(resolved_tx["remote_path"], "/srv/api/public");
        assert!(resolved_tx["local_path"].as_str().unwrap().ends_with("dist"));

        // 端到端走 handle_tools_call：binding 解析出的主机带有 ai:readonly，写操作必须被策略拦截
        let err = handler
            .handle_tools_call(json!({"name": "run_command", "arguments": {"binding": "api", "command": "ls"}}))
            .unwrap_err();
        assert!(err.contains("ai:readonly"), "policy must apply after binding resolution: {err}");
    }

    #[test]
    fn cancelled_notification_clears_tracked_request_job_without_error() {
        let handler = test_handler();
        lock(&handler.active_jobs).insert("7".into(), "job-xyz".into());
        let reply = handler.handle_request(JsonRpcRequest {
            jsonrpc: "2.0".into(),
            id: None,
            method: "notifications/cancelled".into(),
            params: Some(json!({"requestId": 7, "reason": "user stopped"})),
        });
        assert!(reply.is_none());
        assert!(!lock(&handler.active_jobs).contains_key("7"));
    }

    #[test]
    fn add_host_supports_password_key_path_group_and_enforces_security_guards() {
        assert!(tool_names().contains(&"add_host"));
        let dir = tempfile::tempdir().unwrap();
        let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
        let mut store = HostStore::load(dir.path().join("hosts.json"), key).unwrap();
        store
            .save_draft(&json!({
                "alias": "prod-locked",
                "host": "10.0.9.9",
                "port": 22,
                "username": "root",
                "authType": "password",
                "secret": "prod-pass",
                "tags": ["ai:deny"]
            }))
            .unwrap();
        store
            .save_draft(&json!({
                "alias": "stage-ro",
                "host": "10.0.9.10",
                "port": 2222,
                "username": "ops",
                "authType": "password",
                "secret": "ro-pass",
                "tags": ["ai:readonly"]
            }))
            .unwrap();
        let settings = Arc::new(Mutex::new(
            crate::store::SettingsStore::load(dir.path().join("settings.json")).unwrap(),
        ));
        let mut handler = McpHandler::from_hosts(Arc::new(Mutex::new(store)));
        handler.settings = Some(settings.clone());

        // 1. 密码认证新增 + 自动创建分组 + 响应中零明文回显
        let res = handler
            .handle_tools_call(json!({
                "name": "add_host",
                "arguments": {
                    "alias": "dev-box",
                    "host": "192.168.50.8",
                    "port": 22,
                    "username": "deploy",
                    "password": "SuperSecretPassword!99",
                    "group": "测试集群",
                    "notes": "Nginx 节点"
                }
            }))
            .unwrap();
        let raw_text = res["content"][0]["text"].as_str().unwrap();
        assert!(!raw_text.contains("SuperSecretPassword!99"), "password must never echo");
        let parsed: Value = serde_json::from_str(raw_text).unwrap();
        assert_eq!(parsed["created"], true);
        assert_eq!(parsed["host"]["alias"], "dev-box");
        assert!(parsed["host"]["groupId"].as_str().is_some());

        // 2. 禁止覆盖同名别名与禁止传入 id
        let dup = handler.handle_tools_call(json!({
            "name": "add_host",
            "arguments": {"alias": "DEV-BOX", "host": "1.2.3.4", "username": "u", "password": "p"}
        }));
        assert!(dup.is_err());
        let with_id = handler.handle_tools_call(json!({
            "name": "add_host",
            "arguments": {"id": "any", "alias": "other", "host": "1.2.3.4", "username": "u", "password": "p"}
        }));
        assert!(with_id.is_err());

        // 3. 禁止换别名绕过同 host:port 的 ai:deny 保护，且禁止引用 ai:deny 跳板机
        let bypass_deny = handler.handle_tools_call(json!({
            "name": "add_host",
            "arguments": {"alias": "sneaky", "host": "10.0.9.9", "port": 22, "username": "root", "password": "p"}
        }));
        assert!(bypass_deny.unwrap_err().contains("ai:deny"));
        let deny_jump = handler.handle_tools_call(json!({
            "name": "add_host",
            "arguments": {"alias": "behind-deny", "host": "10.0.9.11", "username": "u", "password": "p", "jump_host": "prod-locked"}
        }));
        assert!(deny_jump.unwrap_err().contains("ai:deny"));

        // 4. 同 host:port 命中 ai:readonly 时自动继承 ai:readonly
        let inherit_res = handler
            .handle_tools_call(json!({
                "name": "add_host",
                "arguments": {"alias": "stage-ro-copy", "host": "10.0.9.10", "port": 2222, "username": "ops2", "password": "p"}
            }))
            .unwrap();
        let inherit_json: Value = serde_json::from_str(inherit_res["content"][0]["text"].as_str().unwrap()).unwrap();
        let tags = inherit_json["host"]["tags"].as_array().unwrap();
        assert!(tags.iter().any(|t| t == "ai:readonly"));

        // 5. 支持 private_key_path 后端直读本地私钥文件（明文不进上下文）
        let key_file = dir.path().join("id_test");
        std::fs::write(&key_file, "-----BEGIN OPENSSH PRIVATE KEY-----\nabc\n-----END OPENSSH PRIVATE KEY-----\n").unwrap();
        let key_res = handler
            .handle_tools_call(json!({
                "name": "add_host",
                "arguments": {
                    "alias": "key-box",
                    "host": "192.168.50.9",
                    "username": "ubuntu",
                    "private_key_path": key_file.to_string_lossy().to_string()
                }
            }))
            .unwrap();
        let key_text = key_res["content"][0]["text"].as_str().unwrap();
        assert!(!key_text.contains("PRIVATE KEY"));
        let key_json: Value = serde_json::from_str(key_text).unwrap();
        assert_eq!(key_json["host"]["authType"], "privateKey");

        // 6. readonly / paused 模式下必须拦截 add_host
        settings.lock().unwrap().apply_patch(&json!({"mcpPolicy": "readonly"})).unwrap();
        assert!(handler
            .handle_tools_call(json!({
                "name": "add_host",
                "arguments": {"alias": "blocked-ro", "host": "1.1.1.1", "username": "u", "password": "p"}
            }))
            .is_err());
        settings.lock().unwrap().apply_patch(&json!({"mcpPolicy": "paused"})).unwrap();
        assert!(handler
            .handle_tools_call(json!({
                "name": "add_host",
                "arguments": {"alias": "blocked-paused", "host": "1.1.1.1", "username": "u", "password": "p"}
            }))
            .is_err());
    }

    #[test]
    fn ai_comprehension_overview_resource_schemas_and_ip_policy_parity() {
        let dir = tempfile::tempdir().unwrap();
        let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
        let mut store = HostStore::load(dir.path().join("hosts.json"), key).unwrap();
        let grp = store.save_group("Prod", None).unwrap();
        store
            .save_draft(&json!({
                "alias": "prod-db",
                "host": "10.88.1.9",
                "port": 22,
                "username": "dba",
                "authType": "password",
                "secret": "TopSecretDbPass!77",
                "groupId": grp.id,
                "tags": ["ai:deny"],
                "notes": "主库只读检查"
            }))
            .unwrap();
        let settings = Arc::new(Mutex::new(
            crate::store::SettingsStore::load(dir.path().join("settings.json")).unwrap(),
        ));
        let mut handler = McpHandler::from_hosts(Arc::new(Mutex::new(store)));
        handler.settings = Some(settings.clone());

        // 1. initialize 返回新版场景决策树与 resources 能力
        let init = handler
            .handle_request(JsonRpcRequest {
                jsonrpc: "2.0".into(),
                id: Some(json!(1)),
                method: "initialize".into(),
                params: Some(json!({"protocolVersion": "2025-03-26"})),
            })
            .unwrap();
        let instr = init["result"]["instructions"].as_str().unwrap();
        assert!(instr.contains("workbench_overview"));
        assert!(instr.contains("add_host"));
        assert!(instr.contains("sftp_patch"));
        assert!(init["result"]["capabilities"]["resources"].is_object());

        // 2. resources/list 与 resources/read 暴露 tianshell://overview（零凭据）
        let rlist = handler
            .handle_request(JsonRpcRequest {
                jsonrpc: "2.0".into(),
                id: Some(json!(2)),
                method: "resources/list".into(),
                params: None,
            })
            .unwrap();
        assert_eq!(rlist["result"]["resources"][0]["uri"], "tianshell://overview");

        let rread = handler
            .handle_request(JsonRpcRequest {
                jsonrpc: "2.0".into(),
                id: Some(json!(3)),
                method: "resources/read".into(),
                params: Some(json!({"uri": "tianshell://overview"})),
            })
            .unwrap();
        let overview_text = rread["result"]["contents"][0]["text"].as_str().unwrap();
        assert!(!overview_text.contains("TopSecretDbPass!77"));
        let overview: Value = serde_json::from_str(overview_text).unwrap();
        assert_eq!(overview["mcpPolicy"], "full");
        assert_eq!(overview["hosts"][0]["group"], "Prod");

        // 未知资源 URI 返回 -32602
        let rbad = handler
            .handle_request(JsonRpcRequest {
                jsonrpc: "2.0".into(),
                id: Some(json!(4)),
                method: "resources/read".into(),
                params: Some(json!({"uri": "tianshell://nope"})),
            })
            .unwrap();
        assert_eq!(rbad["error"]["code"], -32602);

        // 3. 按 IP 传入目标主机必须同样命中 ai:deny 策略，绝不绕过
        let ip_err = handler
            .enforce_mcp_policy("run_command", &json!({"host": "10.88.1.9", "command": "uptime"}))
            .unwrap_err();
        assert!(ip_err.contains("ai:deny"));

        // 4. paused 模式下 workbench_overview 依然放行只读自检
        settings.lock().unwrap().apply_patch(&json!({"mcpPolicy": "paused"})).unwrap();
        let ov_res = handler
            .handle_tools_call(json!({"name": "workbench_overview", "arguments": {}}))
            .unwrap();
        let ov_val: Value = serde_json::from_str(ov_res["content"][0]["text"].as_str().unwrap()).unwrap();
        assert_eq!(ov_val["mcpPolicy"], "paused");

        // 5. 门禁：全部工具的所有参数属性必须具备非空 description
        let list = handler.handle_tools_list();
        let tools = list["tools"].as_array().unwrap();
        assert_eq!(tools.len(), tool_names().len());
        for tool in tools {
            let tname = tool["name"].as_str().unwrap();
            if let Some(props) = tool["inputSchema"]["properties"].as_object() {
                for (pname, pdef) in props {
                    let desc = pdef.get("description").and_then(|v| v.as_str()).unwrap_or("");
                    assert!(
                        !desc.trim().is_empty(),
                        "tool `{tname}` property `{pname}` is missing description"
                    );
                }
            }
        }
    }
}
