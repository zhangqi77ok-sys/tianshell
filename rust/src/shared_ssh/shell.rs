//! 交互终端独占 SSH 通道，只有 PTY 线程可以读写。

use super::{emit_data, pty_actor_loop, HubEvent, PtyMsg, ShellIo};
use serde_json::json;
use ssh2::{Channel, Session};
use std::io::{Read, Write};
use std::sync::atomic::AtomicBool;
use std::sync::mpsc::{self, SyncSender};
use std::sync::Arc;
use tokio::sync::broadcast;

#[derive(Clone)]
pub struct PtySsh {
    tx: SyncSender<PtyMsg>,
}

impl PtySsh {
    pub fn spawn(
        session: Session,
        channel: Channel,
        events: broadcast::Sender<HubEvent>,
        id: String,
        stop: Arc<AtomicBool>,
    ) -> Self {
        const INPUT_CAPACITY: usize = 256;
        let (tx, rx) = mpsc::sync_channel(INPUT_CAPACITY);
        std::thread::Builder::new()
            .name(format!("ssh-{id}"))
            .spawn(move || {
                let shell = SshShell {
                    session,
                    channel,
                    events,
                    id,
                    buf: [0u8; 8192],
                };
                pty_actor_loop(shell, rx, stop);
            })
            .expect("无法启动 SSH 会话线程");
        Self { tx }
    }

    pub fn write(&self, data: &[u8]) -> bool {
        self.tx.send(PtyMsg::Write(data.to_vec())).is_ok()
    }

    pub fn resize(&self, cols: u32, rows: u32) {
        let _ = self.tx.send(PtyMsg::Resize(cols, rows));
    }

    pub fn close(&self) {
        let _ = self.tx.send(PtyMsg::Close);
    }
}

struct SshShell {
    session: Session,
    channel: Channel,
    events: broadcast::Sender<HubEvent>,
    id: String,
    buf: [u8; 8192],
}

impl ShellIo for SshShell {
    fn set_blocking(&mut self, blocking: bool) {
        self.session.set_blocking(blocking);
    }

    fn drain(&mut self) -> bool {
        drain_shell(&mut self.channel, &mut self.buf, &self.events, &self.id)
    }

    /// 直接写 SSH 通道，不在本地缓存按键。
    fn writer(&mut self) -> &mut dyn Write {
        &mut self.channel
    }

    fn resize(&mut self, cols: u32, rows: u32) {
        if let Err(err) = self.channel.request_pty_size(cols, rows, None, None) {
            eprintln!("[ssh-{}] 调整 PTY 尺寸 ({}x{}) 失败: {err}", self.id, cols, rows);
        }
    }

    fn send_keepalive(&mut self) {
        let _ = self.session.keepalive_send();
    }

    /// 在关闭事件之前展示写入异常，不输出按键内容。
    fn shutdown(&mut self, error: Option<std::io::Error>) {
        if let Some(err) = error {
            eprintln!("[ssh-{}] 终端输入写入失败: {err}", self.id);
            let message = "\r\n部分输入可能没有送达远端，已停止发送。请重新连接并核对命令执行情况。";
            emit_data(&self.events, &self.id, message.as_bytes());
        }
        let _ = self.channel.close();
        let _ = self.channel.wait_close();
        let _ = self
            .events
            .send(HubEvent::text(json!({"type": "term:closed", "sessionId": self.id}).to_string()));
    }
}

fn drain_shell(
    channel: &mut Channel,
    buf: &mut [u8],
    events: &broadcast::Sender<HubEvent>,
    id: &str,
) -> bool {
    // 每轮最多读取 128 KiB，持续输出时也要处理输入和关闭。
    const READ_BUDGET: usize = 16;
    for _ in 0..READ_BUDGET {
        match channel.read(buf) {
            Ok(0) => return false,
            Ok(n) => emit_data(events, id, &buf[..n]),
            Err(err) if is_retry(&err) => break,
            Err(_) => return false,
        }
    }
    let mut stderr = channel.stderr();
    match stderr.read(buf) {
        Ok(n) if n > 0 => emit_data(events, id, &buf[..n]),
        Ok(_) => {}
        Err(err) if is_retry(&err) => {}
        Err(_) => {}
    }
    true
}

fn is_retry(err: &std::io::Error) -> bool {
    matches!(
        err.kind(),
        std::io::ErrorKind::WouldBlock
            | std::io::ErrorKind::TimedOut
            | std::io::ErrorKind::Interrupted
    ) || err.to_string().to_ascii_lowercase().contains("eagain")
        || err.to_string().to_ascii_lowercase().contains("would block")
}
