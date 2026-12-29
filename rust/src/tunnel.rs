use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::Duration;
use serde::Serialize;
use serde_json::{json, Value};
use ssh2::{Channel, Session};
use uuid::Uuid;
use crate::ssh::{connect_chain, SshTarget};
use crate::util::lock;
use crate::types::TunnelRule;
use crate::util::iso_now;

const MAX_EPHEMERAL_TUNNELS: usize = 16;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EphemeralTunnelInfo {
    pub id: String,
    pub host_id: String,
    pub alias: String,
    pub local_host: String,
    pub local_port: u16,
    pub remote_host: String,
    pub remote_port: u16,
    pub active: bool,
    pub connections: usize,
    pub created_at: String,
}

pub struct EphemeralTunnelRequest<'a> {
    pub host_id: &'a str,
    pub alias: &'a str,
    pub remote_host: &'a str,
    pub remote_port: u16,
    pub local_port: u16,
}

/// 构造临时本地端口转发规则（强制绑定 127.0.0.1，不写入持久化 tunnels.json）。
pub fn build_ephemeral_rule(
    host_id: &str,
    remote_host: &str,
    remote_port: u16,
    local_port: u16,
) -> Result<TunnelRule, String> {
    let target = remote_host.trim();
    if target.is_empty() || target.contains('\0') || target.chars().any(char::is_whitespace) {
        return Err("无效的 remote_host".into());
    }
    if remote_port == 0 {
        return Err("remote_port 必须在 1..=65535 之间".into());
    }
    Ok(TunnelRule {
        id: format!("eph-{}", Uuid::new_v4().simple()),
        name: format!("ephemeral-{target}:{remote_port}"),
        host_id: host_id.to_string(),
        mode: "local".into(),
        local_host: "127.0.0.1".into(),
        local_port,
        remote_host: Some(target.to_string()),
        remote_port: Some(remote_port),
    })
}

struct ActiveTunnel {
    port: u16,
    conns: Arc<AtomicUsize>,
    stop: Arc<AtomicBool>,
    join: Option<JoinHandle<()>>,
}

pub struct TunnelManager {
    active: Mutex<HashMap<String, ActiveTunnel>>,
    errors: Mutex<HashMap<String, String>>,
    ephemeral: Mutex<HashMap<String, EphemeralTunnelInfo>>,
}

impl TunnelManager {
    pub fn new() -> Self {
        Self {
            active: Mutex::new(HashMap::new()),
            errors: Mutex::new(HashMap::new()),
            ephemeral: Mutex::new(HashMap::new()),
        }
    }

    pub fn start(&self, rule: &TunnelRule, chain: &[SshTarget]) -> Result<u16, String> {
        self.stop(&rule.id);
        lock(&self.errors).remove(&rule.id);
        let listener = if rule.mode == "remote" {
            None
        } else {
            let bound = TcpListener::bind((rule.local_host.as_str(), rule.local_port))
                .map_err(|err| format!("无法监听 {}:{}: {err}", rule.local_host, rule.local_port))?;
            let _ = bound.set_nonblocking(true);
            Some(bound)
        };
        let (session, _) = connect_chain(chain).map_err(|err| {
            let message = err.to_string();
            lock(&self.errors).insert(rule.id.clone(), message.clone());
            message
        })?;
        let stop = Arc::new(AtomicBool::new(false));
        let conns = Arc::new(AtomicUsize::new(0));
        let (tx, rx) = mpsc::channel();
        let mode = rule.mode.clone();
        let local_host = rule.local_host.clone();
        let local_port = rule.local_port;
        let remote_host = rule.remote_host.clone().unwrap_or_else(|| "127.0.0.1".into());
        let remote_port = rule.remote_port.unwrap_or(80);
        let stop_thread = stop.clone();
        let conns_thread = conns.clone();
        let join = thread::spawn(move || {
            if mode == "remote" {
                remote_loop(session, local_host, local_port, remote_host, remote_port, stop_thread, conns_thread, tx);
            } else if let Some(listener) = listener {
                local_loop(
                    session,
                    listener,
                    mode == "socks5",
                    remote_host,
                    remote_port,
                    stop_thread,
                    conns_thread,
                    tx,
                );
            } else {
                let _ = tx.send(Err("没有监听套接字".into()));
            }
        });
        let port = match rx.recv_timeout(Duration::from_secs(20)) {
            Ok(Ok(port)) => port,
            Ok(Err(err)) => {
                stop.store(true, Ordering::Relaxed);
                let _ = join.join();
                lock(&self.errors).insert(rule.id.clone(), err.clone());
                return Err(err);
            }
            Err(_) => {
                stop.store(true, Ordering::Relaxed);
                let _ = join.join();
                let err = "隧道启动超时".to_string();
                lock(&self.errors).insert(rule.id.clone(), err.clone());
                return Err(err);
            }
        };
        lock(&self.active).insert(
            rule.id.clone(),
            ActiveTunnel {
                port,
                conns,
                stop,
                join: Some(join),
            },
        );
        Ok(port)
    }

    pub fn stop(&self, id: &str) -> bool {
        let active = lock(&self.active).remove(id);
        if let Some(mut active) = active {
            active.stop.store(true, Ordering::Relaxed);
            if let Some(join) = active.join.take() {
                let _ = join.join();
            }
            return true;
        }
        false
    }

    pub fn stop_all(&self) {
        let ids: Vec<String> = lock(&self.active).keys().cloned().collect();
        for id in ids {
            self.stop(&id);
        }
        lock(&self.ephemeral).clear();
    }

    /// 启动一条不落盘的临时本地转发隧道（默认 127.0.0.1:0 由系统自动分配空闲端口），进程退出时自动关闭。
    pub fn start_ephemeral(
        &self,
        req: &EphemeralTunnelRequest<'_>,
        chain: &[SshTarget],
    ) -> Result<EphemeralTunnelInfo, String> {
        self.reap_finished();
        if lock(&self.ephemeral).len() >= MAX_EPHEMERAL_TUNNELS {
            return Err(format!(
                "活跃临时隧道数量已达上限（{MAX_EPHEMERAL_TUNNELS}），请先调用 close_ephemeral_tunnel 释放"
            ));
        }
        let rule = build_ephemeral_rule(req.host_id, req.remote_host, req.remote_port, req.local_port)?;
        let bound_port = self.start(&rule, chain)?;
        let info = EphemeralTunnelInfo {
            id: rule.id.clone(),
            host_id: req.host_id.to_string(),
            alias: req.alias.to_string(),
            local_host: rule.local_host,
            local_port: bound_port,
            remote_host: rule.remote_host.unwrap_or_else(|| "127.0.0.1".into()),
            remote_port: req.remote_port,
            active: true,
            connections: 0,
            created_at: iso_now(),
        };
        lock(&self.ephemeral).insert(rule.id, info.clone());
        Ok(info)
    }

    /// 停止一条临时隧道（拒绝误关用户的持久化隧道规则）。
    pub fn stop_ephemeral(&self, id: &str) -> Result<(), String> {
        let removed = lock(&self.ephemeral).remove(id);
        if removed.is_none() {
            return Err(format!("未找到临时隧道「{id}」（不能用此接口关闭持久化规则）"));
        }
        self.stop(id);
        Ok(())
    }

    /// 列出所有活跃临时隧道，同时回收已退出的僵尸句柄。
    pub fn list_ephemeral(&self) -> Vec<EphemeralTunnelInfo> {
        self.reap_finished();
        let active = lock(&self.active);
        let mut eph = lock(&self.ephemeral);
        eph.retain(|id, _| active.contains_key(id));
        eph.values()
            .map(|item| {
                let mut copy = item.clone();
                copy.active = true;
                copy.connections = active
                    .get(&item.id)
                    .map(|t| t.conns.load(Ordering::Relaxed))
                    .unwrap_or(0);
                copy
            })
            .collect()
    }

    fn reap_finished(&self) {
        let mut active = lock(&self.active);
        let mut errors = lock(&self.errors);
        let mut eph = lock(&self.ephemeral);
        let finished_ids: Vec<(String, bool)> = active
            .iter()
            .filter(|(_, item)| item.join.as_ref().is_some_and(JoinHandle::is_finished))
            .map(|(id, item)| (id.clone(), item.stop.load(Ordering::Relaxed)))
            .collect();
        for (id, was_stopped) in finished_ids {
            if let Some(mut stale) = active.remove(&id) {
                if let Some(handle) = stale.join.take() {
                    let _ = handle.join();
                }
            }
            eph.remove(&id);
            if !was_stopped {
                errors.entry(id).or_insert_with(|| "隧道连接已断开".into());
            }
        }
    }

    pub fn runtimes(&self, rules: &[TunnelRule]) -> Vec<Value> {
        self.reap_finished();
        let active = lock(&self.active);
        let errors = lock(&self.errors);
        rules
            .iter()
            .map(|rule| {
                let mut value = serde_json::to_value(rule).unwrap_or_else(|_| json!({}));
                let running = active.get(&rule.id);
                if let Some(obj) = value.as_object_mut() {
                    obj.insert("active".into(), json!(running.is_some()));
                    obj.insert(
                        "connections".into(),
                        json!(running.map(|item| item.conns.load(Ordering::Relaxed)).unwrap_or(0)),
                    );
                    if let Some(item) = running {
                        obj.insert("localPort".into(), json!(item.port));
                    }
                    if let Some(err) = errors.get(&rule.id) {
                        obj.insert("error".into(), json!(err));
                    }
                }
                value
            })
            .collect()
    }
}

impl Default for TunnelManager {
    fn default() -> Self {
        Self::new()
    }
}

impl Drop for TunnelManager {
    fn drop(&mut self) {
        self.stop_all();
    }
}

fn local_loop(
    session: Session,
    listener: TcpListener,
    socks: bool,
    remote_host: String,
    remote_port: u16,
    stop: Arc<AtomicBool>,
    conns: Arc<AtomicUsize>,
    ready: mpsc::Sender<Result<u16, String>>,
) {
    let port = match listener.local_addr() {
        Ok(addr) => addr.port(),
        Err(err) => {
            let _ = ready.send(Err(err.to_string()));
            return;
        }
    };
    let _ = ready.send(Ok(port));
    let mut pairs: Vec<(TcpStream, Channel)> = Vec::new();
    let mut last_ka = std::time::Instant::now();
    while !stop.load(Ordering::Relaxed) {
        let mut active = false;
        match listener.accept() {
            Ok((mut stream, _)) => {
                active = true;
                let _ = stream.set_nodelay(true);
                let opened = if socks {
                    socks_accept(&session, &mut stream)
                } else {
                    open_direct(&session, &remote_host, remote_port)
                        .map(|channel| {
                            let _ = stream.set_nonblocking(true);
                            channel
                        })
                        .map_err(|err| err.to_string())
                };
                match opened {
                    Ok(channel) => {
                        conns.fetch_add(1, Ordering::Relaxed);
                        pairs.push((stream, channel));
                    }
                    Err(_) => {
                        let _ = stream.shutdown(std::net::Shutdown::Both);
                    }
                }
            }
            Err(err) if retry_io(&err) => {}
            Err(_) => break,
        }
        if sweep(&session, &mut pairs, &conns) {
            active = true;
        }
        if last_ka.elapsed() >= Duration::from_secs(20) {
            let _ = session.keepalive_send();
            last_ka = std::time::Instant::now();
        }
        if !active {
            thread::sleep(Duration::from_millis(5));
        }
    }
}

fn remote_loop(
    session: Session,
    bind_host: String,
    bind_port: u16,
    dst_host: String,
    dst_port: u16,
    stop: Arc<AtomicBool>,
    conns: Arc<AtomicUsize>,
    ready: mpsc::Sender<Result<u16, String>>,
) {
    session.set_blocking(true);
    let listened = session.channel_forward_listen(bind_port, Some(bind_host.as_str()), None);
    let (mut listener, port) = match listened {
        Ok(pair) => pair,
        Err(err) => {
            let _ = ready.send(Err(format!("远程转发失败: {err}")));
            return;
        }
    };
    let _ = ready.send(Ok(port));
    session.set_blocking(false);
    let mut pairs: Vec<(TcpStream, Channel)> = Vec::new();
    let mut last_ka = std::time::Instant::now();
    while !stop.load(Ordering::Relaxed) {
        let mut active = false;
        match listener.accept() {
            Ok(mut channel) => {
                active = true;
                if let Some(addr) = (dst_host.as_str(), dst_port).to_socket_addrs().ok().and_then(|mut it| it.next()) {
                    if let Ok(stream) = TcpStream::connect_timeout(&addr, Duration::from_secs(8)) {
                        let _ = stream.set_nonblocking(true);
                        conns.fetch_add(1, Ordering::Relaxed);
                        pairs.push((stream, channel));
                    } else {
                        session.set_blocking(true);
                        let _ = channel.close();
                        session.set_blocking(false);
                    }
                }
            }
            Err(err) if ssh_retry(&err) => {}
            Err(_) => break,
        }
        if sweep(&session, &mut pairs, &conns) {
            active = true;
        }
        if last_ka.elapsed() >= Duration::from_secs(20) {
            let _ = session.keepalive_send();
            last_ka = std::time::Instant::now();
        }
        if !active {
            thread::sleep(Duration::from_millis(5));
        }
    }
}

fn open_direct(session: &Session, host: &str, port: u16) -> Result<Channel, ssh2::Error> {
    session.set_blocking(true);
    let channel = session.channel_direct_tcpip(host, port, None);
    session.set_blocking(false);
    channel
}

fn socks_accept(session: &Session, stream: &mut TcpStream) -> Result<Channel, String> {
    let _ = stream.set_nonblocking(false);
    let _ = stream.set_read_timeout(Some(Duration::from_secs(8)));
    let mut header = [0u8; 2];
    stream.read_exact(&mut header).map_err(|err| err.to_string())?;
    if header[0] != 0x05 {
        return Err("不是 SOCKS5 握手".into());
    }
    let mut methods = vec![0u8; header[1] as usize];
    if !methods.is_empty() {
        stream.read_exact(&mut methods).map_err(|err| err.to_string())?;
    }
    stream.write_all(&[0x05, 0x00]).map_err(|err| err.to_string())?;
    let mut request = [0u8; 4];
    stream.read_exact(&mut request).map_err(|err| err.to_string())?;
    if request[0] != 0x05 || request[1] != 0x01 {
        let _ = stream.write_all(&[0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0]);
        return Err("不支持的 SOCKS5 命令".into());
    }
    let target = read_socks_target(stream, request[3]).ok_or_else(|| "无法解析 SOCKS5 目标".to_string())?;
    match open_direct(session, &target.0, target.1) {
        Ok(channel) => {
            let _ = stream.write_all(&[0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]);
            let _ = stream.set_nonblocking(true);
            Ok(channel)
        }
        Err(err) => {
            let _ = stream.write_all(&[0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0]);
            Err(err.to_string())
        }
    }
}

fn read_socks_target(stream: &mut TcpStream, atyp: u8) -> Option<(String, u16)> {
    match atyp {
        0x01 => {
            let mut buf = [0u8; 6];
            stream.read_exact(&mut buf).ok()?;
            Some((format!("{}.{}.{}.{}", buf[0], buf[1], buf[2], buf[3]), u16::from_be_bytes([buf[4], buf[5]])))
        }
        0x03 => {
            let mut len = [0u8; 1];
            stream.read_exact(&mut len).ok()?;
            let mut host = vec![0u8; len[0] as usize];
            stream.read_exact(&mut host).ok()?;
            let mut port = [0u8; 2];
            stream.read_exact(&mut port).ok()?;
            Some((String::from_utf8(host).ok()?, u16::from_be_bytes(port)))
        }
        0x04 => {
            let mut buf = [0u8; 18];
            stream.read_exact(&mut buf).ok()?;
            let host = buf[..16]
                .chunks(2)
                .map(|chunk| format!("{:x}", u16::from_be_bytes([chunk[0], chunk[1]])))
                .collect::<Vec<_>>()
                .join(":");
            Some((host, u16::from_be_bytes([buf[16], buf[17]])))
        }
        _ => None,
    }
}

fn sweep(session: &Session, pairs: &mut Vec<(TcpStream, Channel)>, conns: &AtomicUsize) -> bool {
    let mut index = 0;
    let mut did_work = false;
    while index < pairs.len() {
        let pair = &mut pairs[index];
        let (alive, moved) = pump(session, &mut pair.0, &mut pair.1);
        did_work |= moved;
        if alive {
            index += 1;
        } else {
            conns.fetch_sub(1, Ordering::Relaxed);
            pairs.remove(index);
        }
    }
    did_work
}

fn pump(session: &Session, stream: &mut TcpStream, channel: &mut Channel) -> (bool, bool) {
    let mut buf = [0u8; 16_384];
    let mut did_work = false;
    match stream.read(&mut buf) {
        Ok(0) => return (false, did_work),
        Ok(n) => {
            did_work = true;
            session.set_blocking(true);
            let ok = channel.write_all(&buf[..n]).is_ok();
            session.set_blocking(false);
            if !ok {
                return (false, did_work);
            }
        }
        Err(err) if retry_io(&err) => {}
        Err(_) => return (false, did_work),
    }
    match channel.read(&mut buf) {
        Ok(0) => return (false, did_work),
        Ok(n) => {
            did_work = true;
            if !write_nonblocking_all(stream, &buf[..n], Duration::from_secs(5)) {
                return (false, did_work);
            }
        }
        Err(err) if retry_io(&err) => {}
        Err(_) => return (false, did_work),
    }
    (true, did_work)
}

/// 在非阻塞 socket 上完整写入数据，遇到 WouldBlock/Interrupted 或部分写时持续推进直到完成或超时。
fn write_nonblocking_all(writer: &mut impl Write, data: &[u8], timeout: Duration) -> bool {
    let mut offset = 0;
    let started = std::time::Instant::now();
    while offset < data.len() {
        match writer.write(&data[offset..]) {
            Ok(0) => return false,
            Ok(n) => offset += n,
            Err(err) if retry_io(&err) => {
                if started.elapsed() >= timeout {
                    return false;
                }
                std::thread::sleep(Duration::from_millis(1));
            }
            Err(_) => return false,
        }
    }
    true
}

fn retry_io(err: &std::io::Error) -> bool {
    matches!(
        err.kind(),
        std::io::ErrorKind::WouldBlock | std::io::ErrorKind::TimedOut | std::io::ErrorKind::Interrupted
    )
}

fn ssh_retry(err: &ssh2::Error) -> bool {
    let text = err.to_string().to_ascii_lowercase();
    text.contains("eagain") || text.contains("would block") || text.contains("try again")
}

#[cfg(test)]
mod tests {
    use super::*;

    struct FlakyWriter {
        calls: usize,
        written: Vec<u8>,
    }

    impl Write for FlakyWriter {
        fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
            self.calls += 1;
            match self.calls {
                1 => Err(std::io::Error::new(std::io::ErrorKind::WouldBlock, "would block")),
                2 => {
                    let take = buf.len().min(3);
                    self.written.extend_from_slice(&buf[..take]);
                    Ok(take)
                }
                3 => Err(std::io::Error::new(std::io::ErrorKind::Interrupted, "interrupted")),
                _ => {
                    self.written.extend_from_slice(buf);
                    Ok(buf.len())
                }
            }
        }

        fn flush(&mut self) -> std::io::Result<()> {
            Ok(())
        }
    }

    #[test]
    fn failed_direct_open_restores_nonblocking_mode() {
        let session = Session::new().unwrap();
        session.set_blocking(false);
        assert!(open_direct(&session, "localhost", 1).is_err());
        assert!(!session.is_blocking());
    }

    #[test]
    fn write_nonblocking_all_handles_would_block_and_partial_writes() {
        let mut writer = FlakyWriter { calls: 0, written: Vec::new() };
        let payload = b"hello-tunnel-payload";
        assert!(write_nonblocking_all(&mut writer, payload, Duration::from_secs(1)));
        assert_eq!(writer.written, payload);
    }

    #[test]
    fn runtimes_reaps_finished_tunnel_threads_instead_of_reporting_stale_active() {
        let manager = TunnelManager::new();
        let handle = thread::spawn(|| {});
        while !handle.is_finished() {
            thread::sleep(Duration::from_millis(1));
        }
        lock(&manager.active).insert(
            "t1".into(),
            ActiveTunnel {
                port: 18080,
                conns: Arc::new(AtomicUsize::new(0)),
                stop: Arc::new(AtomicBool::new(false)),
                join: Some(handle),
            },
        );
        let rule = TunnelRule {
            id: "t1".into(),
            name: "demo".into(),
            host_id: "h1".into(),
            mode: "local".into(),
            local_host: "127.0.0.1".into(),
            local_port: 18080,
            remote_host: Some("127.0.0.1".into()),
            remote_port: Some(80),
        };
        let list = manager.runtimes(&[rule]);
        assert_eq!(list[0]["active"], json!(false), "finished tunnel must not report active=true");
        assert!(lock(&manager.active).is_empty(), "finished tunnel handle must be reaped");
    }

    #[test]
    fn ephemeral_tunnels_are_validated_isolated_and_reaped() {
        assert!(build_ephemeral_rule("h1", "127.0.0.1", 0, 0).is_err());
        assert!(build_ephemeral_rule("h1", "", 5432, 0).is_err());
        let rule = build_ephemeral_rule("h1", "127.0.0.1", 5432, 0).unwrap();
        assert!(rule.id.starts_with("eph-"));
        assert_eq!(rule.local_host, "127.0.0.1");
        assert_eq!(rule.local_port, 0);
        assert_eq!(rule.remote_port, Some(5432));

        let manager = TunnelManager::new();
        // 拒绝关闭非临时隧道 ID
        assert!(manager.stop_ephemeral("persistent-rule-1").is_err());

        // 已结束的临时隧道会被自动回收
        let handle = thread::spawn(|| {});
        while !handle.is_finished() {
            thread::sleep(Duration::from_millis(1));
        }
        lock(&manager.active).insert(
            "eph-done".into(),
            ActiveTunnel {
                port: 49999,
                conns: Arc::new(AtomicUsize::new(0)),
                stop: Arc::new(AtomicBool::new(false)),
                join: Some(handle),
            },
        );
        lock(&manager.ephemeral).insert(
            "eph-done".into(),
            EphemeralTunnelInfo {
                id: "eph-done".into(),
                host_id: "h1".into(),
                alias: "db".into(),
                local_host: "127.0.0.1".into(),
                local_port: 49999,
                remote_host: "127.0.0.1".into(),
                remote_port: 5432,
                active: true,
                connections: 0,
                created_at: "2026-01-01T00:00:00Z".into(),
            },
        );
        assert!(manager.list_ephemeral().is_empty());
        assert!(lock(&manager.active).is_empty());
    }
}
