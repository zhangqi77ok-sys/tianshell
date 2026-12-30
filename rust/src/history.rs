//! Command memory stored in the TianShell data directory.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, SyncSender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use serde::{Deserialize, Serialize};
use uuid::Uuid;
use crate::redact::redact_secrets;
use crate::util::lock;
use crate::util::iso_now;
use crate::snapshot::Snapshot;

const MAX_ENTRIES: usize = 2000;
/// 连续命令在极短间隔内到达时合并写盘，同时给脏数据设置 80ms 的最大延迟。
const WRITE_DEBOUNCE: Duration = Duration::from_millis(80);

enum WriterMsg {
    Dirty,
    Flush(mpsc::Sender<()>),
    Shutdown,
}

struct HistoryWriter {
    tx: SyncSender<WriterMsg>,
    join: Mutex<Option<JoinHandle<()>>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct HistoryEntry {
    pub id: String,
    pub at: String,
    #[serde(rename = "hostId", default, skip_serializing_if = "Option::is_none")]
    pub host_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub alias: Option<String>,
    #[serde(rename = "sessionKind")]
    pub session_kind: String,
    #[serde(rename = "sessionId", default, skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    pub command: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
    #[serde(rename = "exitCode", default, skip_serializing_if = "Option::is_none")]
    pub exit_code: Option<i32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ok: Option<bool>,
    pub source: String,
}

#[derive(Debug)]
pub struct HistoryDraft {
    pub host_id: Option<String>,
    pub alias: Option<String>,
    pub session_kind: String,
    pub session_id: Option<String>,
    pub command: String,
    pub cwd: Option<String>,
    pub exit_code: Option<i32>,
    pub ok: Option<bool>,
    pub source: String,
}

pub struct CommandHistory {
    writer: Option<HistoryWriter>,
    entries: Arc<Mutex<Vec<HistoryEntry>>>,
    token: Mutex<String>,
}

impl CommandHistory {
    pub fn memory() -> Self {
        Self {
            writer: None,
            entries: Arc::new(Mutex::new(Vec::new())),
            token: Mutex::new(String::new()),
        }
    }

    pub fn open(path: impl Into<PathBuf>) -> Result<Self, String> {
        let (snapshot, entries) = Snapshot::load(path.into(), true).map_err(|err| err.to_string())?;
        let entries = Arc::new(Mutex::new(entries));
        let (tx, rx) = mpsc::sync_channel::<WriterMsg>(64);
        let writer_entries = Arc::clone(&entries);
        let join = std::thread::Builder::new()
            .name("command-history-writer".into())
            .spawn(move || history_writer_loop(rx, snapshot, writer_entries))
            .map_err(|err| format!("无法启动命令历史写入线程: {err}"))?;
        Ok(Self {
            writer: Some(HistoryWriter { tx, join: Mutex::new(Some(join)) }),
            entries,
            token: Mutex::new(String::new()),
        })
    }

    pub fn set_token(&self, token: &str) {
        *lock(&self.token) = token.trim().to_string();
    }

    pub fn record(&self, draft: HistoryDraft) -> Option<String> {
        let command = self.redact(&draft.command);
        let command = command.trim();
        if command.is_empty() {
            return None;
        }
        let entry = HistoryEntry {
            id: Uuid::new_v4().to_string(),
            at: iso_now(),
            host_id: draft.host_id,
            alias: draft.alias,
            session_kind: draft.session_kind,
            session_id: draft.session_id,
            command: truncate_chars(command, 8000),
            cwd: draft.cwd.map(|value| truncate_chars(&self.redact(&value), 1024)),
            exit_code: draft.exit_code,
            ok: draft.ok.or_else(|| draft.exit_code.map(|code| code == 0)),
            source: draft.source,
        };
        let id = entry.id.clone();
        {
            let mut entries = lock(&self.entries);
            entries.push(entry);
            if entries.len() > MAX_ENTRIES {
                let extra = entries.len() - MAX_ENTRIES;
                entries.drain(..extra);
            }
        }
        self.notify_dirty();
        Some(id)
    }

    pub fn redact_text(&self, text: &str) -> String {
        self.redact(text)
    }

    pub fn finish(&self, id: &str, exit_code: Option<i32>, cwd: Option<String>, ok: Option<bool>) {
        let cwd = cwd.map(|value| truncate_chars(&self.redact(&value), 1024));
        let mut changed = false;
        {
            let mut entries = lock(&self.entries);
            if let Some(entry) = entries.iter_mut().rev().find(|entry| entry.id == id) {
                entry.exit_code = exit_code;
                if cwd.is_some() {
                    entry.cwd = cwd;
                }
                entry.ok = ok.or_else(|| exit_code.map(|code| code == 0));
                changed = true;
            }
        }
        if changed {
            self.notify_dirty();
        }
    }

    /// 等待后台线程把当前内存状态提交到磁盘（测试、退出前与显式保存接口使用）。
    pub fn flush(&self) {
        let Some(writer) = &self.writer else { return };
        let (ack_tx, ack_rx) = mpsc::channel();
        if writer.tx.send(WriterMsg::Flush(ack_tx)).is_ok() {
            let _ = ack_rx.recv_timeout(Duration::from_secs(5));
        }
    }

    pub fn search(&self, query: Option<&str>, host: Option<&str>, limit: usize) -> Vec<HistoryEntry> {
        let query = query.map(str::trim).filter(|s| !s.is_empty()).map(|s| s.to_ascii_lowercase());
        let host = host.map(str::trim).filter(|s| !s.is_empty()).map(|s| s.to_ascii_lowercase());
        let limit = limit.clamp(1, 200);
        let entries = lock(&self.entries);
        entries
            .iter()
            .rev()
            .filter(|entry| {
                if let Some(host) = &host {
                    let alias = entry.alias.as_deref().unwrap_or("").to_ascii_lowercase();
                    let id = entry.host_id.as_deref().unwrap_or("").to_ascii_lowercase();
                    if alias != *host && id != *host && !alias.contains(host) && !id.contains(host) {
                        return false;
                    }
                }
                if let Some(query) = &query {
                    if !entry.command.to_ascii_lowercase().contains(query) {
                        return false;
                    }
                }
                true
            })
            .take(limit)
            .cloned()
            .collect()
    }

    fn redact(&self, text: &str) -> String {
        let token = lock(&self.token).clone();
        let extra: Vec<&str> = if token.len() >= 8 { vec![token.as_str()] } else { Vec::new() };
        redact_secrets(text, &extra)
    }

    fn notify_dirty(&self) {
        if let Some(writer) = &self.writer {
            // 通道满说明已经有一条待写通知，写入线程会合并本次变化；绝不能阻塞输入线程。
            let _ = writer.tx.try_send(WriterMsg::Dirty);
        }
    }
}

impl Drop for CommandHistory {
    fn drop(&mut self) {
        let Some(writer) = &self.writer else { return };
        let _ = writer.tx.send(WriterMsg::Shutdown);
        if let Some(handle) = lock(&writer.join).take() {
            let _ = handle.join();
        }
    }
}

fn history_writer_loop(
    rx: Receiver<WriterMsg>,
    mut snapshot: Snapshot,
    entries: Arc<Mutex<Vec<HistoryEntry>>>,
) {
    let flush = |snapshot: &mut Snapshot, entries: &Arc<Mutex<Vec<HistoryEntry>>>| {
        let copy = lock(entries).clone();
        if let Err(err) = snapshot.commit(&copy) {
            eprintln!("命令历史未保存，请检查数据目录。{err}");
        }
    };
    let mut deadline: Option<Instant> = None;
    loop {
        let msg = match deadline {
            Some(at) => {
                let wait = at.saturating_duration_since(Instant::now());
                match rx.recv_timeout(wait) {
                    Ok(msg) => Some(msg),
                    Err(RecvTimeoutError::Timeout) => {
                        flush(&mut snapshot, &entries);
                        deadline = None;
                        continue;
                    }
                    Err(RecvTimeoutError::Disconnected) => {
                        flush(&mut snapshot, &entries);
                        break;
                    }
                }
            }
            None => match rx.recv() {
                Ok(msg) => Some(msg),
                Err(_) => break,
            },
        };
        match msg {
            Some(WriterMsg::Dirty) => {
                if deadline.is_none() {
                    deadline = Some(Instant::now() + WRITE_DEBOUNCE);
                }
            }
            Some(WriterMsg::Flush(ack)) => {
                if deadline.is_some() {
                    flush(&mut snapshot, &entries);
                    deadline = None;
                }
                let _ = ack.send(());
            }
            Some(WriterMsg::Shutdown) => {
                if deadline.is_some() {
                    flush(&mut snapshot, &entries);
                }
                break;
            }
            None => break,
        }
    }
}

fn truncate_chars(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        text.to_string()
    } else {
        text.chars().take(max).collect()
    }
}

pub fn load_token_quietly(dir: &Path) -> String {
    fs::read_to_string(dir.join("mcp.token"))
        .ok()
        .map(|value| value.trim().to_string())
        .filter(|value| !value.is_empty())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn history_survives_reload_and_omits_secrets() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("command-history.json");
        let history = CommandHistory::open(&path).unwrap();
        history.set_token("abcdef0123456789abcdef0123456789");
        history.record(HistoryDraft {
            host_id: Some("h1".into()),
            alias: Some("lab".into()),
            session_kind: "ssh".into(),
            session_id: Some("s1".into()),
            command: "export AWS_SECRET_ACCESS_KEY=supersecretvalue && echo ok".into(),
            cwd: Some("/srv".into()),
            exit_code: Some(0),
            ok: Some(true),
            source: "mcp".into(),
        });
        let id = history
            .record(HistoryDraft {
                host_id: None,
                alias: None,
                session_kind: "local".into(),
                session_id: None,
                command: "printf ready".into(),
                cwd: Some("/home/me".into()),
                exit_code: None,
                ok: None,
                source: "interactive".into(),
            })
            .unwrap();
        history.finish(&id, Some(0), Some("/home/me".into()), Some(true));
        drop(history);
        let reloaded = CommandHistory::open(&path).unwrap();
        let recent = reloaded.search(None, None, 10);
        assert_eq!(recent[0].command, "printf ready");
        assert_eq!(recent[0].exit_code, Some(0));
        assert_eq!(recent[0].ok, Some(true));
        let secret_row = reloaded.search(Some("AWS_SECRET"), Some("lab"), 5);
        assert_eq!(secret_row.len(), 1);
        assert!(!secret_row[0].command.contains("supersecretvalue"));
        assert!(secret_row[0].command.contains("[redacted]"));
        let raw = fs::read_to_string(&path).unwrap();
        assert!(!raw.contains("supersecretvalue"));
        assert!(!raw.contains("abcdef0123456789abcdef0123456789"));
    }

    #[test]
    fn batched_writes_can_be_flushed_explicitly_or_on_drop() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("command-history.json");
        let history = CommandHistory::open(&path).unwrap();
        for index in 0..100 {
            history.record(HistoryDraft {
                host_id: None,
                alias: None,
                session_kind: "local".into(),
                session_id: None,
                command: format!("echo batch-{index}"),
                cwd: None,
                exit_code: Some(0),
                ok: Some(true),
                source: "interactive".into(),
            });
        }
        history.flush();
        let raw = fs::read_to_string(&path).unwrap();
        assert!(raw.contains("echo batch-99"), "后台线程应在 flush 后提交全部记录");
        drop(history);
        let reloaded = CommandHistory::open(&path).unwrap();
        assert_eq!(reloaded.search(None, None, 200).len(), 100);
        let recent = reloaded.search(Some("batch-99"), None, 5);
        assert_eq!(recent.len(), 1);
        assert_eq!(recent[0].exit_code, Some(0));
    }
}
