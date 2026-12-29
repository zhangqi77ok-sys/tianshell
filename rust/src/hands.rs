//! MCP hands: drive an open terminal, remember commands, and touch files
//! without borrowing the interactive SSH actor thread.

use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{Duration, Instant};
use base64::Engine;
use serde_json::{json, Value};
use uuid::Uuid;
use crate::history::HistoryDraft;
use crate::hub::slice_from_cursor;
use crate::mcp::{
    pool_key_for_chain, tool_text, McpHandler, SessionRecord, SshOpError, HOST_PROFILE_TTL,
    MAX_HOST_PROFILES,
};
use crate::redact::{contains_secret, redact_secrets};
use crate::screen::{parse_exec_cwd, strip_exec_cwd, wrap_exec};
use crate::sftp::{
    self, parse_octal_mode, read_bytes_limited, remove_path_guarded, stat_entry,
    transfer_download_file_parallel, transfer_upload_file_parallel, transfer_upload_path,
    TransferOptions,
};
use crate::ssh::{
    connect_chain, exec_command, find_host_record, parse_host_probe_output, resolve_targets,
    select_batch_hosts, truncate_output, SshTarget, HOST_PROBE_COMMAND,
};
use crate::util::lock;
use crate::terminal::{format_route_error, is_local_host, route_run_smart, SmartRoute};
use crate::tunnel::EphemeralTunnelRequest;
use crate::types::HostRecord;

const OUTPUT_LIMIT: usize = 200_000;
const MAX_BATCH_HOSTS: usize = 32;
const BATCH_PER_HOST_OUTPUT_LIMIT: usize = 16_384;
const MAX_LOCAL_PRIVATE_KEY_BYTES: u64 = 128 * 1024;

impl McpHandler {
    pub(crate) fn tool_run_command(&self, args: Value) -> Result<Value, String> {
        let raw_command = required_command(&args)?;
        let cwd = text_arg(&args, "cwd");
        let non_interactive = args.get("non_interactive").and_then(|v| v.as_bool()).unwrap_or(false);
        let new_session = args.get("new_session").and_then(|v| v.as_bool()).unwrap_or(false);
        let isolate = args.get("isolate").and_then(|v| v.as_bool()).unwrap_or(false);
        let wait = args.get("wait").and_then(|v| v.as_bool()).unwrap_or(true);
        let timeout = timeout_secs(&args);
        let session_id = text_arg(&args, "session_id");
        let host = text_arg(&args, "host");
        if (new_session || isolate) && (!wait || session_id.is_some()) {
            return Err("独立执行需要等待结果且不能指定已有终端，请使用 host 并移除 session_id 和 wait=false。".into());
        }
        if !wait {
            let opts = TabStartOpts {
                session_id: session_id.as_deref(),
                host: host.as_deref(),
                cwd: cwd.as_deref(),
                non_interactive,
            };
            return self.start_on_open_tab(&opts, raw_command, "mcp");
        }
        match self.route(session_id.as_deref(), host.as_deref(), new_session || isolate, false)? {
            Some(id) => {
                let is_ps = self.hub().map(|h| h.tab_is_powershell(&id)).unwrap_or(false);
                let cmd = compose_command(raw_command, cwd.as_deref(), non_interactive, is_ps)?;
                self.finish_on_tab(&id, &cmd, timeout, "mcp")
            }
            None if is_local_host(host.as_deref()) => {
                let id = self.open_local_tab(new_session || isolate)?;
                let is_ps = self.hub().map(|h| h.tab_is_powershell(&id)).unwrap_or(false);
                let cmd = compose_command(raw_command, cwd.as_deref(), non_interactive, is_ps)?;
                self.finish_on_tab(&id, &cmd, timeout, "mcp")
            }
            None => {
                let host = host.ok_or("缺少 host 或 session_id")?;
                let cmd = compose_command(raw_command, cwd.as_deref(), non_interactive, false)?;
                self.run_dialed(&host, &cmd, timeout)
            }
        }
    }

    pub(crate) fn tool_open_terminal(&self, args: Value) -> Result<Value, String> {
        let hub = self.hub()?;
        let new_session = args.get("new_session").and_then(|v| v.as_bool()).unwrap_or(false);
        let (cols, rows) = crate::hub::terminal_size(&args, (120, 32))?;
        let host = text_arg(&args, "host");
        let kind = text_arg(&args, "kind").unwrap_or_default();
        if kind == "local" || is_local_host(host.as_deref()) {
            if !new_session {
                if let Some(id) = self.route(None, Some("local"), false, true)? {
                    return self.terminal_json(&id);
                }
            }
            let info = hub.open_local(cols, rows)?;
            return self.terminal_json(&info.session_id);
        }
        let host = host.ok_or("缺少 host，或把 kind 设为 local")?;
        if !new_session {
            if let Some(id) = self.route(None, Some(&host), false, true)? {
                return self.terminal_json(&id);
            }
        }
        let info = hub.open_ssh(&self.hosts, &host, cols, rows)?;
        self.terminal_json(&info.session_id)
    }

    pub(crate) fn tool_close_terminal(&self, args: Value) -> Result<Value, String> {
        let id = text_arg(&args, "session_id").ok_or("缺少 session_id")?;
        if !self.hub()?.close_session(&id) {
            return Err("终端已关闭或不存在，请刷新终端列表。".into());
        }
        Ok(tool_text(json_text(&json!({"closed": true, "sessionId": id})), false))
    }

    pub(crate) fn tool_read_terminal(&self, args: Value) -> Result<Value, String> {
        let id = self.one_tab(text_arg(&args, "session_id").as_deref(), text_arg(&args, "host").as_deref())?;
        let max_chars = args.get("max_chars").and_then(|v| v.as_u64()).unwrap_or(12_000) as usize;
        let value = self.hub()?.read_screen(&id, max_chars)?;
        Ok(tool_text(json_text(&value), false))
    }

    pub(crate) fn tool_write_terminal(&self, args: Value) -> Result<Value, String> {
        let raw_data = args
            .get("data")
            .and_then(|v| v.as_str())
            .or_else(|| args.get("command").and_then(|v| v.as_str()));
        let keys: Vec<String> = match args.get("keys") {
            Some(Value::Array(arr)) => arr
                .iter()
                .map(|v| v.as_str().ok_or("keys 数组元素必须是字符串").map(str::to_string))
                .collect::<Result<Vec<_>, _>>()?,
            Some(_) => return Err("keys 必须是字符串数组".into()),
            None => Vec::new(),
        };
        if keys.len() > 200 {
            return Err("单次 keys 最多允许 200 个按键".into());
        }
        if raw_data.is_none() && keys.is_empty() {
            return Err("缺少 data 或 keys 参数".into());
        }
        let mut payload = String::new();
        if let Some(data) = raw_data {
            if data.chars().count() > 8000 || data.contains('\0') {
                return Err("输入过长或含有空字符".into());
            }
            payload.push_str(data);
        }
        if !keys.is_empty() {
            payload.push_str(&encode_keys(&keys)?);
        }
        let submit = args.get("submit").and_then(|v| v.as_bool()).unwrap_or(false);
        if submit && !payload.ends_with('\n') && !payload.ends_with('\r') {
            payload.push('\r');
        }
        let id = self.one_tab(text_arg(&args, "session_id").as_deref(), text_arg(&args, "host").as_deref())?;
        self.hub()?.write_input(&id, &payload, "mcp")?;
        Ok(tool_text(
            json_text(&json!({"sessionId": id, "submitted": submit, "keysSent": keys.len(), "attached": true})),
            false,
        ))
    }

    pub(crate) fn tool_interrupt_terminal(&self, args: Value) -> Result<Value, String> {
        let id = self.one_tab(text_arg(&args, "session_id").as_deref(), text_arg(&args, "host").as_deref())?;
        self.hub()?.interrupt(&id)?;
        Ok(tool_text(json_text(&json!({"sessionId": id, "interrupted": true})), false))
    }

    pub(crate) fn tool_start_command(&self, args: Value) -> Result<Value, String> {
        let command = required_command(&args)?;
        let session_id = text_arg(&args, "session_id");
        let host = text_arg(&args, "host");
        let cwd = text_arg(&args, "cwd");
        let opts = TabStartOpts {
            session_id: session_id.as_deref(),
            host: host.as_deref(),
            cwd: cwd.as_deref(),
            non_interactive: args.get("non_interactive").and_then(|v| v.as_bool()).unwrap_or(false),
        };
        self.start_on_open_tab(&opts, command, "mcp")
    }

    pub(crate) fn tool_poll_command(&self, args: Value) -> Result<Value, String> {
        let job_id = text_arg(&args, "job_id").or_else(|| text_arg(&args, "jobId")).ok_or("缺少 job_id")?;
        let cursor = args.get("cursor").and_then(|v| v.as_u64()).map(|n| n as usize);
        let hub = self.hub()?;
        let mut view = hub.poll_job(&job_id)?;
        view.command = self.scrub(&view.command);
        view.stdout = self.scrub(&view.stdout);
        let next_cursor = view.stdout.len();
        let mut payload = serde_json::to_value(&view).unwrap_or(json!({}));
        if let Some(obj) = payload.as_object_mut() {
            obj.insert("nextCursor".into(), json!(next_cursor));
            if let Some(cur) = cursor {
                let (delta, next, reset) = slice_from_cursor(&view.stdout, cur);
                obj.insert("delta".into(), json!(delta));
                obj.insert("nextCursor".into(), json!(next));
                obj.insert("stdout".into(), json!(""));
                if reset {
                    obj.insert("cursorReset".into(), json!(true));
                }
            }
        }
        Ok(tool_text(json_text(&payload), false))
    }

    pub(crate) fn tool_cancel_command(&self, args: Value) -> Result<Value, String> {
        let hub = self.hub()?;
        if let Some(job_id) = text_arg(&args, "job_id").or_else(|| text_arg(&args, "jobId")) {
            let view = hub.cancel_job(&job_id)?;
            return Ok(tool_text(json_text(&serde_json::to_value(&view).unwrap_or(json!({}))), false));
        }
        let id = self.one_tab(text_arg(&args, "session_id").as_deref(), text_arg(&args, "host").as_deref())?;
        hub.interrupt(&id)?;
        Ok(tool_text(json_text(&json!({"sessionId": id, "cancelRequested": true, "cancelled": false})), false))
    }

    pub(crate) fn tool_search_history(&self, args: Value) -> Result<Value, String> {
        let query = text_arg(&args, "query").or_else(|| text_arg(&args, "q"));
        let host = text_arg(&args, "host");
        let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(50) as usize;
        let mut rows = self.history.search(query.as_deref(), host.as_deref(), limit);
        // 全局搜索也要根据每条记录的真实主机判断访问权限。
        let hosts = lock(&self.hosts);
        rows.retain(|row| match row.host_id.as_ref() {
            Some(id) => hosts.list().iter().any(|h| h.id == *id
                && !h.tags.iter().any(|tag| tag.eq_ignore_ascii_case("ai:deny"))),
            None => row.session_kind == "local",
        });
        drop(hosts);
        Ok(tool_text(json_text(&json!({"entries": rows})), false))
    }

    pub(crate) fn tool_list_groups(&self) -> Result<Value, String> {
        let hosts = lock(&self.hosts);
        Ok(tool_text(json_text(&json!(hosts.list_groups_sorted())), false))
    }

    pub(crate) fn tool_list_snippets(&self) -> Result<Value, String> {
        let Some(snippets) = &self.snippets else {
            return Ok(tool_text(json_text(&json!({"snippets": []})), false));
        };
        let rows: Vec<Value> = lock(snippets).list().iter().map(|snippet| self.public_snippet(snippet)).collect();
        Ok(tool_text(json_text(&json!(rows)), false))
    }

    pub(crate) fn tool_save_snippet(&self, args: Value) -> Result<Value, String> {
        let snippets = self.snippets.as_ref().ok_or("这个进程没有片段库")?;
        let command = args.get("command").and_then(|v| v.as_str()).unwrap_or("");
        if contains_secret(command) {
            return Err("快捷命令里不能保存私钥、密码或令牌".into());
        }
        let saved = lock(snippets).save_draft(&args).map_err(|err| err.to_string())?;
        Ok(tool_text(json_text(&self.public_snippet(&saved)), false))
    }

    pub(crate) fn tool_run_snippet(&self, args: Value) -> Result<Value, String> {
        let snippets = self.snippets.as_ref().ok_or("这个进程没有片段库")?;
        let query = text_arg(&args, "name").or_else(|| text_arg(&args, "id")).ok_or("缺少片段名称或 id")?;
        let command = {
            let list = lock(snippets);
            let matches: Vec<_> = list
                .list()
                .iter()
                .filter(|snippet| snippet.id == query || snippet.name.eq_ignore_ascii_case(&query))
                .cloned()
                .collect();
            match matches.len() {
                0 => return Err(format!("没有叫「{query}」的快捷命令")),
                1 => matches[0].command.clone(),
                _ => return Err("有多条同名快捷命令，请改用 id".into()),
            }
        };
        let mut args = args;
        if let Some(map) = args.as_object_mut() {
            map.insert("command".into(), json!(command));
        }
        self.enforce_mcp_policy("run_command", &args)?;
        let mut value = self.tool_run_command(args)?;
        if let Some(text) = value.pointer("/content/0/text").and_then(|v| v.as_str()) {
            if let Ok(mut body) = serde_json::from_str::<Value>(text) {
                body["source"] = json!("snippet");
                value["content"][0]["text"] = json!(json_text(&body));
            }
        }
        Ok(value)
    }

    pub(crate) fn tool_list_tunnels(&self) -> Result<Value, String> {
        let Some(rules) = &self.tunnel_rules else {
            return Ok(tool_text(json_text(&json!({"tunnels": []})), false));
        };
        let rules = lock(rules);
        let mut listed = if let Some(tunnels) = &self.tunnels {
            tunnels.runtimes(rules.list())
        } else {
            rules
                .list()
                .iter()
                .map(|rule| {
                    let mut value = serde_json::to_value(rule).unwrap_or(json!({}));
                    if let Some(obj) = value.as_object_mut() {
                        obj.insert("active".into(), json!(false));
                    }
                    value
                })
                .collect()
        };
        if let Some(tunnels) = &self.tunnels {
            for eph in tunnels.list_ephemeral() {
                let mut val = serde_json::to_value(&eph).unwrap_or_else(|_| json!({}));
                if let Some(obj) = val.as_object_mut() {
                    obj.insert("ephemeral".into(), json!(true));
                }
                listed.push(val);
            }
        }
        Ok(tool_text(json_text(&json!(listed)), false))
    }

    pub(crate) fn tool_open_ephemeral_tunnel(&self, args: Value) -> Result<Value, String> {
        let tunnels = self
            .tunnels
            .as_ref()
            .ok_or("当前 MCP 进程未启用隧道管理器")?;
        let host_query = text_arg(&args, "host").ok_or("缺少 host（或 binding）参数")?;
        let remote_host = text_arg(&args, "remote_host")
            .or_else(|| text_arg(&args, "remoteHost"))
            .unwrap_or_else(|| "127.0.0.1".into());
        let remote_port = args
            .get("remote_port")
            .or_else(|| args.get("remotePort"))
            .and_then(|v| v.as_u64())
            .and_then(|p| u16::try_from(p).ok())
            .filter(|p| *p > 0)
            .ok_or("缺少有效的 remote_port（1..=65535）")?;
        let local_port = args
            .get("local_port")
            .or_else(|| args.get("localPort"))
            .and_then(|v| v.as_u64())
            .and_then(|p| u16::try_from(p).ok())
            .unwrap_or(0);
        let chain = self.resolve_host_chain(&host_query)?;
        let leaf = chain.last().ok_or("跳板机链为空")?;
        let req = EphemeralTunnelRequest {
            host_id: &leaf.id,
            alias: &leaf.alias,
            remote_host: &remote_host,
            remote_port,
            local_port,
        };
        let info = tunnels.start_ephemeral(&req, &chain)?;
        if let Some(hub) = &self.terminals {
            hub.broadcast(json!({"type": "catalog:changed", "kind": "tunnels"}));
        }
        Ok(tool_text(json_text(&serde_json::to_value(&info).unwrap_or(json!({}))), false))
    }

    pub(crate) fn tool_close_ephemeral_tunnel(&self, args: Value) -> Result<Value, String> {
        let tunnels = self
            .tunnels
            .as_ref()
            .ok_or("当前 MCP 进程未启用隧道管理器")?;
        let id = text_arg(&args, "id").ok_or("缺少临时隧道 id 参数")?;
        tunnels.stop_ephemeral(&id)?;
        if let Some(hub) = &self.terminals {
            hub.broadcast(json!({"type": "catalog:changed", "kind": "tunnels"}));
        }
        Ok(tool_text(json_text(&json!({"id": id, "closed": true})), false))
    }

    pub(crate) fn tool_start_tunnel(&self, args: Value) -> Result<Value, String> {
        let tunnels = self.tunnels.as_ref().ok_or("附着到工作台后才能启动隧道。端口转发和交互终端不是同一条 SSH。")?;
        let rules = self.tunnel_rules.as_ref().ok_or("没有隧道规则")?;
        let rule = {
            let rules = lock(rules);
            find_rule(rules.list(), &args)?.clone()
        };
        self.enforce_mcp_policy("start_tunnel", &json!({"host":rule.host_id}))?;
        let chain = {
            let hosts = lock(&self.hosts);
            resolve_targets(&hosts, &rule.host_id)?
        };
        let port = tunnels.start(&rule, &chain)?;
        Ok(tool_text(
            json_text(&json!({"id": rule.id, "name": rule.name, "port": port, "active": true})),
            false,
        ))
    }

    pub(crate) fn tool_stop_tunnel(&self, args: Value) -> Result<Value, String> {
        let tunnels = self.tunnels.as_ref().ok_or("附着到工作台后才能停止隧道")?;
        let rules = self.tunnel_rules.as_ref().ok_or("没有隧道规则")?;
        let rule = {
            let rules = lock(rules);
            find_rule(rules.list(), &args)?.clone()
        };
        self.enforce_mcp_policy("stop_tunnel", &json!({"host":rule.host_id}))?;
        if !tunnels.stop(&rule.id) {
            return Err("隧道没有运行，请刷新隧道列表。".into());
        }
        Ok(tool_text(json_text(&json!({"id": rule.id, "active": false})), false))
    }

    pub(crate) fn tool_get_settings(&self) -> Result<Value, String> {
        let Some(settings) = &self.settings else {
            return Ok(tool_text(json_text(&json!({})), false));
        };
        Ok(tool_text(json_text(&json!(lock(settings).get())), false))
    }

    /// 一次性聚合工作台全景上下文（权限策略、已开终端、公开主机摘要、项目绑定、活跃隧道，零凭据），供 `workbench_overview` 工具与 `tianshell://overview` Resource 共用。
    pub(crate) fn build_workbench_overview_json(&self) -> Value {
        let (policy, block_dangerous) = if let Some(settings) = &self.settings {
            let guard = lock(settings);
            let cfg = guard.get();
            (cfg.mcp_policy.clone(), cfg.mcp_block_dangerous)
        } else {
            ("full".into(), true)
        };
        let open_terminals: Vec<Value> = self
            .terminals
            .as_ref()
            .map(|hub| {
                hub.list_views()
                    .into_iter()
                    .map(|v| {
                        json!({
                            "sessionId": v.session_id,
                            "hostId": v.host_id,
                            "kind": v.kind,
                            "alias": v.alias,
                            "host": v.host,
                            "port": v.port,
                            "username": v.username,
                            "cwd": v.cwd,
                            "busy": v.busy,
                            "lastExit": v.last_exit,
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();
        let (groups, hosts) = {
            let store = lock(&self.hosts);
            let group_list = store.list_groups_sorted();
            let group_names: std::collections::HashMap<String, String> = group_list
                .iter()
                .map(|g| (g.id.clone(), g.name.clone()))
                .collect();
            let host_items: Vec<Value> = store
                .list_public()
                .into_iter()
                .map(|h| {
                    let group_name = h.group_id.as_deref().and_then(|gid| group_names.get(gid)).cloned();
                    let safe_notes = h.notes.as_deref().map(|n| self.scrub(n));
                    json!({
                        "id": h.id,
                        "alias": h.alias,
                        "host": h.host,
                        "port": h.port,
                        "username": h.username,
                        "authType": h.auth_type,
                        "group": group_name,
                        "tags": h.tags,
                        "notes": safe_notes,
                    })
                })
                .collect();
            let group_items: Vec<Value> = group_list
                .into_iter()
                .map(|g| json!({ "id": g.id, "name": g.name }))
                .collect();
            (group_items, host_items)
        };
        let bindings: Vec<Value> = self
            .bindings
            .as_ref()
            .map(|b| {
                b.list()
                    .into_iter()
                    .map(|item| {
                        json!({
                            "id": item.id,
                            "name": item.name,
                            "localPath": item.local_path,
                            "hostAlias": item.alias,
                            "hostId": item.host_id,
                            "remotePath": item.remote_path,
                            "note": item.note.as_deref().map(|n| self.scrub(n)),
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();
        let active_tunnels: Vec<Value> = match (&self.tunnel_rules, &self.tunnels) {
            (Some(rules), Some(mgr)) => {
                let mut items: Vec<Value> = mgr
                    .runtimes(lock(rules).list())
                    .into_iter()
                    .filter(|v| v.get("active").and_then(|a| a.as_bool()).unwrap_or(false))
                    .collect();
                for eph in mgr.list_ephemeral() {
                    items.push(json!({
                        "id": eph.id,
                        "ephemeral": true,
                        "hostAlias": eph.alias,
                        "local": format!("{}:{}", eph.local_host, eph.local_port),
                        "remote": format!("{}:{}", eph.remote_host, eph.remote_port),
                        "connections": eph.connections,
                    }));
                }
                items
            }
            _ => Vec::new(),
        };
        json!({
            "version": crate::VERSION,
            "mcpPolicy": policy,
            "blockDangerous": block_dangerous,
            "attached": self.terminals.is_some(),
            "openTerminals": open_terminals,
            "hosts": hosts,
            "groups": groups,
            "bindings": bindings,
            "activeTunnels": active_tunnels,
        })
    }

    pub(crate) fn tool_workbench_overview(&self) -> Result<Value, String> {
        let overview = self.build_workbench_overview_json();
        Ok(tool_text(json_text(&overview), false))
    }

    pub(crate) fn tool_add_host(&self, args: Value) -> Result<Value, String> {
        if text_arg(&args, "id").is_some() {
            return Err("add_host 仅支持新增主机，不支持修改或覆盖已有主机".into());
        }
        let alias = text_arg(&args, "alias").ok_or("缺少 alias（主机别名）")?;
        let host = text_arg(&args, "host").ok_or("缺少 host（服务器地址）")?;
        let username = text_arg(&args, "username").ok_or("缺少 username（登录用户名）")?;
        validate_add_host_identity(&alias, &host, &username)?;
        let port = parse_optional_port(&args)?;
        let (auth_type, secret, passphrase) = resolve_add_host_credentials(&args)?;
        let notes = parse_optional_safe_notes(&args)?;
        let raw_tags = parse_optional_tags(&args);
        let group_query = text_arg(&args, "group")
            .or_else(|| text_arg(&args, "group_id"))
            .or_else(|| text_arg(&args, "groupId"));
        let jump_query = text_arg(&args, "jump_host").or_else(|| text_arg(&args, "jumpHost"));
        let test_conn = args
            .get("test_connection")
            .or_else(|| args.get("testConnection"))
            .and_then(|v| v.as_bool())
            .unwrap_or(false);

        let (jump_id, jump_chain, mut inherit_readonly) = {
            let hosts = lock(&self.hosts);
            check_add_host_guards(&hosts, &alias, &host, port)?;
            let readonly = has_readonly_match(&hosts, &host, port);
            let (jid, jchain) = match jump_query.as_deref() {
                Some(q) => resolve_safe_jump_host(&hosts, q, test_conn)?,
                None => (None, Vec::new()),
            };
            (jid, jchain, readonly)
        };

        // 若请求连通性预检，在释放主机库锁后进行网络拨号，避免失败污染 hosts.json 或阻塞其它请求
        let learned_fp = if test_conn {
            let temp_id = format!("probe-{}", Uuid::new_v4());
            let mut chain = jump_chain;
            chain.push(SshTarget {
                id: temp_id.clone(),
                alias: alias.clone(),
                host: host.clone(),
                port,
                username: username.clone(),
                password: if auth_type == "password" { Some(secret.clone()) } else { None },
                private_key: if auth_type == "privateKey" { Some(secret.clone()) } else { None },
                passphrase: passphrase.clone(),
                known_fingerprint: None,
                credential_revision: temp_id.clone(),
            });
            let (_sess, learned) = connect_chain(&chain)
                .map_err(|err| format!("SSH 连通性预检失败（未写入主机列表）: {err}"))?;
            learned.into_iter().find(|(id, _)| id == &temp_id).map(|(_, fp)| fp)
        } else {
            None
        };

        let saved = {
            let mut hosts = lock(&self.hosts);
            // 二次复核避免并发写入窗口导致同名覆盖或绕过 ai:deny
            check_add_host_guards(&hosts, &alias, &host, port)?;
            if has_readonly_match(&hosts, &host, port) {
                inherit_readonly = true;
            }
            let group_id = resolve_or_create_group(&mut hosts, group_query.as_deref())?;
            let tags = merge_host_tags(raw_tags, inherit_readonly);
            let mut draft = json!({
                "alias": alias,
                "host": host,
                "port": port,
                "username": username,
                "authType": auth_type,
                "secret": secret,
                "tags": tags,
            });
            if let Some(phrase) = passphrase {
                draft["passphrase"] = json!(phrase);
            }
            if let Some(gid) = group_id {
                draft["groupId"] = json!(gid);
            }
            if let Some(jid) = jump_id {
                draft["jumpHostId"] = json!(jid);
            }
            if let Some(note) = notes {
                draft["notes"] = json!(note);
            }
            let public = hosts.save_draft(&draft).map_err(|err| err.to_string())?;
            if let Some(fp) = learned_fp.filter(|s| !s.is_empty()) {
                let _ = hosts.remember_fingerprint(&public.id, &fp);
            }
            public
        };

        if let Some(hub) = &self.terminals {
            hub.broadcast(json!({"type": "catalog:changed", "kind": "hosts"}));
        }
        Ok(tool_text(
            json_text(&json!({
                "created": true,
                "tested": test_conn,
                "host": saved
            })),
            false,
        ))
    }

    pub(crate) fn tool_set_host_note(&self, args: Value) -> Result<Value, String> {
        let host = text_arg(&args, "host").ok_or("缺少 host")?;
        let notes = match args.get("notes") {
            None => return Err("缺少 notes".into()),
            Some(value) if value.is_null() => None,
            Some(value) => Some(value.as_str().ok_or("notes 需要是文本")?.to_string()),
        };
        let mut hosts = lock(&self.hosts);
        let resolved_id = find_host_record(&hosts, &host)?.id.clone();
        let saved = hosts.set_notes(&resolved_id, notes).map_err(|err| err.to_string())?;
        Ok(tool_text(json_text(&serde_json::to_value(saved).unwrap_or(json!({}))), false))
    }

    pub(crate) fn tool_list_bindings(&self) -> Result<Value, String> {
        let Some(bindings) = &self.bindings else {
            return Ok(tool_text(json_text(&json!({"bindings": []})), false));
        };
        Ok(tool_text(json_text(&json!({"bindings": bindings.list()})), false))
    }

    pub(crate) fn tool_save_binding(&self, args: Value) -> Result<Value, String> {
        let bindings = self.bindings.as_ref().ok_or("这个进程没有路径绑定")?;
        let host_query = text_arg(&args, "host").ok_or("缺少 host")?;
        let (host_id, alias) = {
            let hosts = lock(&self.hosts);
            let host = find_host_record(&hosts, &host_query)?;
            (host.id.clone(), host.alias.clone())
        };
        let saved = bindings.save(
            text_arg(&args, "id"),
            args.get("name").and_then(|v| v.as_str()).unwrap_or("project"),
            args.get("localPath").or_else(|| args.get("local_path")).and_then(|v| v.as_str()).unwrap_or(""),
            &host_id,
            &alias,
            args.get("remotePath").or_else(|| args.get("remote_path")).and_then(|v| v.as_str()).unwrap_or(""),
            args.get("note").and_then(|v| v.as_str()).map(str::to_string),
        )?;
        Ok(tool_text(json_text(&serde_json::to_value(saved).unwrap_or(json!({}))), false))
    }

    pub(crate) fn tool_delete_binding(&self, args: Value) -> Result<Value, String> {
        let bindings = self.bindings.as_ref().ok_or("这个进程没有路径绑定")?;
        let id = text_arg(&args, "id").ok_or("缺少 id")?;
        bindings.delete(&id)?;
        Ok(tool_text(json_text(&json!({"deleted": true})), false))
    }

    pub(crate) fn tool_sftp_download(&self, args: Value) -> Result<Value, String> {
        let host = text_arg(&args, "host").ok_or("缺少 host 参数")?;
        let path = text_arg(&args, "path").ok_or("缺少 path 参数")?;
        let max_bytes = args
            .get("max_bytes")
            .and_then(|v| v.as_u64())
            .filter(|n| *n > 0)
            .map(|n| usize::try_from(n).unwrap_or(usize::MAX));
        // 仅明确限制为小文件读取时复用标签侧通道，不限大小/大文件走独立连接池避免触发 30s 侧通道超时或阻塞界面。
        let prefer_side = max_bytes.is_some_and(|n| n <= 262_144);
        let remote_path = path.clone();
        let ((bytes, truncated), conn_source) = self.with_host_ssh(&host, prefer_side, move |session| {
            read_bytes_limited(session, &remote_path, max_bytes)
                .map_err(|err| SshOpError::from_sftp("SFTP 下载错误", err))
        })?;
        Ok(tool_text(
            json_text(&json!({
                "path": path,
                "encoding": "base64",
                "content": base64::engine::general_purpose::STANDARD.encode(bytes),
                "truncated": truncated,
                "connection": conn_source
            })),
            false,
        ))
    }

    pub(crate) fn tool_sftp_upload(&self, args: Value) -> Result<Value, String> {
        let host = text_arg(&args, "host").ok_or("缺少 host 参数")?;
        let path = text_arg(&args, "path").ok_or("缺少 path 参数")?;
        let encoded = args.get("content_base64").or_else(|| args.get("contentBase64")).and_then(|v| v.as_str()).ok_or("缺少 content_base64")?;
        let bytes = base64::engine::general_purpose::STANDARD.decode(encoded).map_err(|_| "content_base64 不是合法的 base64".to_string())?;
        if bytes_look_like_key(&bytes) {
            return Err("拒绝写入私钥内容".into());
        }
        let byte_len = bytes.len();
        let prefer_side = byte_len <= 524_288;
        let remote_path = path.clone();
        let (_, conn_source) = self.with_host_ssh(&host, prefer_side, move |session| {
            sftp::write_bytes(session, &remote_path, &bytes, |_, _| true)
                .map_err(|err| SshOpError::from_sftp("SFTP 上传错误", err))
        })?;
        Ok(tool_text(
            json_text(&json!({"path": path, "bytes": byte_len, "connection": conn_source})),
            false,
        ))
    }

    /// 本地文件系统与远端 SFTP 流式直传（单文件或目录），独立于交互标签侧通道，避免阻塞 UI 监控与浏览。
    pub(crate) fn tool_sftp_transfer(&self, args: Value) -> Result<Value, String> {
        let host = text_arg(&args, "host").ok_or("缺少 host 参数")?;
        let direction = text_arg(&args, "direction").ok_or("缺少 direction 参数（upload 或 download）")?;
        let local_raw = text_arg(&args, "local_path")
            .or_else(|| text_arg(&args, "localPath"))
            .ok_or("缺少 local_path 参数")?;
        let remote_raw = text_arg(&args, "remote_path")
            .or_else(|| text_arg(&args, "remotePath"))
            .ok_or("缺少 remote_path 参数")?;
        if local_raw.contains('\0') {
            return Err("local_path 包含非法空字符".into());
        }
        let is_upload = match direction.to_ascii_lowercase().as_str() {
            "upload" => true,
            "download" => false,
            other => return Err(format!("无效的 direction「{other}」，仅支持 upload 或 download")),
        };
        let local_path = std::path::PathBuf::from(&local_raw);
        // 拨号前快速校验本地源与远端目标合法性，避免无效路径白费一次 SSH 握手。
        if is_upload && !local_path.exists() {
            return Err(format!("本地路径不存在: {local_raw}"));
        }
        sftp::validate_remote_transfer_path(&remote_raw, is_upload && local_path.is_file())
            .map_err(|err| err.to_string())?;
        let restricted = !is_upload && self.restricted_download(&args);
        if restricted {
            let configured = self.settings.as_ref()
                .map(|s| lock(s).get().download_dir.clone()).unwrap_or_default();
            let root = crate::types::effective_download_dir(&configured);
            check_download_destination(&root, &local_path)?;
        }
        let opts = TransferOptions {
            overwrite: !restricted && args.get("overwrite").and_then(|v| v.as_bool()).unwrap_or(true),
            max_bytes: args.get("max_bytes").and_then(|v| v.as_u64()).filter(|n| *n > 0),
            max_files: args
                .get("max_files")
                .and_then(|v| v.as_u64())
                .filter(|n| *n > 0)
                .map(|n| usize::try_from(n).unwrap_or(usize::MAX)),
        };
        let chain = self.resolve_host_chain(&host)?;
        let dial_hosts = self.hosts.clone();
        let dial_chain = chain.clone();
        let ((report, parallel), conn_source) = self.with_host_ssh(&host, false, move |session| {
            let dial_extra = || {
                let (extra, learned) = crate::ssh::connect_chain(&dial_chain).map_err(|err| err.to_string())?;
                if !learned.is_empty() {
                    let mut guard = crate::util::lock(&dial_hosts);
                    for (id, fp) in learned {
                        let _ = guard.remember_fingerprint(&id, &fp);
                    }
                }
                Ok(extra)
            };
            let res = if is_upload && local_path.is_file() {
                transfer_upload_file_parallel(session, &local_path, &remote_raw, &opts, dial_extra)
            } else if is_upload {
                transfer_upload_path(session, &local_path, &remote_raw, &opts).map(|r| (r, 1))
            } else {
                transfer_download_file_parallel(session, &remote_raw, &local_path, &opts, dial_extra)
            };
            res.map_err(|err| SshOpError::from_sftp("SFTP 直传错误", err))
        })?;
        let mut payload = serde_json::to_value(&report).unwrap_or_else(|_| json!({}));
        if let Some(obj) = payload.as_object_mut() {
            obj.insert("connection".into(), json!(conn_source));
            obj.insert("parallel".into(), json!(parallel));
        }
        Ok(tool_text(json_text(&payload), false))
    }

    pub(crate) fn tool_sftp_stat(&self, args: Value) -> Result<Value, String> {
        let host = text_arg(&args, "host").ok_or("缺少 host 参数")?;
        let path = text_arg(&args, "path").ok_or("缺少 path 参数")?;
        let (info, conn) = self.with_host_ssh(&host, true, move |session| {
            stat_entry(session, &path).map_err(|err| SshOpError::from_sftp("SFTP 查询属性错误", err))
        })?;
        let mut payload = serde_json::to_value(&info).unwrap_or_else(|_| json!({}));
        if let Some(obj) = payload.as_object_mut() {
            obj.insert("connection".into(), json!(conn));
        }
        Ok(tool_text(json_text(&payload), false))
    }

    pub(crate) fn tool_sftp_rename(&self, args: Value) -> Result<Value, String> {
        let host = text_arg(&args, "host").ok_or("缺少 host 参数")?;
        let old_path = text_arg(&args, "old_path").or_else(|| text_arg(&args, "oldPath")).ok_or("缺少 old_path 参数")?;
        let new_path = text_arg(&args, "new_path").or_else(|| text_arg(&args, "newPath")).ok_or("缺少 new_path 参数")?;
        if old_path == "/" || new_path == "/" {
            return Err("禁止重命名或覆写根目录 /".into());
        }
        let (from, to) = (old_path.clone(), new_path.clone());
        let (_, conn) = self.with_host_ssh(&host, true, move |session| {
            sftp::rename(session, &from, &to).map_err(|err| SshOpError::from_sftp("SFTP 重命名错误", err))
        })?;
        Ok(tool_text(
            json_text(&json!({"ok": true, "oldPath": old_path, "newPath": new_path, "connection": conn})),
            false,
        ))
    }

    pub(crate) fn tool_sftp_chmod(&self, args: Value) -> Result<Value, String> {
        let host = text_arg(&args, "host").ok_or("缺少 host 参数")?;
        let path = text_arg(&args, "path").ok_or("缺少 path 参数")?;
        let raw_mode = text_arg(&args, "mode").ok_or("缺少 mode 参数（请传八进制字符串如 0644）")?;
        let mode = parse_octal_mode(&raw_mode).map_err(|err| err.to_string())?;
        let target = path.clone();
        let (_, conn) = self.with_host_ssh(&host, true, move |session| {
            sftp::chmod(session, &target, mode).map_err(|err| SshOpError::from_sftp("SFTP 修改权限错误", err))
        })?;
        Ok(tool_text(
            json_text(&json!({"ok": true, "path": path, "modeOctal": format!("{mode:04o}"), "connection": conn})),
            false,
        ))
    }

    pub(crate) fn tool_sftp_delete(&self, args: Value) -> Result<Value, String> {
        let host = text_arg(&args, "host").ok_or("缺少 host 参数")?;
        let path = text_arg(&args, "path").ok_or("缺少 path 参数")?;
        let recursive = args.get("recursive").and_then(|v| v.as_bool()).unwrap_or(false);
        let target = path.clone();
        let (_, conn) = self.with_host_ssh(&host, true, move |session| {
            remove_path_guarded(session, &target, recursive)
                .map_err(|err| SshOpError::from_sftp("SFTP 删除错误", err))
        })?;
        Ok(tool_text(
            json_text(&json!({"ok": true, "deleted": path, "recursive": recursive, "connection": conn})),
            false,
        ))
    }

    pub(crate) fn tool_remote_grep(&self, args: Value) -> Result<Value, String> {
        let host = text_arg(&args, "host").ok_or("缺少 host 参数")?;
        let query = GrepQuery {
            path: text_arg(&args, "path").ok_or("缺少 path 参数")?,
            pattern: text_arg(&args, "pattern").ok_or("缺少 pattern 参数")?,
            fixed_strings: args.get("fixed_strings").and_then(|v| v.as_bool()).unwrap_or(false),
            ignore_case: args.get("ignore_case").and_then(|v| v.as_bool()).unwrap_or(false),
            glob: text_arg(&args, "glob"),
            max_results: args.get("max_results").and_then(|v| v.as_u64()).unwrap_or(100).clamp(1, 500) as usize,
        };
        let cmd = build_grep_command(&query)?;
        let (res, conn) = self.with_host_ssh(&host, true, move |session| {
            let prev_timeout = session.timeout();
            session.set_timeout(25_000);
            let out = exec_command(session, &cmd);
            session.set_timeout(prev_timeout);
            out.map_err(|err| SshOpError::from_ssh("远端搜索执行错误", err))
        })?;
        if res.stderr.contains("__MISSING_PATH__") {
            return Err(format!("远端路径不存在: {}", query.path));
        }
        let mut parsed = parse_grep_output(&res.stdout, query.max_results);
        for item in &mut parsed.matches {
            item.text = self.scrub(&item.text);
        }
        Ok(tool_text(
            json_text(&json!({
                "engine": parsed.engine,
                "path": query.path,
                "pattern": self.scrub(&query.pattern),
                "count": parsed.matches.len(),
                "truncated": parsed.truncated,
                "matches": parsed.matches,
                "connection": conn
            })),
            false,
        ))
    }

    pub(crate) fn tool_remote_find(&self, args: Value) -> Result<Value, String> {
        let host = text_arg(&args, "host").ok_or("缺少 host 参数")?;
        let query = FindQuery {
            path: text_arg(&args, "path").ok_or("缺少 path 参数")?,
            name: text_arg(&args, "name"),
            kind: text_arg(&args, "kind"),
            max_depth: args.get("max_depth").and_then(|v| v.as_u64()).unwrap_or(4).clamp(1, 16) as usize,
            max_results: args.get("max_results").and_then(|v| v.as_u64()).unwrap_or(100).clamp(1, 500) as usize,
        };
        let cmd = build_find_command(&query)?;
        let (res, conn) = self.with_host_ssh(&host, true, move |session| {
            let prev_timeout = session.timeout();
            session.set_timeout(25_000);
            let out = exec_command(session, &cmd);
            session.set_timeout(prev_timeout);
            out.map_err(|err| SshOpError::from_ssh("远端查找执行错误", err))
        })?;
        if res.stderr.contains("__MISSING_PATH__") {
            return Err(format!("远端路径不存在: {}", query.path));
        }
        let mut entries: Vec<String> = res
            .stdout
            .lines()
            .map(str::trim)
            .filter(|line| !line.is_empty())
            .map(str::to_string)
            .collect();
        let truncated = entries.len() > query.max_results;
        entries.truncate(query.max_results);
        Ok(tool_text(
            json_text(&json!({
                "path": query.path,
                "count": entries.len(),
                "truncated": truncated,
                "entries": entries,
                "connection": conn
            })),
            false,
        ))
    }

    /// 并发在多台主机执行命令，按主机标签独立执行 `ai:deny` / `ai:readonly` 拦截并聚合差异摘要。
    pub(crate) fn tool_batch_run(&self, args: Value) -> Result<Value, String> {
        let raw_command = required_command(&args)?;
        let cwd = text_arg(&args, "cwd");
        let non_interactive = args.get("non_interactive").and_then(|v| v.as_bool()).unwrap_or(true);
        let timeout = args.get("timeout_seconds").and_then(|v| v.as_u64()).unwrap_or(20).clamp(1, 120);
        let max_conc = args.get("max_concurrency").and_then(|v| v.as_u64()).unwrap_or(5).clamp(1, 16) as usize;
        let host_list: Vec<String> = match args.get("hosts") {
            Some(Value::Array(arr)) => arr
                .iter()
                .map(|v| {
                    v.as_str()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .map(str::to_string)
                        .ok_or_else(|| "hosts 数组元素必须是非空字符串".to_string())
                })
                .collect::<Result<Vec<_>, _>>()?,
            Some(_) => return Err("hosts 必须是主机 id 或别名组成的字符串数组".into()),
            None => Vec::new(),
        };
        let targets = {
            let store = lock(&self.hosts);
            select_batch_hosts(
                &store,
                &host_list,
                text_arg(&args, "group").as_deref(),
                text_arg(&args, "tag").as_deref(),
                MAX_BATCH_HOSTS,
            )?
        };
        let composed = compose_command(raw_command, cwd.as_deref(), non_interactive, false)?;
        let results = self.run_batch_workers(&targets, &composed, timeout, max_conc);
        let summary = summarize_batch_results(&self.scrub(raw_command), results);
        Ok(tool_text(json_text(&summary), false))
    }

    fn run_batch_workers(
        &self,
        targets: &[HostRecord],
        composed: &str,
        timeout_secs: u64,
        max_conc: usize,
    ) -> Vec<Value> {
        let slots: Vec<std::sync::Mutex<Option<Value>>> =
            (0..targets.len()).map(|_| std::sync::Mutex::new(None)).collect();
        let cursor = AtomicUsize::new(0);
        let worker_count = max_conc.min(targets.len()).max(1);
        std::thread::scope(|scope| {
            for _ in 0..worker_count {
                scope.spawn(|| loop {
                    let idx = cursor.fetch_add(1, Ordering::Relaxed);
                    if idx >= targets.len() {
                        break;
                    }
                    let outcome = self.exec_batch_one(&targets[idx], composed, timeout_secs);
                    *lock(&slots[idx]) = Some(outcome);
                });
            }
        });
        slots
            .into_iter()
            .filter_map(|slot| lock(&slot).take())
            .collect()
    }

    fn exec_batch_one(&self, rec: &HostRecord, composed: &str, timeout_secs: u64) -> Value {
        if let Err(err) = self.enforce_mcp_policy("batch_run", &json!({"host":rec.id, "command":composed})) {
            return json!({"hostId":rec.id,"alias":rec.alias,"status":"blocked","error":err});
        }
        if rec.tags.iter().any(|t| t.eq_ignore_ascii_case("ai:deny")) {
            return json!({
                "hostId": rec.id, "alias": rec.alias, "host": rec.host,
                "status": "blocked", "error": "主机带有 ai:deny 标签，已跳过执行"
            });
        }
        if rec.tags.iter().any(|t| t.eq_ignore_ascii_case("ai:readonly")) {
            return json!({
                "hostId": rec.id, "alias": rec.alias, "host": rec.host,
                "status": "blocked", "error": "主机带有 ai:readonly 标签，批量命令已跳过执行"
            });
        }
        let started = Instant::now();
        let cmd = composed.to_string();
        let timeout_ms = (timeout_secs * 1000) as u32;
        match self.with_host_ssh(&rec.id, false, move |session| {
            let prev = session.timeout();
            session.set_timeout(timeout_ms);
            let out = exec_command(session, &cmd);
            session.set_timeout(prev);
            out.map_err(|err| SshOpError::from_ssh("批量执行错误", err))
        }) {
            Ok((res, conn)) => {
                self.history.record(HistoryDraft {
                    host_id: Some(rec.id.clone()),
                    alias: Some(rec.alias.clone()),
                    session_kind: "batch".into(),
                    session_id: None,
                    command: composed.to_string(),
                    cwd: None,
                    exit_code: Some(res.exit_code),
                    ok: Some(res.exit_code == 0),
                    source: "mcp".into(),
                });
                let (stdout, out_cut) = truncate_output(self.scrub(&res.stdout), BATCH_PER_HOST_OUTPUT_LIMIT);
                let (stderr, err_cut) = truncate_output(self.scrub(&res.stderr), BATCH_PER_HOST_OUTPUT_LIMIT);
                json!({
                    "hostId": rec.id,
                    "alias": rec.alias,
                    "host": rec.host,
                    "status": if res.exit_code == 0 { "ok" } else { "failed" },
                    "exitCode": res.exit_code,
                    "stdout": stdout,
                    "stderr": stderr,
                    "truncated": out_cut || err_cut,
                    "durationMs": started.elapsed().as_millis() as u64,
                    "connection": conn
                })
            }
            Err(err) => json!({
                "hostId": rec.id,
                "alias": rec.alias,
                "host": rec.host,
                "status": "error",
                "durationMs": started.elapsed().as_millis() as u64,
                "error": self.scrub(&err)
            }),
        }
    }

    /// 探测并缓存远端主机操作系统、架构、包管理器、常用工具与资源概览（TTL 10 分钟）。
    pub(crate) fn tool_probe_host(&self, args: Value) -> Result<Value, String> {
        let host = text_arg(&args, "host").ok_or("缺少 host 参数")?;
        let refresh = args.get("refresh").and_then(|v| v.as_bool()).unwrap_or(false);
        let chain = self.resolve_host_chain(&host)?;
        let leaf = chain.last().ok_or("跳板机链为空")?.clone();
        let cache_key = pool_key_for_chain(&chain);

        if !refresh {
            let guard = lock(&self.host_profiles);
            if let Some((profile, cached_at)) = guard.get(&cache_key) {
                if cached_at.elapsed() <= HOST_PROFILE_TTL {
                    return Ok(tool_text(
                        json_text(&json!({
                            "hostId": leaf.id,
                            "alias": leaf.alias,
                            "cached": true,
                            "ageSeconds": cached_at.elapsed().as_secs(),
                            "profile": profile
                        })),
                        false,
                    ));
                }
            }
        }

        let (res, conn) = self.with_host_ssh(&host, true, |session| {
            let prev = session.timeout();
            session.set_timeout(15_000);
            let out = exec_command(session, HOST_PROBE_COMMAND);
            session.set_timeout(prev);
            out.map_err(|err| SshOpError::from_ssh("主机环境探测错误", err))
        })?;
        let profile = parse_host_probe_output(&res.stdout);
        {
            let mut guard = lock(&self.host_profiles);
            guard.retain(|_, (_, ts)| ts.elapsed() <= HOST_PROFILE_TTL);
            if guard.len() >= MAX_HOST_PROFILES && !guard.contains_key(&cache_key) {
                if let Some(oldest) = guard
                    .iter()
                    .min_by_key(|(_, (_, ts))| *ts)
                    .map(|(k, _)| k.clone())
                {
                    guard.remove(&oldest);
                }
            }
            guard.insert(cache_key, (profile.clone(), Instant::now()));
        }
        Ok(tool_text(
            json_text(&json!({
                "hostId": leaf.id,
                "alias": leaf.alias,
                "cached": false,
                "connection": conn,
                "profile": profile
            })),
            false,
        ))
    }

    fn finish_on_tab(&self, session_id: &str, command: &str, timeout: u64, source: &str) -> Result<Value, String> {
        let hub = self.hub()?;
        let started = hub.begin_command(session_id, command, source)?;
        self.track_active_job(&started.job_id);
        let mut view = hub.wait_job(&started.job_id, Duration::from_secs(timeout))?;
        view.command = self.scrub(&view.command);
        view.stdout = self.scrub(&view.stdout);
        let next_cursor = view.stdout.len();
        let mut value = serde_json::to_value(&view).unwrap_or(json!({}));
        if let Some(obj) = value.as_object_mut() {
            obj.insert("attached".into(), json!(true));
            obj.insert("stderr".into(), json!(""));
            obj.insert("source".into(), json!(source));
            obj.insert("nextCursor".into(), json!(next_cursor));
            if view.timed_out {
                obj.insert(
                    "hint".into(),
                    json!("命令仍在后台运行：可调用 poll_command(job_id, cursor) 增量查看，write_terminal(keys) 响应交互，或 cancel_command(job_id) 中止。"),
                );
            }
        }
        Ok(tool_text(json_text(&value), false))
    }

    fn start_on_open_tab(&self, opts: &TabStartOpts<'_>, command: &str, source: &str) -> Result<Value, String> {
        let id = match self.route(opts.session_id, opts.host, false, false)? {
            Some(id) => id,
            None if is_local_host(opts.host) => self.open_local_tab(false)?,
            None => {
                let all = self.terminals.as_ref().map(|h| h.list_views()).unwrap_or_default();
                return Err(format_route_error(
                    "NO_OPEN_TERMINAL",
                    "没有已打开的匹配终端",
                    "先调用 open_terminal 打开终端，或改用 run_command（wait=true）直接连接目标主机。",
                    &all,
                ));
            }
        };
        let hub = self.hub()?;
        let composed = compose_command(command, opts.cwd, opts.non_interactive, hub.tab_is_powershell(&id))?;
        let view = hub.begin_command(&id, &composed, source)?;
        let mut value = serde_json::to_value(&view).unwrap_or(json!({}));
        if let Some(obj) = value.as_object_mut() {
            obj.insert("attached".into(), json!(true));
            obj.insert("stderr".into(), json!(""));
            obj.insert("nextCursor".into(), json!(0));
        }
        Ok(tool_text(json_text(&value), false))
    }

    fn run_dialed(&self, host: &str, command: &str, timeout: u64) -> Result<Value, String> {
        let chain = {
            let hosts = lock(&self.hosts);
            resolve_targets(&hosts, host)?
        };
        let leaf = chain.last().cloned().ok_or_else(|| "跳板机链为空".to_string())?;
        let (session, learned) = crate::ssh::connect_chain(&chain).map_err(|err| err.to_string())?;
        {
            let mut hosts = lock(&self.hosts);
            for (id, fingerprint) in &learned {
                if !fingerprint.is_empty() {
                    let _ = hosts.remember_fingerprint(id, fingerprint);
                }
            }
        }
        session.set_timeout((timeout * 1000) as u32);
        let wrapped = wrap_exec(command);
        let redacted = self.scrub(command);
        let session_id = Uuid::new_v4().to_string();
        match exec_command(&session, &wrapped) {
            Ok(result) => {
                let cwd = parse_exec_cwd(&result.stderr);
                let stderr = strip_exec_cwd(&result.stderr);
                let (stdout, out_cut) = truncate_output(result.stdout, OUTPUT_LIMIT);
                let (stderr, err_cut) = truncate_output(stderr, OUTPUT_LIMIT);
                self.remember_exec(&session_id, host, &leaf.host, &redacted, Some(result.exit_code), false, None);
                self.history.record(HistoryDraft {
                    host_id: Some(leaf.id.clone()),
                    alias: Some(leaf.alias.clone()),
                    session_kind: "exec".into(),
                    session_id: Some(session_id.clone()),
                    command: command.to_string(),
                    cwd: cwd.clone(),
                    exit_code: Some(result.exit_code),
                    ok: Some(result.exit_code == 0),
                    source: "mcp".into(),
                });
                Ok(tool_text(
                    json_text(&json!({
                        "attached": false,
                        "connection": "new",
                        "sessionId": session_id,
                        "alias": leaf.alias,
                        "host": leaf.host,
                        "port": leaf.port,
                        "username": leaf.username,
                        "command": redacted,
                        "cwd": cwd,
                        "exitCode": result.exit_code,
                        "ok": result.exit_code == 0,
                        "timedOut": false,
                        "truncated": out_cut || err_cut,
                        "streams": "separate",
                        "stdout": self.scrub(&stdout),
                        "stderr": self.scrub(&stderr)
                    })),
                    false,
                ))
            }
            Err(err) if is_timeout_text(&err.to_string()) => {
                self.remember_exec(&session_id, host, &leaf.host, &redacted, None, true, Some(err.to_string()));
                self.history.record(HistoryDraft {
                    host_id: Some(leaf.id),
                    alias: Some(leaf.alias),
                    session_kind: "exec".into(),
                    session_id: Some(session_id.clone()),
                    command: command.to_string(),
                    cwd: None,
                    exit_code: None,
                    ok: Some(false),
                    source: "mcp".into(),
                });
                Ok(tool_text(
                    json_text(&json!({
                        "attached": false,
                        "connection": "new",
                        "sessionId": session_id,
                        "command": redacted,
                        "exitCode": null,
                        "timedOut": true,
                        "streams": "separate",
                        "stdout": "",
                        "stderr": ""
                    })),
                    false,
                ))
            }
            Err(err) => {
                self.remember_exec(&session_id, host, &leaf.host, &redacted, None, false, Some(err.to_string()));
                Err(format!("执行错误: {}", self.scrub(&err.to_string())))
            }
        }
    }

    fn remember_exec(
        &self,
        id: &str,
        alias: &str,
        host: &str,
        command: &str,
        exit_code: Option<i32>,
        timed_out: bool,
        error: Option<String>,
    ) {
        lock(&self.sessions).insert(
            id.to_string(),
            SessionRecord {
                id: id.to_string(),
                alias: alias.to_string(),
                host: host.to_string(),
                command: command.to_string(),
                status: if error.is_some() { "error" } else { "closed" }.into(),
                exit_code,
                timed_out: Some(timed_out),
                error: error.map(|text| self.scrub(&text)),
            },
        );
    }

    fn route(
        &self,
        session_id: Option<&str>,
        host: Option<&str>,
        new_session: bool,
        allow_busy: bool,
    ) -> Result<Option<String>, String> {
        let Some(hub) = &self.terminals else {
            if session_id.is_some() {
                return Err("没有附着到工作台，不能使用已打开的终端".into());
            }
            return Ok(None);
        };
        let resolved_host = if session_id.is_none() {
            match host {
                Some(q) if !is_local_host(Some(q)) => {
                    let hosts = lock(&self.hosts);
                    resolve_route_host_query(&hosts, q)?
                }
                other => other.map(str::to_string),
            }
        } else {
            host.map(str::to_string)
        };
        let views = hub.list_views();
        match route_run_smart(&views, session_id, resolved_host.as_deref(), new_session, false) {
            SmartRoute::Attach(id) => Ok(Some(id)),
            SmartRoute::Dial => Ok(None),
            SmartRoute::Busy(tab) if allow_busy => Ok(Some(tab.session_id)),
            SmartRoute::Busy(tab) => Err(format_route_error(
                "TAB_BUSY",
                "匹配的交互终端正在执行其他命令，已避免打断当前会话",
                "可传 isolate=true 或 new_session=true 使用独立连接，或先 poll_command / write_terminal / interrupt_terminal。",
                &[tab],
            )),
            SmartRoute::Ambiguous(matched) => Err(format_route_error(
                "AMBIGUOUS_TERMINAL",
                "有多个已打开的终端匹配，请指定 session_id",
                "从 candidates 中挑选目标终端的 sessionId，或传 isolate=true 另开独立连接。",
                &matched,
            )),
            SmartRoute::NoSuchSession(all) => Err(format_route_error(
                "NO_SUCH_SESSION",
                "找不到指定的 session_id",
                "请从 candidates 中选择当前已打开的终端，或调用 open_terminal 新建。",
                &all,
            )),
        }
    }

    fn one_tab(&self, session_id: Option<&str>, host: Option<&str>) -> Result<String, String> {
        self.route(session_id, host, false, true)?.ok_or_else(|| {
            let all = self.terminals.as_ref().map(|h| h.list_views()).unwrap_or_default();
            format_route_error(
                "NO_OPEN_TERMINAL",
                "没有匹配的已打开终端",
                "请从 candidates 中选择已打开终端，或先调用 open_terminal。",
                &all,
            )
        })
    }

    fn open_local_tab(&self, new_session: bool) -> Result<String, String> {
        let hub = self.hub()?;
        if !new_session {
            if let Some(id) = self.route(None, Some("local"), false, false)? {
                return Ok(id);
            }
        }
        Ok(hub.open_local(120, 32)?.session_id)
    }

    fn terminal_json(&self, session_id: &str) -> Result<Value, String> {
        let hub = self.hub()?;
        let view = hub
            .list_views()
            .into_iter()
            .find(|view| view.session_id == session_id)
            .ok_or_else(|| "终端刚打开，但列表里还没有它".to_string())?;
        Ok(tool_text(json_text(&serde_json::to_value(view).unwrap_or(json!({}))), false))
    }

    fn hub(&self) -> Result<&std::sync::Arc<crate::hub::SessionHub>, String> {
        self.terminals.as_ref().ok_or_else(|| "没有附着到工作台。请连工作台的 MCP，或用 tianshell-mcp --attach。".to_string())
    }

    fn public_snippet(&self, snippet: &crate::types::Snippet) -> Value {
        json!({
            "id": snippet.id,
            "name": snippet.name,
            "category": snippet.category,
            "command": redact_secrets(&snippet.command, &[]),
            "description": snippet.description.as_ref().map(|text| redact_secrets(text, &[])),
        })
    }
}

fn required_command(args: &Value) -> Result<&str, String> {
    let command = args.get("command").and_then(|v| v.as_str()).unwrap_or("").trim();
    if command.is_empty() {
        return Err("命令是空的".into());
    }
    if command.chars().count() > 8000 {
        return Err("命令太长了（上限 8000 个字符）".into());
    }
    if command.contains('\0') {
        return Err("命令里不能有空字符".into());
    }
    Ok(command)
}

fn text_arg(args: &Value, key: &str) -> Option<String> {
    args.get(key).and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string)
}

fn timeout_secs(args: &Value) -> u64 {
    args.get("timeout_seconds").and_then(|v| v.as_u64()).unwrap_or(30).clamp(1, 120)
}

fn json_text(value: &Value) -> String {
    serde_json::to_string_pretty(value).unwrap_or_else(|_| "{}".into())
}

fn is_timeout_text(text: &str) -> bool {
    let text = text.to_ascii_lowercase();
    text.contains("timeout") || text.contains("timed out")
}

fn bytes_look_like_key(bytes: &[u8]) -> bool {
    let head = String::from_utf8_lossy(&bytes[..bytes.len().min(4096)]);
    head.contains("PRIVATE KEY") || head.contains("-----BEGIN")
}

#[derive(Debug, Clone)]
pub(crate) struct GrepQuery {
    pub path: String,
    pub pattern: String,
    pub fixed_strings: bool,
    pub ignore_case: bool,
    pub glob: Option<String>,
    pub max_results: usize,
}

#[derive(Debug, Clone, serde::Serialize)]
pub(crate) struct GrepMatch {
    pub file: String,
    pub line: usize,
    pub text: String,
}

#[derive(Debug, Clone)]
pub(crate) struct GrepParsed {
    pub engine: String,
    pub truncated: bool,
    pub matches: Vec<GrepMatch>,
}

#[derive(Debug, Clone)]
pub(crate) struct FindQuery {
    pub path: String,
    pub name: Option<String>,
    pub kind: Option<String>,
    pub max_depth: usize,
    pub max_results: usize,
}

/// POSIX 单引号严格转义，防止任意远端 shell 注入。
pub(crate) fn shell_quote(arg: &str) -> String {
    format!("'{}'", arg.replace('\'', "'\\''"))
}

pub(crate) fn build_grep_command(opts: &GrepQuery) -> Result<String, String> {
    if opts.path.contains('\0') || opts.pattern.contains('\0') {
        return Err("搜索参数包含非法空字符".into());
    }
    let path_q = shell_quote(&opts.path);
    let pat_q = shell_quote(&opts.pattern);
    let limit = opts.max_results.clamp(1, 500) + 1;
    let mut rg_flags = String::from("--no-heading --line-number --with-filename --color=never");
    // 强制带上 -H，确保对单文件执行 grep 时仍输出 file:line:text 格式便于结构化解析。
    let mut grep_flags = String::from("-rnHI");
    if opts.fixed_strings {
        rg_flags.push_str(" -F");
        grep_flags.push_str(" -F");
    } else {
        grep_flags.push_str(" -E");
    }
    if opts.ignore_case {
        rg_flags.push_str(" -i");
        grep_flags.push_str(" -i");
    }
    if let Some(glob) = opts.glob.as_deref() {
        if glob.contains('\0') {
            return Err("glob 参数包含非法空字符".into());
        }
        let gq = shell_quote(glob);
        rg_flags.push_str(&format!(" -g {gq}"));
        grep_flags.push_str(&format!(" --include={gq}"));
    }
    Ok(format!(
        "[ -e {path_q} ] || {{ echo __MISSING_PATH__ >&2; exit 2; }}; \
         if command -v rg >/dev/null 2>&1; then \
           echo __ENGINE__:rg; \
           rg {rg_flags} -- {pat_q} {path_q} 2>/dev/null | head -n {limit}; \
         else \
           echo __ENGINE__:grep; \
           grep {grep_flags} -- {pat_q} {path_q} 2>/dev/null | head -n {limit}; \
         fi; true"
    ))
}

pub(crate) fn parse_grep_output(raw: &str, max_results: usize) -> GrepParsed {
    let mut engine = "grep".to_string();
    let mut matches = Vec::new();
    let mut truncated = false;
    for line in raw.lines() {
        if let Some(name) = line.strip_prefix("__ENGINE__:") {
            engine = name.trim().to_string();
            continue;
        }
        if line.to_ascii_uppercase().contains("PRIVATE KEY") {
            continue;
        }
        let mut parts = line.splitn(3, ':');
        let (Some(file), Some(line_no), Some(text)) = (parts.next(), parts.next(), parts.next()) else {
            continue;
        };
        let Ok(num) = line_no.parse::<usize>() else {
            continue;
        };
        if matches.len() >= max_results {
            truncated = true;
            break;
        }
        matches.push(GrepMatch {
            file: file.to_string(),
            line: num,
            text: text.to_string(),
        });
    }
    GrepParsed {
        engine,
        truncated,
        matches,
    }
}

pub(crate) fn build_find_command(opts: &FindQuery) -> Result<String, String> {
    if opts.path.contains('\0') {
        return Err("查找路径包含非法空字符".into());
    }
    let path_q = shell_quote(&opts.path);
    let depth = opts.max_depth.clamp(1, 16);
    let limit = opts.max_results.clamp(1, 500) + 1;
    let mut extra = String::new();
    if let Some(kind) = opts.kind.as_deref() {
        let flag = match kind.to_ascii_lowercase().as_str() {
            "file" => "f",
            "dir" => "d",
            "symlink" => "l",
            other => return Err(format!("无效的 kind「{other}」，仅支持 file / dir / symlink")),
        };
        extra.push_str(&format!(" -type {flag}"));
    }
    if let Some(name) = opts.name.as_deref() {
        if name.contains('\0') {
            return Err("name 参数包含非法空字符".into());
        }
        extra.push_str(&format!(" -name {}", shell_quote(name)));
    }
    Ok(format!(
        "[ -e {path_q} ] || {{ echo __MISSING_PATH__ >&2; exit 2; }}; \
         find {path_q} -maxdepth {depth}{extra} 2>/dev/null | head -n {limit}; true"
    ))
}

/// 将结构化按键名称（如 `Ctrl+C`、`Enter`、`Tab`、`Up`、`Escape`）编码为终端 ANSI/控制序列。
pub(crate) fn encode_keys(keys: &[String]) -> Result<String, String> {
    let mut out = String::new();
    for raw in keys {
        let key = raw.trim();
        let lower = key.to_ascii_lowercase();
        let seq = match lower.as_str() {
            "enter" | "return" => "\r",
            "tab" => "\t",
            "escape" | "esc" => "\x1b",
            "backspace" => "\x7f",
            "space" => " ",
            "up" => "\x1b[A",
            "down" => "\x1b[B",
            "right" => "\x1b[C",
            "left" => "\x1b[D",
            "home" => "\x1b[H",
            "end" => "\x1b[F",
            "pageup" => "\x1b[5~",
            "pagedown" => "\x1b[6~",
            "delete" => "\x1b[3~",
            _ => {
                if let Some(ctrl) = parse_ctrl_key(&lower) {
                    out.push(ctrl);
                    continue;
                }
                return Err(format!(
                    "不支持的按键「{key}」，支持 Enter/Tab/Escape/Backspace/Space/Up/Down/Left/Right/Home/End/PageUp/PageDown/Delete 与 Ctrl+A..Ctrl+Z"
                ));
            }
        };
        out.push_str(seq);
    }
    Ok(out)
}

fn parse_ctrl_key(lower: &str) -> Option<char> {
    let suffix = lower.strip_prefix("ctrl+")?;
    let bytes = suffix.as_bytes();
    if bytes.len() == 1 && bytes[0].is_ascii_lowercase() {
        return Some((bytes[0] - b'a' + 1) as char);
    }
    None
}

struct TabStartOpts<'a> {
    session_id: Option<&'a str>,
    host: Option<&'a str>,
    cwd: Option<&'a str>,
    non_interactive: bool,
}

/// 按目标 Shell 类型组合 `cwd` 与 `non_interactive` 环境变量，避免分页器/交互确认卡死终端。
pub(crate) fn compose_command(
    raw: &str,
    cwd: Option<&str>,
    non_interactive: bool,
    is_powershell: bool,
) -> Result<String, String> {
    let mut cmd = raw.to_string();
    if non_interactive {
        cmd = if is_powershell {
            format!("$env:PAGER='cat'; $env:GIT_PAGER='cat'; {cmd}")
        } else {
            // 使用分组 + export，确保管道/复合命令 (&& / ; / if) 的所有子命令都继承非交互环境且保持退出码。
            format!("{{ export PAGER=cat GIT_PAGER=cat SYSTEMD_PAGER=cat DEBIAN_FRONTEND=noninteractive; {cmd}; }}")
        };
    }
    if let Some(dir) = cwd.map(str::trim).filter(|d| !d.is_empty()) {
        if dir.contains('\0') || dir.contains('\r') || dir.contains('\n') {
            return Err("cwd 包含非法控制字符或换行".into());
        }
        cmd = if is_powershell {
            let escaped = dir.replace('\'', "''");
            format!("Set-Location -LiteralPath '{escaped}'; if ($?) {{ {cmd} }}")
        } else {
            format!("cd {} && {cmd}", shell_quote(dir))
        };
    }
    Ok(cmd)
}

fn summarize_batch_results(redacted_command: &str, results: Vec<Value>) -> Value {
    let mut succeeded = 0usize;
    let mut failed = 0usize;
    let mut blocked = 0usize;
    let mut first_ok_stdout: Option<&str> = None;
    let mut all_same_output = true;
    for item in &results {
        match item.get("status").and_then(|v| v.as_str()).unwrap_or("error") {
            "ok" => {
                succeeded += 1;
                let out = item.get("stdout").and_then(|v| v.as_str()).unwrap_or("").trim();
                match first_ok_stdout {
                    None => first_ok_stdout = Some(out),
                    Some(prev) if prev != out => all_same_output = false,
                    _ => {}
                }
            }
            "blocked" => {
                blocked += 1;
                all_same_output = false;
            }
            _ => {
                failed += 1;
                all_same_output = false;
            }
        }
    }
    json!({
        "command": redacted_command,
        "total": results.len(),
        "succeeded": succeeded,
        "failed": failed,
        "blocked": blocked,
        "allSameOutput": succeeded > 0 && all_same_output,
        "results": results
    })
}

fn resolve_route_host_query(hosts: &crate::store::HostStore, query: &str) -> Result<Option<String>, String> {
    match find_host_record(hosts, query) {
        Ok(rec) => Ok(Some(rec.id.clone())),
        Err(err) if err.contains("\"AMBIGUOUS_HOST\"") => Err(err),
        // 若主机已从主机库删除但界面仍留有打开标签，允许回退用原始 query 尝试匹配残留标签
        Err(_) => Ok(Some(query.to_string())),
    }
}

fn find_rule<'a>(rules: &'a [crate::types::TunnelRule], args: &Value) -> Result<&'a crate::types::TunnelRule, String> {
    let query = text_arg(args, "id").or_else(|| text_arg(args, "name")).ok_or("缺少隧道 id 或 name")?;
    rules
        .iter()
        .find(|rule| rule.id == query || rule.name.eq_ignore_ascii_case(&query))
        .ok_or_else(|| format!("没有叫「{query}」的隧道规则"))
}

fn validate_add_host_identity(alias: &str, host: &str, username: &str) -> Result<(), String> {
    if alias.chars().count() > 64 {
        return Err("主机别名太长了（上限 64 字符）".into());
    }
    if host.chars().count() > 253 || host.chars().any(char::is_whitespace) {
        return Err("主机地址格式无效（不能包含空格且不超过 253 字符）".into());
    }
    if username.chars().count() > 128 || username.chars().any(char::is_whitespace) {
        return Err("用户名格式无效（不能包含空格且不超过 128 字符）".into());
    }
    Ok(())
}

fn parse_optional_port(args: &Value) -> Result<u16, String> {
    match args.get("port") {
        None | Some(Value::Null) => Ok(22),
        Some(v) => {
            let n = v.as_u64().ok_or("port 必须是 1 到 65535 的整数")?;
            if (1..=65535).contains(&n) {
                Ok(n as u16)
            } else {
                Err("port 必须是 1 到 65535 的整数".into())
            }
        }
    }
}

fn resolve_add_host_credentials(args: &Value) -> Result<(&'static str, String, Option<String>), String> {
    let key_path = text_arg(args, "private_key_path").or_else(|| text_arg(args, "privateKeyPath"));
    let raw_key = args
        .get("private_key")
        .or_else(|| args.get("privateKey"))
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .filter(|s| !s.trim().is_empty());
    let explicit_auth = text_arg(args, "auth_type").or_else(|| text_arg(args, "authType"));
    let auth_type = match explicit_auth.as_deref() {
        Some(a) if a.eq_ignore_ascii_case("password") => "password",
        Some(a) if a.eq_ignore_ascii_case("privatekey") || a.eq_ignore_ascii_case("private_key") => "privateKey",
        Some(_) => return Err("auth_type 仅支持 password 或 privateKey".into()),
        None => {
            if key_path.is_some() || raw_key.is_some() {
                "privateKey"
            } else {
                "password"
            }
        }
    };
    if auth_type == "password" {
        let password = args
            .get("password")
            .or_else(|| args.get("secret"))
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if password.is_empty() {
            return Err("密码认证必须提供 password".into());
        }
        return Ok(("password", password.to_string(), None));
    }
    let key_content = if let Some(path) = key_path {
        read_local_private_key_file(&path)?
    } else if let Some(key) = raw_key {
        key
    } else if let Some(sec) = args.get("secret").and_then(|v| v.as_str()).filter(|s| !s.trim().is_empty()) {
        sec.to_string()
    } else {
        return Err("私钥认证必须提供 private_key_path 或 private_key".into());
    };
    if !key_content.contains("PRIVATE KEY") {
        return Err("私钥需要是 OpenSSH 或 PEM 格式（内容需包含 PRIVATE KEY）".into());
    }
    let passphrase = args
        .get("passphrase")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    Ok(("privateKey", key_content, passphrase))
}

fn read_local_private_key_file(raw_path: &str) -> Result<String, String> {
    let trimmed = raw_path.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err("private_key_path 无效".into());
    }
    let resolved = if let Some(rest) = trimmed.strip_prefix("~/").or_else(|| trimmed.strip_prefix("~\\")) {
        dirs::home_dir()
            .ok_or("无法解析用户主目录以展开 ~")?
            .join(rest)
    } else {
        std::path::PathBuf::from(trimmed)
    };
    let meta = std::fs::metadata(&resolved)
        .map_err(|err| format!("无法读取本地私钥文件 {}: {err}", resolved.display()))?;
    if !meta.is_file() {
        return Err("private_key_path 必须指向普通文件".into());
    }
    if meta.len() == 0 || meta.len() > MAX_LOCAL_PRIVATE_KEY_BYTES {
        return Err("本地私钥文件为空或超过 128KB 安全上限".into());
    }
    std::fs::read_to_string(&resolved)
        .map_err(|err| format!("读取本地私钥文件失败（需为 UTF-8 PEM/OpenSSH 文本）: {err}"))
}

fn parse_optional_safe_notes(args: &Value) -> Result<Option<String>, String> {
    let Some(raw) = args.get("notes").and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    if contains_secret(raw) {
        return Err("notes 中不能包含密码、私钥或令牌等敏感信息".into());
    }
    if raw.chars().count() > 2000 {
        return Err("notes 太长了（上限 2000 字符）".into());
    }
    Ok(Some(raw.to_string()))
}

fn parse_optional_tags(args: &Value) -> Vec<String> {
    args.get("tags")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .collect()
        })
        .unwrap_or_default()
}

/// 新增主机核心安全守卫：禁止覆盖同名别名，且禁止通过换别名绕过同 host:port 存量主机的 ai:deny 隔离。
fn check_add_host_guards(hosts: &crate::store::HostStore, alias: &str, host: &str, port: u16) -> Result<(), String> {
    if hosts.list().iter().any(|h| h.alias.eq_ignore_ascii_case(alias)) {
        return Err(format!("主机别名「{alias}」已存在；add_host 仅允许新增，不会覆盖已有主机。"));
    }
    if hosts.list().iter().any(|h| {
        h.host.eq_ignore_ascii_case(host)
            && h.port == port
            && h.tags.iter().any(|t| t.eq_ignore_ascii_case("ai:deny"))
    }) {
        return Err(format!(
            "目标 {host}:{port} 已存在于带有 ai:deny 标签的主机中，禁止通过 MCP 重复添加绕过隔离。"
        ));
    }
    Ok(())
}

fn has_readonly_match(hosts: &crate::store::HostStore, host: &str, port: u16) -> bool {
    hosts.list().iter().any(|h| {
        h.host.eq_ignore_ascii_case(host)
            && h.port == port
            && h.tags.iter().any(|t| t.eq_ignore_ascii_case("ai:readonly"))
    })
}

fn resolve_safe_jump_host(
    hosts: &crate::store::HostStore,
    query: &str,
    need_chain: bool,
) -> Result<(Option<String>, Vec<SshTarget>), String> {
    let jump = find_host_record(hosts, query)?;
    if jump.tags.iter().any(|t| t.eq_ignore_ascii_case("ai:deny")) {
        return Err(format!("跳板机「{}」已配置 ai:deny 标签，禁止引用。", jump.alias));
    }
    let chain = if need_chain {
        resolve_targets(hosts, &jump.id)?
    } else {
        Vec::new()
    };
    Ok((Some(jump.id.clone()), chain))
}

fn resolve_or_create_group(hosts: &mut crate::store::HostStore, query: Option<&str>) -> Result<Option<String>, String> {
    let Some(name) = query.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    if let Some(found) = hosts
        .list_groups_sorted()
        .into_iter()
        .find(|g| g.id == name || g.name.eq_ignore_ascii_case(name))
    {
        return Ok(Some(found.id));
    }
    let created = hosts
        .save_group_draft(&json!({ "name": name }))
        .map_err(|err| err.to_string())?;
    Ok(Some(created.id))
}

fn merge_host_tags(raw: Vec<String>, inherit_readonly: bool) -> Vec<String> {
    let mut out = Vec::new();
    for tag in raw {
        if !out.iter().any(|existing: &String| existing.eq_ignore_ascii_case(&tag)) {
            out.push(tag);
        }
    }
    if inherit_readonly && !out.iter().any(|t| t.eq_ignore_ascii_case("ai:readonly")) {
        out.push("ai:readonly".into());
    }
    out
}

/// 只读下载只接受下载目录下的新目标，不穿过已有目录或链接。
fn check_download_destination(root: &std::path::Path, dest: &std::path::Path) -> Result<(), String> {
    let err = "只读下载需要在设置的下载目录内指定一个新文件名，请检查路径后重试。";
    let base = root.canonicalize().map_err(|_| err)?;
    let parent = dest.parent().ok_or(err)?.canonicalize().map_err(|_| err)?;
    let name = dest.file_name().and_then(|s| s.to_str()).ok_or(err)?;
    if parent != base || name.contains([':', '\\', '/']) || name.starts_with('.') {
        return Err(err.into());
    }
    match std::fs::symlink_metadata(dest) {
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(()),
        _ => Err(err.into()),
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn restricted_download_requires_a_fresh_child() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        let child = root.join("log.txt");
        assert!(super::check_download_destination(root, &child).is_ok());
        assert!(super::check_download_destination(root, &root.join("../out")).is_err());
        std::fs::write(&child, "keep").unwrap();
        assert!(super::check_download_destination(root, &child).is_err());
    }

    use super::*;

    #[test]
    fn supplied_password_bytes_are_not_trimmed() {
        let (_, password, _) = resolve_add_host_credentials(&json!({"password": "   "})).unwrap();
        assert_eq!(password, "   ");
        let (_, _, phrase) = resolve_add_host_credentials(&json!({
            "auth_type":"privateKey", "private_key":"PRIVATE KEY", "passphrase":"   "
        })).unwrap();
        assert_eq!(phrase.as_deref(), Some("   "));
    }

    #[test]
    fn shell_quote_and_remote_search_builders_prevent_injection() {
        assert_eq!(shell_quote("a'b$(rm -rf /)"), "'a'\\''b$(rm -rf /)'");

        let grep_cmd = build_grep_command(&GrepQuery {
            path: "/var/log/app".into(),
            pattern: "ERR $(id)".into(),
            fixed_strings: true,
            ignore_case: true,
            glob: Some("*.log".into()),
            max_results: 20,
        })
        .unwrap();
        assert!(grep_cmd.contains("'ERR $(id)'"));
        assert!(grep_cmd.contains("grep -rnHI"));
        assert!(grep_cmd.contains("head -n 21"));
        assert!(grep_cmd.contains("__MISSING_PATH__"));
        assert!(build_grep_command(&GrepQuery {
            path: "/var/log".into(),
            pattern: "err".into(),
            fixed_strings: false,
            ignore_case: false,
            glob: Some("a\0b".into()),
            max_results: 10,
        })
        .is_err());

        let parsed = parse_grep_output(
            "__ENGINE__:rg\n/var/log/a.log:12:ERROR: db timeout\n/var/log/b.log:3:-----BEGIN PRIVATE KEY-----\n/var/log/c.log:9:ERROR: retry\n",
            1,
        );
        assert_eq!(parsed.engine, "rg");
        assert!(parsed.truncated);
        assert_eq!(parsed.matches.len(), 1);
        assert_eq!(parsed.matches[0].line, 12);

        let find_cmd = build_find_command(&FindQuery {
            path: "/etc/nginx".into(),
            name: Some("*.conf".into()),
            kind: Some("file".into()),
            max_depth: 3,
            max_results: 50,
        })
        .unwrap();
        assert!(find_cmd.contains("-maxdepth 3"));
        assert!(find_cmd.contains("-type f"));
        assert!(find_cmd.contains("'*.conf'"));
        assert!(build_find_command(&FindQuery {
            path: "/etc".into(),
            name: None,
            kind: Some("invalid".into()),
            max_depth: 2,
            max_results: 10,
        })
        .is_err());
    }

    #[test]
    fn encode_keys_maps_control_navigation_and_rejects_unknown() {
        let seq = encode_keys(&[
            "Ctrl+C".into(),
            "Tab".into(),
            "Up".into(),
            "Enter".into(),
            "Escape".into(),
        ])
        .unwrap();
        assert_eq!(seq, "\u{3}\t\x1b[A\r\x1b");
        assert!(encode_keys(&["Meta+SuperUnknown".into()]).is_err());
    }

    #[test]
    fn compose_command_applies_cwd_and_non_interactive_safely() {
        let posix = compose_command("git log -n 5", Some("/var/app's"), true, false).unwrap();
        assert!(posix.contains("cd '/var/app'\\''s' && "));
        assert!(posix.contains("PAGER=cat"));
        assert!(posix.contains("GIT_PAGER=cat"));
        assert!(posix.contains("git log -n 5"));

        let ps = compose_command("Get-ChildItem", Some("C:\\work\\a'b"), true, true).unwrap();
        assert!(ps.contains("Set-Location -LiteralPath 'C:\\work\\a''b'"));
        assert!(ps.contains("$env:PAGER='cat'"));

        assert!(compose_command("ls", Some("/tmp\nrm -rf /"), false, false).is_err());
    }

    #[test]
    fn route_host_query_blocks_ambiguous_bare_ip_even_when_only_one_port_is_open() {
        let dir = tempfile::tempdir().unwrap();
        let key = crate::vault::load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
        let mut store = crate::store::HostStore::load(dir.path().join("hosts.json"), key).unwrap();
        let h1 = store
            .save_draft(&json!({
                "alias": "nat-2201", "host": "1.2.3.4", "port": 2201, "username": "root",
                "authType": "password", "secret": "pw"
            }))
            .unwrap();
        let h2 = store
            .save_draft(&json!({
                "alias": "nat-2202", "host": "1.2.3.4", "port": 2202, "username": "root",
                "authType": "password", "secret": "pw"
            }))
            .unwrap();

        // 明确指定端口时归一到唯一 host_id，精准复用对应端口标签
        assert_eq!(resolve_route_host_query(&store, "1.2.3.4:2201").unwrap().as_deref(), Some(h1.id.as_str()));
        assert_eq!(resolve_route_host_query(&store, "1.2.3.4:2202").unwrap().as_deref(), Some(h2.id.as_str()));
        // 只传裸 IP 时在进入标签路由前直接拦截 AMBIGUOUS_HOST，防止误打到已打开的 2201 标签
        let err = resolve_route_host_query(&store, "1.2.3.4").unwrap_err();
        let parsed: Value = serde_json::from_str(&err).unwrap();
        assert_eq!(parsed["code"], "AMBIGUOUS_HOST");
        assert_eq!(parsed["candidates"].as_array().unwrap().len(), 2);
    }
}
