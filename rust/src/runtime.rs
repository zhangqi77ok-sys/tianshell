use std::path::{Path, PathBuf};
use serde::{Deserialize, Serialize};
use crate::util::{iso_now, write_private_atomic};

pub const MCP_PROTOCOL: &str = "2025-03-26";

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RuntimeInfo {
    #[serde(default, rename = "instanceId")]
    pub instance_id: uuid::Uuid,
    pub pid: u32,
    pub port: u16,
    #[serde(rename = "workbenchUrl")]
    pub workbench_url: String,
    #[serde(rename = "mcpUrl")]
    pub mcp_url: String,
    #[serde(rename = "sseUrl")]
    pub sse_url: String,
    pub token: String,
    #[serde(rename = "protocolVersion")]
    pub protocol_version: String,
    #[serde(rename = "startedAt")]
    pub started_at: String,
}

pub fn runtime_path(data_dir: &Path) -> PathBuf {
    data_dir.join("runtime.json")
}

pub fn write_runtime(data_dir: &Path, info: &RuntimeInfo) -> std::io::Result<()> {
    let path = runtime_path(data_dir);
    let _guard = crate::snapshot::exclusive(&path)?;
    let body = serde_json::to_string_pretty(info)
        .map_err(|err| std::io::Error::new(std::io::ErrorKind::InvalidData, err))?;
    write_private_atomic(&path, body.as_bytes())
}

pub fn read_runtime(data_dir: &Path) -> Option<RuntimeInfo> {
    let raw = std::fs::read_to_string(runtime_path(data_dir)).ok()?;
    serde_json::from_str(&raw).ok()
}

/// 写入与清理共用同一把文件锁，防止旧实例在新实例启动后删除它的记录。
pub fn remove_runtime(data_dir: &Path, instance_id: uuid::Uuid) -> std::io::Result<()> {
    let path = runtime_path(data_dir);
    let _guard = crate::snapshot::exclusive(&path)?;
    if !instance_id.is_nil() && read_runtime(data_dir).is_some_and(|info| info.instance_id == instance_id) {
        std::fs::remove_file(path)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn write_runtime_replaces_atomically_without_leaving_temp_files() {
        let dir = tempfile::tempdir().unwrap();
        let info1 = RuntimeInfo {
            instance_id: uuid::Uuid::new_v4(),
            pid: 1001,
            port: 53921,
            workbench_url: "http://127.0.0.1:53921/".into(),
            mcp_url: "http://127.0.0.1:53921/mcp".into(),
            sse_url: "http://127.0.0.1:53921/sse".into(),
            token: "tok1".into(),
            protocol_version: MCP_PROTOCOL.into(),
            started_at: iso_now(),
        };
        let info2 = RuntimeInfo { instance_id: uuid::Uuid::new_v4(), port: 53922, token: "tok2".into(), ..info1.clone() };
        write_runtime(dir.path(), &info1).unwrap();
        write_runtime(dir.path(), &info2).unwrap();
        // 旧实例退出不能删除同 PID 新实例的运行记录。
        remove_runtime(dir.path(), info1.instance_id).unwrap();
        let loaded = read_runtime(dir.path()).unwrap();
        assert_eq!(loaded.port, 53922);
        assert_eq!(loaded.token, "tok2");
        let entries: Vec<_> = std::fs::read_dir(dir.path()).unwrap().filter_map(|e| e.ok()).collect();
        assert_eq!(entries.len(), 2, "only runtime and its lock should remain");
        remove_runtime(dir.path(), info2.instance_id).unwrap();
        assert!(!runtime_path(dir.path()).exists());
    }
}

pub fn describe(port: u16, token: &str) -> RuntimeInfo {
    RuntimeInfo {
        instance_id: uuid::Uuid::new_v4(),
        pid: std::process::id(),
        port,
        workbench_url: format!("http://127.0.0.1:{port}/?token={token}"),
        mcp_url: format!("http://127.0.0.1:{port}/mcp"),
        sse_url: format!("http://127.0.0.1:{port}/sse"),
        token: token.to_string(),
        protocol_version: MCP_PROTOCOL.to_string(),
        started_at: iso_now(),
    }
}
