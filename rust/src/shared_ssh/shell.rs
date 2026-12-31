//! 交互终端独占 SSH 通道，只有 PTY 线程可以读写。

use super::{emit_data, pty_actor_loop, DrainResult, EventBus, PtyMsg, ShellIo};
use serde_json::json;
use ssh2::{Channel, Session};
use std::io::{Read, Write};
use std::sync::atomic::AtomicBool;
use std::sync::mpsc::{self, SyncSender};
use std::sync::Arc;

#[derive(Clone)]
pub struct PtySsh {
    tx: SyncSender<PtyMsg>,
}

impl PtySsh {
    pub fn spawn(
        session: Session,
        channel: Channel,
        events: Arc<EventBus>,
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
                    buf: [0u8; 32 * 1024],
                    batch: Vec::new(),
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
    events: Arc<EventBus>,
    id: String,
    buf: [u8; 32 * 1024],
    /// 跨 drain 复用的事件聚合缓冲区，空闲轮询时不分配内存。
    batch: Vec<u8>,
}

impl ShellIo for SshShell {
    fn set_blocking(&mut self, blocking: bool) {
        self.session.set_blocking(blocking);
    }

    fn drain(&mut self) -> DrainResult {
        drain_shell(&mut self.channel, &mut self.buf, &mut self.batch, &self.events, &self.id)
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
        self.events.send_text(json!({"type": "term:closed", "sessionId": self.id}).to_string());
    }
}

fn drain_shell(
    channel: &mut Channel,
    buf: &mut [u8],
    batch: &mut Vec<u8>,
    events: &EventBus,
    id: &str,
) -> DrainResult {
    // 每轮最多读取约 256 KiB，尽量一次排空内核缓冲；批内聚合成约 64 KiB 的事件再广播，
    // 既减少广播/JSON/WebSocket 次数，也让 PTY 线程在读满预算后立即继续下一轮而不等待输入。
    const READ_BUDGET: usize = 8;
    const BATCH_BYTES: usize = 64 * 1024;
    batch.clear();
    let mut total = 0usize;
    let mut more = false;
    let mut closed = false;
    for read_index in 0..READ_BUDGET {
        match channel.read(buf) {
            Ok(0) => {
                closed = true;
                break;
            }
            Ok(n) => {
                total += n;
                if batch.capacity() == 0 {
                    batch.reserve(BATCH_BYTES + 32 * 1024);
                }
                batch.extend_from_slice(&buf[..n]);
                if batch.len() >= BATCH_BYTES {
                    emit_data(events, id, batch);
                    batch.clear();
                }
                if read_index + 1 == READ_BUDGET {
                    more = true;
                }
            }
            Err(err) if is_retry(&err) => break,
            Err(_) => {
                closed = true;
                break;
            }
        }
    }
    if !closed {
        let mut stderr = channel.stderr();
        match stderr.read(buf) {
            Ok(n) if n > 0 => {
                total += n;
                if batch.capacity() == 0 {
                    batch.reserve(BATCH_BYTES + 32 * 1024);
                }
                batch.extend_from_slice(&buf[..n]);
            }
            Ok(_) => {}
            Err(err) if is_retry(&err) => {}
            Err(_) => {}
        }
    }
    if !batch.is_empty() {
        emit_data(events, id, batch);
        batch.clear();
    }
    if closed {
        DrainResult::Closed
    } else if total == 0 {
        DrainResult::Idle
    } else {
        DrainResult::Data { bytes: total, more }
    }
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
