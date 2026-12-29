use std::path::PathBuf;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub enum AuthType {
    #[serde(rename = "password")]
    Password,
    #[serde(rename = "privateKey", alias = "privatekey")]
    PrivateKey,
}

impl Default for AuthType {
    fn default() -> Self {
        Self::Password
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HostRecord {
    pub id: String,
    pub alias: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    #[serde(rename = "authType")]
    pub auth_type: AuthType,
    #[serde(default)]
    pub secret: String,
    #[serde(default)]
    pub passphrase: Option<String>,
    #[serde(flatten)]
    pub sudo: SudoSettings,
    #[serde(default, rename = "fingerprint", alias = "knownFingerprint")]
    pub fingerprint: Option<String>,
    #[serde(default, rename = "groupId", alias = "group")]
    pub group_id: Option<String>,
    #[serde(default, rename = "jumpHostId")]
    pub jump_host_id: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default, rename = "notes", alias = "note")]
    pub notes: Option<String>,
    #[serde(default, rename = "createdAt")]
    pub created_at: String,
    #[serde(default, rename = "updatedAt")]
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct SudoSettings {
    pub sudo_username: Option<String>,
    pub sudo_password: Option<String>,
    pub auto_sudo: bool,
    pub allow_credential_read: bool,
}

impl Default for SudoSettings {
    /// 老主机可使用受控提权，明文共享必须单独授权。
    fn default() -> Self {
        Self { sudo_username: None, sudo_password: None, auto_sudo: true, allow_credential_read: false }
    }
}

impl HostRecord {
    pub fn to_public(&self) -> PublicHost {
        PublicHost {
            id: self.id.clone(),
            alias: self.alias.clone(),
            host: self.host.clone(),
            port: self.port,
            username: self.username.clone(),
            auth_type: self.auth_type.clone(),
            has_passphrase: self.passphrase.as_ref().map(|s| !s.is_empty()).unwrap_or(false),
            sudo_username: self.sudo.sudo_username.clone(),
            has_sudo_password: self.sudo.sudo_password.is_some(),
            auto_sudo: self.sudo.auto_sudo,
            allow_credential_read: self.sudo.allow_credential_read,
            fingerprint: self.fingerprint.clone(),
            group_id: self.group_id.clone(),
            jump_host_id: self.jump_host_id.clone(),
            tags: self.tags.clone(),
            notes: self.notes.clone(),
            created_at: self.created_at.clone(),
            updated_at: self.updated_at.clone(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PublicHost {
    pub id: String,
    pub alias: String,
    pub host: String,
    pub port: u16,
    pub username: String,
    #[serde(rename = "authType")]
    pub auth_type: AuthType,
    #[serde(rename = "hasPassphrase")]
    pub has_passphrase: bool,
    #[serde(rename = "sudoUsername")]
    pub sudo_username: Option<String>,
    #[serde(rename = "hasSudoPassword")]
    pub has_sudo_password: bool,
    #[serde(rename = "autoSudo")]
    pub auto_sudo: bool,
    #[serde(rename = "allowCredentialRead")]
    pub allow_credential_read: bool,
    pub fingerprint: Option<String>,
    #[serde(rename = "groupId")]
    pub group_id: Option<String>,
    #[serde(rename = "jumpHostId")]
    pub jump_host_id: Option<String>,
    pub tags: Vec<String>,
    pub notes: Option<String>,
    #[serde(rename = "createdAt")]
    pub created_at: String,
    #[serde(rename = "updatedAt")]
    pub updated_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct HostGroup {
    pub id: String,
    pub name: String,
    #[serde(default, rename = "parentId")]
    pub parent_id: Option<String>,
    #[serde(default)]
    pub order: i32,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Snippet {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub category: String,
    pub command: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default, rename = "createdAt", skip_serializing_if = "String::is_empty")]
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TunnelRule {
    pub id: String,
    pub name: String,
    #[serde(rename = "hostId")]
    pub host_id: String,
    pub mode: String,
    #[serde(rename = "localHost")]
    pub local_host: String,
    #[serde(rename = "localPort")]
    pub local_port: u16,
    #[serde(rename = "remoteHost", skip_serializing_if = "Option::is_none")]
    pub remote_host: Option<String>,
    #[serde(rename = "remotePort", skip_serializing_if = "Option::is_none")]
    pub remote_port: Option<u16>,
}

fn default_mcp_policy() -> String {
    "full".to_string()
}

fn default_true() -> bool {
    true
}

/// 解析系统默认下载存放目录（未自定义 `downloadDir` 时使用）。
pub fn default_download_dir() -> PathBuf {
    dirs::download_dir()
        .or_else(|| dirs::home_dir().map(|home| home.join("Downloads")))
        .unwrap_or_else(std::env::temp_dir)
}

/// 返回实际生效的下载存放目录：优先使用用户配置路径，空值回退至系统下载目录。
pub fn effective_download_dir(configured: &str) -> PathBuf {
    let trimmed = configured.trim();
    if trimmed.is_empty() {
        default_download_dir()
    } else {
        PathBuf::from(trimmed)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct AppSettings {
    #[serde(rename = "monitorIntervalMs")]
    pub monitor_interval_ms: u64,
    pub theme: String,
    #[serde(default, rename = "fontSize")]
    pub font_size: u8,
    #[serde(default, rename = "fontFamily")]
    pub font_family: String,
    #[serde(default, rename = "showHiddenFiles")]
    pub show_hidden_files: bool,
    #[serde(default = "default_mcp_policy", rename = "mcpPolicy")]
    pub mcp_policy: String,
    #[serde(default = "default_true", rename = "mcpBlockDangerous")]
    pub mcp_block_dangerous: bool,
    #[serde(default, rename = "downloadDir")]
    pub download_dir: String,
    #[serde(default, rename = "ignoredUpdateVersion")]
    pub ignored_update_version: String,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            monitor_interval_ms: 2500,
            theme: "dark".to_string(),
            font_size: 14,
            font_family: String::new(),
            show_hidden_files: false,
            mcp_policy: default_mcp_policy(),
            mcp_block_dangerous: true,
            download_dir: String::new(),
            ignored_update_version: String::new(),
        }
    }
}

/// `stat` 穿过符号链接。没带权限位时无法分辨类型，仍按普通文件读。
/// 只有类型位是普通文件才打开。管道一读就堵住这条 SFTP，字符设备则没有结束。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReadNode {
    Regular,
    Directory,
    Special,
}
