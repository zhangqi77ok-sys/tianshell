use std::collections::HashSet;
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpListener, TcpStream, ToSocketAddrs};
#[cfg(windows)]
use std::path::PathBuf;
use std::time::Duration;
use base64::Engine;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use ssh2::Session;
use thiserror::Error;
#[cfg(windows)]
use uuid::Uuid;
use crate::keys::prepare_private_key;
use crate::store::HostStore;
use crate::types::{AuthType, HostRecord};

#[derive(Debug, Clone)]
pub struct SshTarget {
    pub id: String,
    pub alias: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    pub password: Option<String>,
    pub private_key: Option<String>,
    pub passphrase: Option<String>,
    pub known_fingerprint: Option<String>,
    /// 仅保存密文版本摘要，连接池不持有明文口令。
    pub credential_revision: String,
}

#[derive(Debug, Clone)]
pub struct ExecResult {
    pub exit_code: i32,
    pub stdout: String,
    pub stderr: String,
}

#[derive(Debug, Error)]
pub enum SshError {
    #[error("SSH 连接错误: {0}")]
    Ssh(#[from] ssh2::Error),
    #[error("网络 IO 错误: {0}")]
    Io(#[from] std::io::Error),
    #[error("认证失败: 请检查用户名、密码或私钥")]
    AuthFailed,
    #[error("跳板机链为空")]
    EmptyChain,
    #[error("{0}")]
    HostKey(String),
    #[error("{0}")]
    Message(String),
}

#[cfg(windows)]
struct TempKey(PathBuf);

#[cfg(windows)]
impl Drop for TempKey {
    fn drop(&mut self) {
        if let Ok(meta) = std::fs::metadata(&self.0) {
            if let Ok(mut file) = std::fs::OpenOptions::new().write(true).open(&self.0) {
                let zeros = vec![0u8; meta.len() as usize];
                let _ = file.write_all(&zeros);
                let _ = file.flush();
            }
        }
        let _ = std::fs::remove_file(&self.0);
    }
}

/// 统一主机定位：按 `id` / `alias` → `user@host[:port]` → 唯一 `host[:port]` 匹配，
/// 多台同 IP 返回结构化 `AMBIGUOUS_HOST`，未命中时附带模糊候选返回 `HOST_NOT_FOUND`。
pub fn find_host_record<'a>(hosts: &'a HostStore, query: &str) -> Result<&'a HostRecord, String> {
    let needle = query.trim();
    if needle.is_empty() {
        return Err("请指定主机 id、别名或地址".into());
    }
    let all = hosts.list();
    if let Some(exact) = all
        .iter()
        .find(|h| h.id == needle || h.alias.eq_ignore_ascii_case(needle))
    {
        return Ok(exact);
    }

    let (want_user, want_host, want_port) = parse_host_selector(needle);
    let matched: Vec<&HostRecord> = all
        .iter()
        .filter(|h| {
            h.host.eq_ignore_ascii_case(want_host)
                && want_user.is_none_or(|u| h.username.eq_ignore_ascii_case(u))
                && want_port.is_none_or(|p| h.port == p)
        })
        .collect();
    if matched.len() == 1 {
        return Ok(matched[0]);
    }
    if matched.len() > 1 {
        return Err(format_host_lookup_error(
            "AMBIGUOUS_HOST",
            &format!("地址「{needle}」匹配到 {} 台主机，请指定明确的 alias 或 id。", matched.len()),
            "请从 candidates 中选择目标主机的 alias 或 id 重试。",
            &matched,
        ));
    }

    let lower = needle.to_ascii_lowercase();
    let mut fuzzy: Vec<&HostRecord> = all
        .iter()
        .filter(|h| {
            h.alias.to_ascii_lowercase().contains(&lower)
                || h.host.to_ascii_lowercase().contains(&lower)
                || h.tags.iter().any(|t| t.to_ascii_lowercase().contains(&lower))
                || h.notes
                    .as_deref()
                    .map(|n| n.to_ascii_lowercase().contains(&lower))
                    .unwrap_or(false)
        })
        .take(8)
        .collect();
    let had_fuzzy = !fuzzy.is_empty();
    if !had_fuzzy {
        fuzzy = all.iter().take(8).collect();
    }
    let hint = if had_fuzzy {
        "已列出近似匹配的候选主机，可直接改用其中 alias 重试；若要连接全新服务器且用户提供了凭据，请调用 add_host 加入主机列表。"
    } else if fuzzy.is_empty() {
        "当前主机列表为空；若用户已提供服务器地址与凭据，请直接调用 add_host 添加。"
    } else {
        "未模糊命中，已附带部分已保存主机供核对；若为新服务器且用户已提供凭据，请调用 add_host 添加，或调用 workbench_overview / list_hosts 查看全量列表。"
    };
    Err(format_host_lookup_error(
        "HOST_NOT_FOUND",
        &format!("没有找到主机「{needle}」。"),
        hint,
        &fuzzy,
    ))
}

pub(crate) fn parse_host_selector(raw: &str) -> (Option<&str>, &str, Option<u16>) {
    let (user, host_part) = match raw.split_once('@') {
        Some((u, rest)) if !u.trim().is_empty() && !rest.trim().is_empty() => (Some(u.trim()), rest.trim()),
        _ => (None, raw),
    };
    if let Some(bracketed) = host_part.strip_prefix('[') {
        if let Some((ip, tail)) = bracketed.split_once("]:") {
            if let Ok(port) = tail.parse::<u16>() {
                return (user, ip, Some(port));
            }
        }
        return (user, host_part.trim_matches(|c| c == '[' || c == ']'), None);
    }
    // 仅在单个冒号且后缀为合法端口时拆出 host:port，防止误切纯 IPv6 地址
    if host_part.matches(':').count() == 1 {
        if let Some((h, p)) = host_part.split_once(':') {
            if let Ok(port) = p.parse::<u16>() {
                return (user, h, Some(port));
            }
        }
    }
    (user, host_part, None)
}

fn format_host_lookup_error(code: &str, message: &str, hint: &str, candidates: &[&HostRecord]) -> String {
    let items: Vec<serde_json::Value> = candidates
        .iter()
        .map(|h| {
            serde_json::json!({
                "id": h.id,
                "alias": h.alias,
                "host": h.host,
                "port": h.port,
                "username": h.username,
                "tags": h.tags,
            })
        })
        .collect();
    serde_json::to_string_pretty(&serde_json::json!({
        "code": code,
        "message": message,
        "hint": hint,
        "candidates": items,
    }))
    .unwrap_or_else(|_| format!("{message} {hint}"))
}

pub fn resolve_targets(hosts: &HostStore, query: &str) -> Result<Vec<SshTarget>, String> {
    let target = find_host_record(hosts, query)?.clone();
    let all = hosts.list().to_vec();
    let mut hops = Vec::new();
    let mut current = Some(target);
    let mut guard = 0;
    while let Some(record) = current {
        guard += 1;
        if guard > 16 || hops.iter().any(|hop: &SshTarget| hop.id == record.id) {
            return Err("跳板机引用存在循环依赖，请检查跳板机设置".into());
        }
        hops.insert(0, target_from(hosts, &record)?);
        current = record
            .jump_host_id
            .as_ref()
            .map(|jid| all.iter().find(|h| &h.id == jid).cloned()
                .ok_or("跳板机已不存在，请重新选择跳板机后再连接。"))
            .transpose()?;
    }
    Ok(hops)
}

fn target_from(hosts: &HostStore, record: &HostRecord) -> Result<SshTarget, String> {
    let (password, private_key, passphrase) = match record.auth_type {
        AuthType::Password => {
            let password = if record.secret.is_empty() {
                None
            } else {
                Some(hosts.open_secret(&record.secret).map_err(|err| err.to_string())?)
            };
            (password, None, None)
        }
        AuthType::PrivateKey => {
            if record.secret.is_empty() {
                return Err("这台主机没有保存私钥".into());
            }
            let private_key = hosts.open_secret(&record.secret).map_err(|err| err.to_string())?;
            let passphrase = match &record.passphrase {
                Some(sealed) if !sealed.is_empty() => Some(hosts.open_secret(sealed).map_err(|err| err.to_string())?),
                _ => None,
            };
            (None, Some(private_key), passphrase)
        }
    };
    Ok(SshTarget {
        id: record.id.clone(),
        alias: record.alias.clone(),
        host: record.host.clone(),
        port: record.port,
        username: record.username.clone(),
        password,
        private_key,
        passphrase,
        known_fingerprint: record.fingerprint.clone(),
        credential_revision: crate::util::hex_encode(&Sha256::digest(
            serde_json::to_vec(&(&record.secret, &record.passphrase, &record.auth_type))
                .map_err(|err| err.to_string())?,
        )),
    })
}

fn fingerprint_of(key: &[u8]) -> String {
    let digest = Sha256::digest(key);
    let encoded = base64::engine::general_purpose::STANDARD.encode(digest);
    format!("SHA256:{}", encoded.trim_end_matches('='))
}

fn check_host_key(sess: &Session, known: Option<&str>) -> Result<String, SshError> {
    let Some((key, _)) = sess.host_key() else {
        if known.map(|item| !item.is_empty()).unwrap_or(false) {
            return Err(SshError::HostKey("无法读取主机密钥，已保存的指纹无法核对".into()));
        }
        return Ok(String::new());
    };
    if key.is_empty() {
        return Ok(String::new());
    }
    let fingerprint = fingerprint_of(key);
    if let Some(known) = known {
        if !known.is_empty() && known != fingerprint {
            return Err(SshError::HostKey(format!(
                "主机密钥指纹和上次保存的不一致（{fingerprint}）。如果这台机器换过密钥，请在编辑主机时清除指纹后再连接。"
            )));
        }
    }
    Ok(fingerprint)
}

/// Unix 的 libssh2 支持内存公钥认证，不创建解密后的临时文件。
#[cfg(unix)]
pub(crate) fn authenticate_key(sess: &Session, username: &str, key: &crate::keys::PreparedKey) -> Result<(), SshError> {
    sess.userauth_pubkey_memory(username, None, &key.material, key.passphrase.as_deref())?;
    Ok(())
}

/// Windows 原生加密后端只支持文件接口，创建成功即注册清理，覆盖写入失败路径。
#[cfg(windows)]
fn authenticate_key(sess: &Session, username: &str, key: &crate::keys::PreparedKey) -> Result<(), SshError> {
    let path = std::env::temp_dir().join(format!("ts_{}.key", Uuid::new_v4()));
    let mut file = std::fs::OpenOptions::new().create_new(true).write(true).open(&path)?;
    let guard = TempKey(path);
    file.write_all(key.material.as_bytes())?;
    file.flush()?;
    drop(file);
    sess.userauth_pubkey_file(username, None, &guard.0, key.passphrase.as_deref())?;
    Ok(())
}

fn authenticate_session(sess: &Session, target: &SshTarget) -> Result<(), SshError> {
    if let Some(password) = &target.password {
        sess.userauth_password(&target.username, password)?;
    } else if let Some(private_key) = &target.private_key {
        let prepared = prepare_private_key(private_key, target.passphrase.as_deref()).map_err(SshError::Message)?;
        authenticate_key(sess, &target.username, &prepared)?;
    }
    if !sess.authenticated() {
        return Err(SshError::AuthFailed);
    }
    Ok(())
}

/// 解析 IP 或域名并按超时逐个尝试建立 TCP 连接。
fn connect_tcp_with_timeout(host: &str, port: u16, timeout: Duration) -> Result<TcpStream, std::io::Error> {
    let addrs: Vec<SocketAddr> = (host, port).to_socket_addrs()?.collect();
    if addrs.is_empty() {
        return Err(std::io::Error::new(
            std::io::ErrorKind::AddrNotAvailable,
            format!("无法解析主机地址: {host}:{port}"),
        ));
    }
    let mut last_err = None;
    for addr in addrs {
        match TcpStream::connect_timeout(&addr, timeout) {
            Ok(stream) => return Ok(stream),
            Err(err) => last_err = Some(err),
        }
    }
    Err(last_err.unwrap_or_else(|| std::io::Error::other("TCP 连接失败")))
}

pub fn connect_direct(target: &SshTarget) -> Result<(Session, String), SshError> {
    let tcp = connect_tcp_with_timeout(&target.host, target.port, Duration::from_secs(15))?;
    let _ = tcp.set_nodelay(true);
    let mut sess = Session::new()?;
    sess.set_timeout(15000);
    sess.set_tcp_stream(tcp);
    sess.handshake()?;
    let fingerprint = check_host_key(&sess, target.known_fingerprint.as_deref())?;
    authenticate_session(&sess, target)?;
    sess.set_keepalive(true, 30);
    Ok((sess, fingerprint))
}

pub fn connect_chain(chain: &[SshTarget]) -> Result<(Session, Vec<(String, String)>), SshError> {
    let first = chain.first().ok_or(SshError::EmptyChain)?;
    let (mut current, fingerprint) = connect_direct(first)?;
    let mut learned = vec![(first.id.clone(), fingerprint)];
    if chain.len() == 1 {
        return Ok((current, learned));
    }
    for next in &chain[1..] {
        let (next_sess, next_fp) = connect_through(current, next)?;
        learned.push((next.id.clone(), next_fp));
        current = next_sess;
    }
    Ok((current, learned))
}

fn connect_through(current: Session, next: &SshTarget) -> Result<(Session, String), SshError> {
    let listener = TcpListener::bind("127.0.0.1:0")?;
    let local_port = listener.local_addr()?.port();
    let target_host = next.host.clone();
    let target_port = next.port;
    let channel = current.channel_direct_tcpip(&target_host, target_port, None)?;
    // 单线程持有跳板机 Session 与 Channel，遵守 libssh2 非线程安全约束并周期驱动 keepalive。
    std::thread::spawn(move || jump_forward_loop(current, channel, listener));
    let tcp = TcpStream::connect(("127.0.0.1", local_port))?;
    let _ = tcp.set_nodelay(true);
    let mut next_sess = Session::new()?;
    next_sess.set_timeout(15000);
    next_sess.set_tcp_stream(tcp);
    next_sess.handshake()?;
    let fingerprint = check_host_key(&next_sess, next.known_fingerprint.as_deref())?;
    authenticate_session(&next_sess, next)?;
    next_sess.set_keepalive(true, 30);
    Ok((next_sess, fingerprint))
}

fn accept_with_timeout(listener: &TcpListener, timeout: Duration) -> Option<TcpStream> {
    let _ = listener.set_nonblocking(true);
    let deadline = std::time::Instant::now() + timeout;
    loop {
        match listener.accept() {
            Ok((stream, _)) => return Some(stream),
            Err(err) if err.kind() == std::io::ErrorKind::WouldBlock => {
                if std::time::Instant::now() >= deadline {
                    return None;
                }
                std::thread::sleep(Duration::from_millis(5));
            }
            Err(_) => return None,
        }
    }
}

fn jump_forward_loop(session: Session, mut channel: ssh2::Channel, listener: TcpListener) {
    let Some(mut client) = accept_with_timeout(&listener, Duration::from_secs(15)) else {
        return;
    };
    let _ = client.set_nodelay(true);
    let _ = client.set_nonblocking(true);
    session.set_blocking(false);
    let mut buf = [0u8; 16_384];
    let mut last_ka = std::time::Instant::now();
    loop {
        let mut active = false;
        match client.read(&mut buf) {
            Ok(0) => break,
            Ok(n) if write_all_retry(&mut channel, &buf[..n]) => active = true,
            Ok(_) => break,
            Err(err) if is_retry_io(&err) => {}
            Err(_) => break,
        }
        match channel.read(&mut buf) {
            Ok(0) => break,
            Ok(n) if write_all_retry(&mut client, &buf[..n]) => active = true,
            Ok(_) => break,
            Err(err) if is_retry_io(&err) => {}
            Err(_) => break,
        }
        if last_ka.elapsed() >= Duration::from_secs(20) {
            let _ = session.keepalive_send();
            last_ka = std::time::Instant::now();
        }
        if !active {
            if channel.eof() {
                break;
            }
            std::thread::sleep(Duration::from_millis(2));
        }
    }
    session.set_blocking(true);
    let _ = channel.close();
}

fn is_retry_io(err: &std::io::Error) -> bool {
    matches!(
        err.kind(),
        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut | std::io::ErrorKind::Interrupted
    )
}

fn write_all_retry(writer: &mut impl Write, data: &[u8]) -> bool {
    let mut offset = 0;
    let deadline = std::time::Instant::now() + Duration::from_secs(10);
    while offset < data.len() {
        match writer.write(&data[offset..]) {
            Ok(0) => return false,
            Ok(n) => offset += n,
            Err(err) if is_retry_io(&err) => {
                if std::time::Instant::now() >= deadline {
                    return false;
                }
                std::thread::sleep(Duration::from_millis(1));
            }
            Err(_) => return false,
        }
    }
    true
}

fn read_nonblocking_once(reader: &mut impl Read, out: &mut Vec<u8>, chunk: &mut [u8]) -> Result<bool, std::io::Error> {
    match reader.read(chunk) {
        Ok(0) => Ok(false),
        Ok(n) => {
            out.extend_from_slice(&chunk[..n]);
            Ok(true)
        }
        Err(err) if is_retry_io(&err) => Ok(false),
        Err(err) => Err(err),
    }
}

/// 非阻塞并发 drain stdout 与 stderr，防止大量 stderr 填满 SSH 窗口导致经典双流互锁。
pub fn exec_command(sess: &Session, command: &str) -> Result<ExecResult, SshError> {
    let was_blocking = sess.is_blocking();
    let result = exec_bounded(sess, command);
    sess.set_blocking(was_blocking);
    result
}

/// 连接超时只作用于单次阻塞调用，读取循环还需独立的总预算。
fn exec_bounded(sess: &Session, command: &str) -> Result<ExecResult, SshError> {
    const MAX_OUTPUT_BYTES: usize = 8 * 1024 * 1024;
    let timeout = match sess.timeout() { 0 => 30_000, ms => ms };
    let deadline = std::time::Instant::now() + Duration::from_millis(u64::from(timeout));
    sess.set_blocking(true);
    let mut channel = sess.channel_session()?;
    channel.exec(command)?;
    sess.set_blocking(false);

    let mut stdout_buf = Vec::new();
    let mut stderr_buf = Vec::new();
    let mut chunk = [0u8; 8192];
    let drain_res: Result<(), std::io::Error> = loop {
        if std::time::Instant::now() >= deadline {
            break Err(std::io::Error::new(std::io::ErrorKind::TimedOut, "执行超时 (timeout)，请先核对远端状态。"));
        }
        if stdout_buf.len() + stderr_buf.len() > MAX_OUTPUT_BYTES {
            break Err(std::io::Error::other("命令输出超过 8 MiB，请缩小输出范围并先核对执行状态。"));
        }
        let got_out = match read_nonblocking_once(&mut channel, &mut stdout_buf, &mut chunk) {
            Ok(v) => v,
            Err(e) => break Err(e),
        };
        let got_err = match read_nonblocking_once(&mut channel.stderr(), &mut stderr_buf, &mut chunk) {
            Ok(v) => v,
            Err(e) => break Err(e),
        };
        if !got_out && !got_err {
            if channel.eof() {
                break Ok(());
            }
            std::thread::sleep(Duration::from_millis(5));
        }
    };
    sess.set_blocking(true);
    if let Err(err) = drain_res {
        return Err(err.into());
    }
    channel.wait_close()?;
    let exit_code = channel.exit_status()?;
    Ok(ExecResult {
        exit_code,
        stdout: String::from_utf8_lossy(&stdout_buf).into_owned(),
        stderr: String::from_utf8_lossy(&stderr_buf).into_owned(),
    })
}

/// 截断过长输出时保留前 25% 头部与后 75% 尾部（保留最关键的末尾报错堆栈与摘要）。
/// 以原始字节读取 exec 输出，供目录流式枚举等需要保留 NUL 分隔与任意 UTF-8 字节的场景使用。
/// 走与普通 exec 相同的非阻塞双流排空与总时限，但不在热路径做 String 转换。
fn drain_nonblocking_available(
    reader: &mut impl Read,
    out: &mut Vec<u8>,
    chunk: &mut [u8],
    max_bytes: usize,
) -> Result<bool, std::io::Error> {
    let mut got = false;
    loop {
        match reader.read(chunk) {
            Ok(0) => break,
            Ok(n) => {
                got = true;
                out.extend_from_slice(&chunk[..n]);
                if out.len() > max_bytes {
                    return Err(std::io::Error::other("目录枚举输出超过大小上限"));
                }
            }
            Err(err) if is_retry_io(&err) => break,
            Err(err) => return Err(err),
        }
    }
    Ok(got)
}

/// 读取 exec 的原始字节输出：只用于目录枚举等二进制/大输出场景。
/// 每次唤醒尽量把 SSH 窗口内可读数据一次排空，减少非阻塞轮询的休眠次数。
pub(crate) fn exec_command_bytes(
    sess: &Session,
    command: &str,
    max_bytes: usize,
) -> Result<(i32, Vec<u8>, String), SshError> {
    let was_blocking = sess.is_blocking();
    let result = (|| -> Result<(i32, Vec<u8>, String), SshError> {
        let timeout = match sess.timeout() {
            0 => 30_000,
            ms => ms,
        };
        let deadline = std::time::Instant::now() + Duration::from_millis(u64::from(timeout));
        sess.set_blocking(true);
        let mut channel = sess.channel_session()?;
        channel.exec(command)?;
        sess.set_blocking(false);
        let mut stdout = Vec::new();
        let mut stderr = Vec::new();
        let mut chunk = vec![0u8; 64 * 1024];
        let mut err_channel = channel.stderr();
        let drain_res: Result<(), std::io::Error> = loop {
            if std::time::Instant::now() >= deadline {
                break Err(std::io::Error::new(
                    std::io::ErrorKind::TimedOut,
                    "目录枚举命令执行超时 (timeout)",
                ));
            }
            let got_out = drain_nonblocking_available(&mut channel, &mut stdout, &mut chunk, max_bytes)?;
            let got_err =
                drain_nonblocking_available(&mut err_channel, &mut stderr, &mut chunk, 1024 * 1024)?;
            if got_out || got_err {
                continue;
            }
            if channel.eof() {
                break Ok(());
            }
            std::thread::sleep(Duration::from_millis(1));
        };
        sess.set_blocking(true);
        if let Err(err) = drain_res {
            return Err(err.into());
        }
        channel.wait_close()?;
        let exit_code = channel.exit_status()?;
        Ok((exit_code, stdout, String::from_utf8_lossy(&stderr).into_owned()))
    })();
    sess.set_blocking(was_blocking);
    result
}

pub fn truncate_output(text: String, max_chars: usize) -> (String, bool) {
    let total = text.chars().count();
    if total <= max_chars {
        return (text, false);
    }
    let head_len = max_chars / 4;
    let tail_len = max_chars.saturating_sub(head_len);
    let head: String = text.chars().take(head_len).collect();
    let tail: String = text.chars().skip(total.saturating_sub(tail_len)).collect();
    let omitted = total.saturating_sub(head_len + tail_len);
    (format!("{head}\n…（已省略中间 {omitted} 字符）…\n{tail}"), true)
}

/// 一次性探测远端主机基础环境画像的只读 POSIX 脚本。
pub const HOST_PROBE_COMMAND: &str = "\
echo __HOSTNAME__; hostname 2>/dev/null || uname -n; \
echo __OS__; (grep -m1 '^PRETTY_NAME=' /etc/os-release 2>/dev/null | cut -d= -f2- | tr -d '\"') || uname -s; \
echo __KERNEL__; uname -r 2>/dev/null || true; \
echo __ARCH__; uname -m 2>/dev/null || true; \
echo __SHELL__; printf '%s\\n' \"${SHELL:-/bin/sh}\"; \
echo __USER__; id -un 2>/dev/null || whoami 2>/dev/null || true; \
echo __HOME__; printf '%s\\n' \"${HOME:-}\"; \
echo __PKG__; for p in apt-get dnf yum apk pacman zypper brew; do command -v $p >/dev/null 2>&1 && { echo $p; break; }; done; \
echo __TOOLS__; for t in docker podman systemctl nginx git rg jq curl python3 node java go cargo tmux kubectl ss lsof; do command -v $t >/dev/null 2>&1 && printf '%s ' $t; done; echo ''; \
echo __CPU__; nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null || true; \
echo __MEM__; awk '/^MemTotal:/ {printf \"%d\\n\", $2/1024}' /proc/meminfo 2>/dev/null || true; \
echo __DISK__; df -P / 2>/dev/null | awk 'NR==2 {print $5}' || true";

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HostProfile {
    pub hostname: String,
    pub os: String,
    pub kernel: String,
    pub arch: String,
    pub shell: String,
    pub user: String,
    pub home: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pkg_manager: Option<String>,
    pub tools: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cpu_cores: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub mem_total_mb: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub root_disk_use: Option<String>,
}

/// 解析 `HOST_PROBE_COMMAND` 输出为结构化主机环境画像。
pub fn parse_host_probe_output(raw: &str) -> HostProfile {
    let mut profile = HostProfile::default();
    let mut section = "";
    for line in raw.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("__") && trimmed.ends_with("__") {
            section = trimmed;
            continue;
        }
        if trimmed.is_empty() {
            continue;
        }
        apply_probe_section(&mut profile, section, trimmed);
    }
    profile
}

fn apply_probe_section(profile: &mut HostProfile, section: &str, value: &str) {
    match section {
        "__HOSTNAME__" if profile.hostname.is_empty() => profile.hostname = value.to_string(),
        "__OS__" if profile.os.is_empty() => profile.os = value.to_string(),
        "__KERNEL__" if profile.kernel.is_empty() => profile.kernel = value.to_string(),
        "__ARCH__" if profile.arch.is_empty() => profile.arch = value.to_string(),
        "__SHELL__" if profile.shell.is_empty() => profile.shell = value.to_string(),
        "__USER__" if profile.user.is_empty() => profile.user = value.to_string(),
        "__HOME__" if profile.home.is_empty() => profile.home = value.to_string(),
        "__PKG__" if profile.pkg_manager.is_none() => profile.pkg_manager = Some(value.to_string()),
        "__TOOLS__" => {
            for tool in value.split_whitespace() {
                if !profile.tools.iter().any(|t| t == tool) {
                    profile.tools.push(tool.to_string());
                }
            }
        }
        "__CPU__" if profile.cpu_cores.is_none() => profile.cpu_cores = value.parse::<u32>().ok(),
        "__MEM__" if profile.mem_total_mb.is_none() => profile.mem_total_mb = value.parse::<u64>().ok(),
        "__DISK__" if profile.root_disk_use.is_none() => profile.root_disk_use = Some(value.to_string()),
        _ => {}
    }
}

/// 按主机列表、分组名/ID 或标签筛选批量执行目标，强制去重、上限控制且不允许无范围全库扫射。
pub fn select_batch_hosts(
    store: &HostStore,
    hosts: &[String],
    group: Option<&str>,
    tag: Option<&str>,
    max_hosts: usize,
) -> Result<Vec<HostRecord>, String> {
    let group_q = group.map(str::trim).filter(|s| !s.is_empty());
    let tag_q = tag.map(str::trim).filter(|s| !s.is_empty());
    if hosts.is_empty() && group_q.is_none() && tag_q.is_none() {
        return Err("必须至少指定 hosts、group 或 tag 之一，禁止无范围批量执行".into());
    }
    let mut seen = HashSet::new();
    let mut picked = Vec::new();
    for query in hosts {
        let q = query.trim();
        let rec = store
            .list()
            .iter()
            .find(|h| h.id == q || h.alias.eq_ignore_ascii_case(q))
            .ok_or_else(|| format!("未找到主机「{q}」"))?;
        if seen.insert(rec.id.clone()) {
            picked.push(rec.clone());
        }
    }
    if let Some(gq) = group_q {
        let group = store.resolve_group(gq).map_err(|err| err.to_string())?
            .ok_or_else(|| format!("未找到分组「{gq}」，请刷新分组列表后重试。"))?;
        for rec in store.list() {
            let matched = rec.group_id.as_ref() == Some(&group.id);
            if matched && seen.insert(rec.id.clone()) {
                picked.push(rec.clone());
            }
        }
    }
    if let Some(tq) = tag_q {
        for rec in store.list() {
            if rec.tags.iter().any(|t| t.eq_ignore_ascii_case(tq)) && seen.insert(rec.id.clone()) {
                picked.push(rec.clone());
            }
        }
    }
    if picked.is_empty() {
        return Err("没有匹配任何目标主机".into());
    }
    if picked.len() > max_hosts {
        return Err(format!("命中主机数（{}）超过单次批量上限（{max_hosts}），请缩小范围", picked.len()));
    }
    Ok(picked)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn connect_direct_resolves_hostname_beyond_literal_ip() {
        // 未修复前，connect_direct 直接对 "localhost:1" 调用 SocketAddr::parse 必然报 InvalidInput。
        let target = SshTarget {
            id: "t1".into(),
            alias: "local".into(),
            host: "localhost".into(),
            port: 1,
            username: "root".into(),
            password: None,
            private_key: None,
            passphrase: None,
            known_fingerprint: None,
            credential_revision: String::new(),
        };
        let Err(err) = connect_direct(&target) else {
            panic!("connecting to closed port 1 should fail");
        };
        let msg = err.to_string();
        assert!(
            !msg.contains("invalid socket address"),
            "hostname must be DNS-resolved instead of failing SocketAddr::parse: {msg}"
        );
    }

    #[test]
    fn truncate_output_keeps_head_and_tail_error_context() {
        let body = format!("HEAD_START\n{}\nTAIL_FATAL_ERROR", "x".repeat(500));
        let (out, truncated) = truncate_output(body, 120);
        assert!(truncated);
        assert!(out.contains("HEAD_START"), "must keep head: {out}");
        assert!(out.contains("TAIL_FATAL_ERROR"), "must keep tail error: {out}");
    }

    #[test]
    fn parse_host_probe_output_extracts_os_tools_and_capacity() {
        let sample = "\
__HOSTNAME__
prod-web-01
__OS__
Ubuntu 24.04.1 LTS
__KERNEL__
6.8.0-45-generic
__ARCH__
x86_64
__SHELL__
/bin/bash
__USER__
ops
__HOME__
/home/ops
__PKG__
apt-get
__TOOLS__
docker git rg nginx curl python3
__CPU__
8
__MEM__
16384
__DISK__
42%
";
        let profile = parse_host_probe_output(sample);
        assert_eq!(profile.hostname, "prod-web-01");
        assert_eq!(profile.os, "Ubuntu 24.04.1 LTS");
        assert_eq!(profile.kernel, "6.8.0-45-generic");
        assert_eq!(profile.pkg_manager.as_deref(), Some("apt-get"));
        assert_eq!(profile.cpu_cores, Some(8));
        assert_eq!(profile.mem_total_mb, Some(16384));
        assert_eq!(profile.root_disk_use.as_deref(), Some("42%"));
        assert!(profile.tools.contains(&"docker".to_string()));
        assert!(profile.tools.contains(&"rg".to_string()));
    }

    #[test]
    fn select_batch_hosts_filters_deduplicates_and_requires_scope() {
        let dir = tempfile::tempdir().unwrap();
        let key = crate::vault::load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
        let mut store = HostStore::load(dir.path().join("hosts.json"), key).unwrap();
        let group = store.save_group("WebCluster", None).unwrap();
        store
            .save_draft(&serde_json::json!({
                "alias": "web-1", "host": "10.0.1.1", "username": "ops",
                "authType": "password", "secret": "pw",
                "groupId": group.id, "tags": ["prod", "nginx"]
            }))
            .unwrap();
        store
            .save_draft(&serde_json::json!({
                "alias": "web-2", "host": "10.0.1.2", "username": "ops",
                "authType": "password", "secret": "pw",
                "groupId": group.id, "tags": ["prod", "ai:deny"]
            }))
            .unwrap();
        // 空选择器必须拒绝，防止误扫全库
        assert!(select_batch_hosts(&store, &[], None, None, 32).is_err());
        // 同时传 hosts + group 自动去重
        let picked = select_batch_hosts(&store, &["web-1".into()], Some("webcluster"), None, 32).unwrap();
        assert_eq!(picked.len(), 2);
        // 按标签筛选
        let by_tag = select_batch_hosts(&store, &[], None, Some("NGINX"), 32).unwrap();
        assert_eq!(by_tag.len(), 1);
        assert_eq!(by_tag[0].alias, "web-1");
        // 同名子组不能扩大批量命令范围，精确 ID 仍可用。
        let parent = store.save_group("other", None).unwrap();
        store.save_group("WebCluster", Some(parent.id)).unwrap();
        assert!(select_batch_hosts(&store, &[], Some("webcluster"), None, 32).is_err());
        assert_eq!(select_batch_hosts(&store, &[], Some(&group.id), None, 32).unwrap().len(), 2);
        // 指定不存在的主机必须报错
        assert!(select_batch_hosts(&store, &["ghost".into()], None, None, 32).is_err());
    }

    #[test]
    fn find_host_record_resolves_unique_ip_and_returns_structured_fuzzy_or_ambiguous_errors() {
        let dir = tempfile::tempdir().unwrap();
        let key = crate::vault::load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
        let mut store = HostStore::load(dir.path().join("hosts.json"), key).unwrap();
        store
            .save_draft(&serde_json::json!({
                "alias": "GCP-practice", "host": "136.66.47.237", "port": 22, "username": "deploy",
                "authType": "password", "secret": "pw", "tags": ["gcp"]
            }))
            .unwrap();
        store
            .save_draft(&serde_json::json!({
                "alias": "shared-root", "host": "10.0.0.5", "port": 22, "username": "root",
                "authType": "password", "secret": "pw"
            }))
            .unwrap();
        store
            .save_draft(&serde_json::json!({
                "alias": "shared-ops", "host": "10.0.0.5", "port": 22, "username": "ops",
                "authType": "password", "secret": "pw"
            }))
            .unwrap();

        // 按唯一 IP / host:port / user@host 直接命中
        assert_eq!(find_host_record(&store, "136.66.47.237").unwrap().alias, "GCP-practice");
        assert_eq!(find_host_record(&store, "136.66.47.237:22").unwrap().alias, "GCP-practice");
        assert_eq!(find_host_record(&store, "ops@10.0.0.5").unwrap().alias, "shared-ops");

        // 同 IP 多账号返回 AMBIGUOUS_HOST 结构化候选
        let amb = find_host_record(&store, "10.0.0.5").unwrap_err();
        let amb_val: serde_json::Value = serde_json::from_str(&amb).unwrap();
        assert_eq!(amb_val["code"], "AMBIGUOUS_HOST");
        assert_eq!(amb_val["candidates"].as_array().unwrap().len(), 2);

        // 口语模糊未精确命中时返回 HOST_NOT_FOUND + 近似候选 GCP-practice
        let nf = find_host_record(&store, "gcp").unwrap_err();
        let nf_val: serde_json::Value = serde_json::from_str(&nf).unwrap();
        assert_eq!(nf_val["code"], "HOST_NOT_FOUND");
        assert_eq!(nf_val["candidates"][0]["alias"], "GCP-practice");
        assert!(nf_val["hint"].as_str().unwrap().contains("add_host"));
    }
}

#[test]
fn failed_exec_restores_session_mode() {
    let session = Session::new().unwrap();
    session.set_blocking(false);
    assert!(exec_command(&session, "pwd").is_err());
    assert!(!session.is_blocking());
}
