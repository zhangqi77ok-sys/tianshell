//! 把工作台已经展示的 Cursor MCP 配置写进用户级 `~/.cursor/mcp.json`。
//! 只替换 `mcpServers.tianshell`。文件不是合法 JSON，或其他服务器那一段不是对象时，整份文件不动。

use std::fs;
use std::path::{Path, PathBuf};
use serde_json::{json, Value};
use crate::util::write_private_atomic;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CursorMcpAction {
    Created,
    Updated,
    Unchanged,
}

impl CursorMcpAction {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Created => "created",
            Self::Updated => "updated",
            Self::Unchanged => "unchanged",
        }
    }
}

pub fn cursor_user_mcp_path() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "找不到用户主目录，没有写入 Cursor 配置".to_string())?;
    Ok(home.join(".cursor").join("mcp.json"))
}

pub fn tiancode_user_mcp_path() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "找不到用户主目录，没有写入 TianCode 配置".to_string())?;
    Ok(home.join(".tiancode").join("mcp.json"))
}

pub fn claude_user_mcp_path() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "找不到用户主目录，没有写入 Claude Code 配置".to_string())?;
    Ok(home.join(".claude.json"))
}

pub fn codex_user_mcp_path() -> Result<PathBuf, String> {
    let home = dirs::home_dir().ok_or_else(|| "找不到用户主目录，没有写入 Codex 配置".to_string())?;
    Ok(home.join(".codex").join("config.toml"))
}

#[derive(Debug, Clone, serde::Serialize, serde::Deserialize, PartialEq, Eq)]
pub struct McpClientSyncResult {
    pub client: String,
    pub path: String,
    pub action: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

pub fn sync_detected_mcp_clients(url: &str, token: &str) -> Vec<McpClientSyncResult> {
    let Some(home) = dirs::home_dir() else {
        return Vec::new();
    };
    sync_detected_mcp_clients_in(&home, url, token)
}

/// 在指定主目录下自动发现并同步 TianCode / Cursor / Claude Code / Codex 四类客户端配置，失败显式上报不静默吞错。
pub fn sync_detected_mcp_clients_in(home: &Path, url: &str, token: &str) -> Vec<McpClientSyncResult> {
    let mut results = Vec::new();

    if home.join(".tiancode").exists() {
        let path = home.join(".tiancode").join("mcp.json");
        results.push(record_sync("tiancode", &path, write_cursor_mcp_file(&path, url, token)));
    }
    if home.join(".cursor").exists() {
        let path = home.join(".cursor").join("mcp.json");
        results.push(record_sync("cursor", &path, write_cursor_mcp_file(&path, url, token)));
    }
    let claude_json = home.join(".claude.json");
    if claude_json.exists() || home.join(".claude").exists() {
        results.push(record_sync("claude", &claude_json, write_claude_mcp_file(&claude_json, url, token)));
    }
    if home.join(".codex").exists() {
        let path = home.join(".codex").join("config.toml");
        results.push(record_sync("codex", &path, write_codex_mcp_file(&path, url, token)));
    }

    results
}

fn record_sync(client: &str, path: &Path, outcome: Result<CursorMcpAction, String>) -> McpClientSyncResult {
    match outcome {
        Ok(action) => McpClientSyncResult {
            client: client.into(),
            path: path.display().to_string(),
            action: action.as_str().into(),
            error: None,
        },
        Err(err) => McpClientSyncResult {
            client: client.into(),
            path: path.display().to_string(),
            action: "error".into(),
            error: Some(err),
        },
    }
}

pub fn write_cursor_mcp_file(path: &Path, url: &str, token: &str) -> Result<CursorMcpAction, String> {
    write_json_mcp_file(path, "Cursor", |orig| merge_cursor_mcp(orig, url, token))
}

pub fn write_claude_mcp_file(path: &Path, url: &str, token: &str) -> Result<CursorMcpAction, String> {
    write_json_mcp_file(path, "Claude Code", |orig| merge_claude_mcp(orig, url, token))
}

fn write_json_mcp_file(
    path: &Path,
    label: &str,
    merge: impl FnOnce(Option<&str>) -> Result<(Value, bool), String>,
) -> Result<CursorMcpAction, String> {
    let existed = path.exists();
    let original = if existed {
        Some(fs::read_to_string(path).map_err(|err| format!("读不到 {label} 配置: {err}"))?)
    } else {
        None
    };
    let (next, changed) = merge(original.as_deref())?;
    if !changed {
        return Ok(CursorMcpAction::Unchanged);
    }
    let mut text = serde_json::to_string_pretty(&next).map_err(|err| format!("整理 {label} 配置失败: {err}"))?;
    if !text.ends_with('\n') {
        text.push('\n');
    }
    write_private_atomic(path, text.as_bytes()).map_err(|err| format!("写不了 {label} 配置: {err}"))?;
    Ok(if existed { CursorMcpAction::Updated } else { CursorMcpAction::Created })
}

pub fn write_codex_mcp_file(path: &Path, url: &str, token: &str) -> Result<CursorMcpAction, String> {
    let existed = path.exists();
    let original = if existed {
        Some(fs::read_to_string(path).map_err(|err| format!("读不到 Codex 配置: {err}"))?)
    } else {
        None
    };
    let (next, changed) = merge_codex_toml(original.as_deref(), url, token)?;
    if !changed {
        return Ok(CursorMcpAction::Unchanged);
    }
    write_private_atomic(path, next.as_bytes()).map_err(|err| format!("写不了 Codex 配置: {err}"))?;
    Ok(if existed { CursorMcpAction::Updated } else { CursorMcpAction::Created })
}

/// 返回合并后的文档，以及 tianshell 这一条是否和原来不同。
/// 失败时调用方不应写文件。错误文案不包含令牌或文件正文。
pub fn merge_cursor_mcp(existing: Option<&str>, url: &str, token: &str) -> Result<(Value, bool), String> {
    merge_json_mcp_entry(existing, "Cursor", cursor_entry(url, token))
}

/// 合并 Claude Code 用户级 `~/.claude.json`，保留所有其余顶层键与其他 MCP 服务。
pub fn merge_claude_mcp(existing: Option<&str>, url: &str, token: &str) -> Result<(Value, bool), String> {
    merge_json_mcp_entry(existing, "Claude Code", claude_entry(url, token))
}

fn merge_json_mcp_entry(existing: Option<&str>, label: &str, entry: Value) -> Result<(Value, bool), String> {
    let trimmed = existing.map(str::trim).filter(|text| !text.is_empty());
    let mut root = match trimmed {
        None => json!({}),
        Some(text) => serde_json::from_str::<Value>(text).map_err(|_| format!("{label} 配置不是合法 JSON，没有改动"))?,
    };
    if !root.is_object() {
        return Err(format!("{label} 配置的顶层不是对象，没有改动"));
    }
    match root.get("mcpServers") {
        None => {
            root["mcpServers"] = json!({ "tianshell": entry });
            Ok((root, true))
        }
        Some(servers) if !servers.is_object() => Err("mcpServers 不是对象，没有改动".into()),
        Some(servers) => {
            if servers.get("tianshell") == Some(&entry) {
                return Ok((root, false));
            }
            root["mcpServers"]["tianshell"] = entry;
            Ok((root, true))
        }
    }
}

/// 精确更新 Codex `~/.codex/config.toml` 中的 `[mcp_servers.tianshell]` 段，完整保留用户注释与其它配置段。
pub fn merge_codex_toml(existing: Option<&str>, url: &str, token: &str) -> Result<(String, bool), String> {
    let esc_url = toml_escape_basic(url, "MCP 地址")?;
    let esc_token = toml_escape_basic(token, "访问令牌")?;
    let block = format!(
        "[mcp_servers.tianshell]\nurl = \"{esc_url}\"\nhttp_headers = {{ Authorization = \"Bearer {esc_token}\" }}\n"
    );
    let Some(raw) = existing.filter(|s| !s.trim().is_empty()) else {
        return Ok((block, true));
    };
    let mut kept = Vec::new();
    let mut in_tianshell = false;
    let mut inserted = false;
    for line in raw.lines() {
        let trimmed = line.trim();
        if let Some(header) = parse_toml_header(trimmed) {
            if is_tianshell_toml_header(header) {
                if !inserted {
                    kept.push(block.trim_end().to_string());
                    inserted = true;
                }
                in_tianshell = true;
                continue;
            }
            if in_tianshell {
                in_tianshell = false;
                if kept.last().map(|s| !s.is_empty()).unwrap_or(false) {
                    kept.push(String::new());
                }
            }
        }
        if !in_tianshell {
            kept.push(line.to_string());
        }
    }
    if !inserted {
        if kept.last().map(|s| !s.is_empty()).unwrap_or(false) {
            kept.push(String::new());
        }
        kept.push(block.trim_end().to_string());
    }
    let mut next = kept.join("\n");
    if !next.ends_with('\n') {
        next.push('\n');
    }
    let normalized_raw = raw.replace("\r\n", "\n");
    let changed = next != normalized_raw && format!("{normalized_raw}\n") != next;
    Ok((next, changed))
}

fn parse_toml_header(trimmed: &str) -> Option<&str> {
    if !trimmed.starts_with('[') {
        return None;
    }
    let body = trimmed.split('#').next()?.trim();
    if body.starts_with("[[") && body.ends_with("]]") && body.len() > 4 {
        Some(body[2..body.len() - 2].trim())
    } else if body.ends_with(']') && body.len() > 2 {
        Some(body[1..body.len() - 1].trim())
    } else {
        None
    }
}

fn is_tianshell_toml_header(header: &str) -> bool {
    header == "mcp_servers.tianshell" || header.starts_with("mcp_servers.tianshell.")
}

fn toml_escape_basic(value: &str, label: &str) -> Result<String, String> {
    if value.contains('\0') || value.contains('\r') || value.contains('\n') {
        return Err(format!("{label} 包含非法控制字符，没有改动"));
    }
    Ok(value.replace('\\', "\\\\").replace('"', "\\\""))
}

fn cursor_entry(url: &str, token: &str) -> Value {
    json!({
        "url": url,
        "headers": {
            "Authorization": format!("Bearer {token}")
        }
    })
}

fn claude_entry(url: &str, token: &str) -> Value {
    json!({
        "type": "http",
        "url": url,
        "headers": {
            "Authorization": format!("Bearer {token}")
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const TOKEN: &str = "unit-test-token";
    const URL: &str = "http://127.0.0.1:53921/mcp";

    #[test]
    fn keeps_other_servers_and_replaces_only_tianshell() {
        let existing = r#"{
          "mcpServers": {
            "other": { "command": "echo", "args": ["hi"] },
            "tianshell": { "url": "http://127.0.0.1:1/mcp", "headers": { "Authorization": "Bearer old" } }
          }
        }"#;
        let (doc, changed) = merge_cursor_mcp(Some(existing), URL, TOKEN).unwrap();
        assert!(changed);
        assert_eq!(doc["mcpServers"]["other"]["command"], "echo");
        assert_eq!(doc["mcpServers"]["other"]["args"][0], "hi");
        assert_eq!(doc["mcpServers"]["tianshell"]["url"], URL);
        assert!(doc["mcpServers"]["tianshell"].get("type").is_none());
        let err = merge_cursor_mcp(Some("["), URL, TOKEN).unwrap_err();
        assert!(!err.contains(TOKEN));
        assert!(!err.contains("echo"));
    }

    #[test]
    fn identical_entry_does_not_count_as_a_change() {
        let existing = json!({
            "mcpServers": {
                "tianshell": {
                    "url": URL,
                    "headers": { "Authorization": format!("Bearer {TOKEN}") }
                }
            }
        });
        let (_, changed) = merge_cursor_mcp(Some(&existing.to_string()), URL, TOKEN).unwrap();
        assert!(!changed);
    }

    #[test]
    fn refuses_a_non_object_server_map_without_rewriting() {
        let err = merge_cursor_mcp(Some(r#"{"mcpServers":[]}"#), URL, TOKEN).unwrap_err();
        assert!(err.contains("没有改动"));
        assert!(!err.contains(TOKEN));
    }

    #[test]
    fn write_creates_then_leaves_an_unchanged_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("mcp.json");
        assert_eq!(write_cursor_mcp_file(&path, URL, TOKEN).unwrap(), CursorMcpAction::Created);
        let saved: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(saved["mcpServers"]["tianshell"]["url"], URL);
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&path).unwrap().permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        let before = std::fs::read_to_string(&path).unwrap();
        assert_eq!(write_cursor_mcp_file(&path, URL, TOKEN).unwrap(), CursorMcpAction::Unchanged);
        assert_eq!(std::fs::read_to_string(&path).unwrap(), before);

        let nested = dir.path().join("nested");
        std::fs::create_dir_all(&nested).unwrap();
        let path = nested.join("mcp.json");
        std::fs::write(&path, r#"{"mcpServers":{"notes":{"command":"true"}},"extra":1}"#).unwrap();
        assert_eq!(write_cursor_mcp_file(&path, URL, TOKEN).unwrap(), CursorMcpAction::Updated);
        let saved: serde_json::Value = serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(saved["mcpServers"]["notes"]["command"], "true");
        assert_eq!(saved["extra"], 1);
        assert_eq!(saved["mcpServers"]["tianshell"]["url"], URL);

        let broken = dir.path().join("broken.json");
        std::fs::write(&broken, "{not json").unwrap();
        let err = write_cursor_mcp_file(&broken, URL, TOKEN).unwrap_err();
        assert!(!err.contains(TOKEN));
        assert_eq!(std::fs::read_to_string(&broken).unwrap(), "{not json");

        let tc_path = tiancode_user_mcp_path().unwrap();
        let s = tc_path.to_string_lossy();
        assert!(s.ends_with(".tiancode/mcp.json") || s.ends_with(".tiancode\\mcp.json"));
    }

    #[test]
    fn claude_and_codex_mergers_preserve_existing_config_and_report_errors() {
        // Claude Code (~/.claude.json) 保留 projects/numStartups 与其它 MCP，仅写入 type=http 的 tianshell
        let claude_existing = r#"{
          "numStartups": 12,
          "projects": {"/work": {}},
          "mcpServers": {
            "github": {"command": "npx", "args": ["-y", "gh"]}
          }
        }"#;
        let (doc, changed) = merge_claude_mcp(Some(claude_existing), URL, TOKEN).unwrap();
        assert!(changed);
        assert_eq!(doc["numStartups"], 12);
        assert_eq!(doc["mcpServers"]["github"]["command"], "npx");
        assert_eq!(doc["mcpServers"]["tianshell"]["type"], "http");
        assert_eq!(doc["mcpServers"]["tianshell"]["url"], URL);
        let (_, changed_again) = merge_claude_mcp(Some(&doc.to_string()), URL, TOKEN).unwrap();
        assert!(!changed_again);

        // Codex (~/.codex/config.toml) 保留注释和其它段，仅精确替换 [mcp_servers.tianshell]
        let codex_existing = "\
# user comment
model = \"gpt-5\"

[mcp_servers.other]
command = \"npx\"

[mcp_servers.tianshell]
url = \"http://127.0.0.1:1/mcp\"
[mcp_servers.tianshell.http_headers]
Authorization = \"Bearer old\"

[profiles.fast] # keep inline comment
approval_policy = \"on-request\"

[[custom_rules]]
name = \"keep-array-table\"
";
        let (toml_next, toml_changed) = merge_codex_toml(Some(codex_existing), URL, TOKEN).unwrap();
        assert!(toml_changed);
        assert!(toml_next.contains("# user comment"));
        assert!(toml_next.contains("[mcp_servers.other]"));
        assert!(toml_next.contains("[profiles.fast] # keep inline comment"));
        assert!(toml_next.contains("[[custom_rules]]"));
        assert!(toml_next.contains(URL));
        assert!(!toml_next.contains("Bearer old"));
        let (_, toml_same) = merge_codex_toml(Some(&toml_next), URL, TOKEN).unwrap();
        assert!(!toml_same);

        // 在沙箱目录中端到端验证 sync_detected_mcp_clients_in 覆盖 4 类客户端并显式上报损坏配置错误
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir_all(dir.path().join(".cursor")).unwrap();
        std::fs::write(dir.path().join(".cursor").join("mcp.json"), "{broken").unwrap();
        std::fs::create_dir_all(dir.path().join(".claude")).unwrap();
        std::fs::create_dir_all(dir.path().join(".codex")).unwrap();
        let synced = sync_detected_mcp_clients_in(dir.path(), URL, TOKEN);
        let cursor = synced.iter().find(|r| r.client == "cursor").unwrap();
        assert_eq!(cursor.action, "error");
        assert!(cursor.error.is_some());
        assert!(synced.iter().any(|r| r.client == "claude" && r.action == "created"));
        assert!(synced.iter().any(|r| r.client == "codex" && r.action == "created"));
    }
}
