use super::{lock, tool_text, McpHandler};
use crate::hands::shell_quote;
use crate::ssh::{find_host_record, resolve_targets};
use crate::store::HostStore;
use crate::types::{AuthType, HostRecord};
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::time::{Duration, Instant};

const MAX_OUTPUT: usize = 512 * 1024;
const LIMIT: Duration = Duration::from_secs(60);
const AUTH_FAILED: &str = "提权未通过，请核对 sudo 账号、密码和服务器授权。未自动重试。";

impl McpHandler {
    /// 仅允许使用桌面工作台的实时授权，避免独立进程沿用撤销前的记录。
    fn credential_host<'a>(&self, hosts: &'a HostStore, args: &Value) -> Result<&'a HostRecord, String> {
        if self.terminals.is_none() {
            return Err("请启动桌面工作台，并通过 MCP 地址或 --attach 使用实时授权。".into());
        }
        let query = args["host"].as_str().ok_or("请指定一台主机。")?;
        let host = find_host_record(hosts, query)?;
        if host.tags.iter().any(|t| matches!(t.to_ascii_lowercase().as_str(), "ai:readonly" | "ai:deny")) {
            return Err("这台主机限制了 AI 操作，请检查主机标签。".into());
        }
        Ok(host)
    }

    /// 只在独立工具中返回已授权的一台主机的密码，私钥和私钥口令始终排除。
    pub(super) fn read_credentials(&self, args: &Value) -> Result<Value, String> {
        let hosts = lock(&self.hosts);
        let host = self.credential_host(&hosts, args)?;
        if !host.sudo.allow_credential_read {
            return Err("这台主机未授权明文读取。执行提权命令请优先使用 sudo_run。".into());
        }
        let login = login_password(&hosts, host)?;
        let sudo = open_password(&hosts, host.sudo.sudo_password.as_deref())?;
        Ok(tool_text(json!({
            "username": host.username, "password": login,
            "sudoUsername": host.sudo.sudo_username.as_ref().unwrap_or(&host.username),
            "sudoPassword": sudo.as_ref().or(login.as_ref())
        }).to_string(), false))
    }

    /// 将凭据和目标绑定到同一份记录，不向用户的活动终端写入任何密码。
    pub(super) fn sudo_run(&self, args: &Value) -> Result<Value, String> {
        let command = args["command"].as_str().filter(|s| !s.trim().is_empty() && !s.contains('\0'))
            .ok_or("请输入需要提权的命令，命令中不能包含空字符。")?;
        let (chain, account, password) = {
            let hosts = lock(&self.hosts);
            let host = self.credential_host(&hosts, args)?;
            if !host.sudo.auto_sudo {
                return Err("这台主机已关闭自动提权，请在主机设置中检查授权。".into());
            }
            let chain = resolve_targets(&hosts, args["host"].as_str().unwrap())?;
            let account = host.sudo.sudo_username.clone().filter(|u| u != &host.username);
            let password = match host.sudo.sudo_password.as_deref() {
                Some(sealed) => open_password(&hosts, Some(sealed))?,
                None => chain.last().and_then(|t| t.password.clone()),
            };
            (chain, account, password)
        };
        // 独立通道仅执行一次，网络异常后不能自动重放有副作用的命令。
        let key = super::pool_key_for_chain(&chain);
        let session = match self.ssh_pool.checkout(&key) {
            Some(s) if s.authenticated() => s,
            _ => self.connect_resolved(&chain)?,
        };
        let previous_timeout = session.timeout();
        let result = execute(&session, Request { command, account: account.as_deref(), password: password.as_deref() })?;
        session.set_timeout(previous_timeout);
        self.ssh_pool.checkin(key, session);
        Ok(result)
    }
}

/// 私钥认证没有可复用的登录密码。
fn login_password(store: &HostStore, host: &HostRecord) -> Result<Option<String>, String> {
    open_password(store, (host.auth_type == AuthType::Password).then_some(host.secret.as_str()))
}

/// 解密失败时停止，不回退到另一份密码。
fn open_password(store: &HostStore, sealed: Option<&str>) -> Result<Option<String>, String> {
    sealed.filter(|s| !s.is_empty()).map(|s| store.open_secret(s)
        .map_err(|_| "无法解密主机密码，请重新保存凭据。".to_string())).transpose()
}

struct Request<'a> {
    command: &'a str,
    account: Option<&'a str>,
    password: Option<&'a str>,
}

struct Prompts {
    sudo: String,
    ready: String,
    expect_su: bool,
    sent_sudo: bool,
}

impl Prompts {
    /// 随机标记分隔认证和命令输出，普通输出即使伪装成提示也不能索取密码。
    fn new(switch: bool) -> Self {
        let nonce = uuid::Uuid::new_v4();
        Self { sudo: format!("TS-SUDO-{nonce}"), ready: format!("TS-READY-{nonce}"),
            expect_su: switch, sent_sudo: false }
    }

    /// 不分配终端，密码仅通过 SSH 标准输入传输，命令不能读取认证输入。
    fn script(&self, req: &Request<'_>) -> String {
        let inner = format!("printf %s {}; exec /bin/sh -c {} </dev/null", self.ready, shell_quote(req.command));
        let sudo = format!("exec /usr/bin/sudo -S -p {} -- /bin/sh -c {}", self.sudo, shell_quote(&inner));
        match req.account {
            Some(user) => format!("LC_ALL=C exec /bin/su -c {} -- {}", shell_quote(&sudo), shell_quote(user)),
            None => sudo,
        }
    }

    /// su 和 sudo 各只回应一次，错误后不反复尝试。
    fn needs_password(&mut self, data: &[u8]) -> Result<bool, String> {
        if data.ends_with(self.sudo.as_bytes()) {
            if self.sent_sudo { return Err(AUTH_FAILED.into()); }
            self.sent_sudo = true;
            self.expect_su = false;
            return Ok(true);
        }
        if self.expect_su && data == b"Password: " {
            self.expect_su = false;
            return Ok(true);
        }
        Ok(false)
    }
}

/// 合并两个输出流以避免某一路缓冲区填满造成死锁。
fn execute(session: &ssh2::Session, req: Request<'_>) -> Result<Value, String> {
    // 连接阶段的 15 秒超时不能截断没有输出的正常提权命令。
    session.set_timeout(LIMIT.as_millis() as u32);
    let mut prompts = Prompts::new(req.account.is_some());
    let mut channel = session.channel_session().map_err(ssh_error)?;
    channel.handle_extended_data(ssh2::ExtendedData::Merge).map_err(ssh_error)?;
    channel.exec(&prompts.script(&req)).map_err(ssh_error)?;
    let output = collect(&mut channel, &mut prompts, req.password)?;
    channel.wait_close().map_err(ssh_error)?;
    let exit = channel.exit_status().map_err(ssh_error)?;
    Ok(tool_text(json!({"exitCode":exit, "output":output}).to_string(), exit != 0))
}

/// 认证阶段不公开远端回显，成功后只返回命令结果。
fn collect(channel: &mut ssh2::Channel, prompts: &mut Prompts, password: Option<&str>) -> Result<String, String> {
    let start = Instant::now();
    let mut data = Vec::new();
    let mut chunk = [0u8; 8192];
    let mut ready = false;
    loop {
        if start.elapsed() > LIMIT || data.len() > MAX_OUTPUT {
            return Err("提权命令超时或输出过多，请先核对执行状态再缩小操作范围。".into());
        }
        let n = channel.read(&mut chunk).map_err(ssh_error)?;
        if n == 0 { break; }
        let offset = data.len().saturating_sub(prompts.ready.len());
        data.extend_from_slice(&chunk[..n]);
        if ready { continue; }
        let marker = prompts.ready.as_bytes();
        if let Some(pos) = data[offset..].windows(marker.len()).position(|w| w == marker) {
            data.drain(..offset + pos + marker.len());
            ready = true;
            if !channel.eof() { channel.send_eof().map_err(ssh_error)?; }
        } else if prompts.needs_password(&data)? {
            let pw = password.filter(|p| !p.is_empty() && !p.contains(['\r','\n','\0']))
                .ok_or("没有可用密码，请在主机设置中填写 sudo 密码。")?;
            channel.write_all(pw.as_bytes()).map_err(ssh_error)?;
            channel.write_all(b"\n").map_err(ssh_error)?;
            data.clear();
        }
    }
    if !ready { return Err(AUTH_FAILED.into()); }
    Ok(String::from_utf8_lossy(&data).into_owned())
}

/// 连接异常时提示用户核实命令是否已经执行。
fn ssh_error(error: impl std::fmt::Display) -> String {
    format!("提权通道中断，请检查连接并核对命令是否执行。详情：{error}")
}

#[test]
fn sudo_session_timeout_covers_silent_commands() {
    let session = ssh2::Session::new().unwrap();
    session.set_timeout(15_000);
    let _ = execute(&session, Request { command: "true", account: None, password: None });
    assert_eq!(session.timeout(), LIMIT.as_millis() as u32);
}

#[test]
fn prompts_only_answer_expected_challenges_once() {
    let mut p = Prompts::new(true);
    assert!(!p.needs_password(b"prompt Password: ").unwrap());
    assert!(p.needs_password(b"Password: ").unwrap());
    assert!(!p.needs_password(b"Password: ").unwrap());
    let marker = p.sudo.clone();
    assert!(p.needs_password(marker.as_bytes()).unwrap());
    assert!(p.needs_password(marker.as_bytes()).is_err());
    let req = Request { command: "printf '%s' 'ok'", account: Some("ops"), password: Some("not-in-argv") };
    assert!(!p.script(&req).contains("not-in-argv"));
}
