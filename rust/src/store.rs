use crate::snapshot::Snapshot;
use std::path::PathBuf;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use thiserror::Error;
use uuid::Uuid;
use crate::types::{AppSettings, AuthType, HostGroup, HostRecord, PublicHost, Snippet, TunnelRule};
use crate::util::iso_now;
use crate::vault::{open, seal, VaultError};

#[derive(Debug, Error)]
pub enum StoreError {
    #[error("找不到对应的主机: {0}")]
    HostNotFound(String),
    #[error("跳板机引用存在循环依赖，请检查跳板机设置")]
    CycleDetected(String),
    #[error("已经有别名叫「{0}」的主机了")]
    DuplicateAlias(String),
    #[error("{0}")]
    Invalid(String),
    #[error("Vault 加解密错误: {0}")]
    Vault(#[from] VaultError),
    #[error("序列化/反序列化错误: {0}")]
    Json(#[from] serde_json::Error),
    #[error("IO 存储错误: {0}")]
    Io(#[from] std::io::Error),
}

#[derive(Debug, Default, Serialize, Deserialize)]
struct HostsFilePayload {
    #[serde(default)]
    pub version: u32,
    #[serde(default)]
    pub hosts: Vec<HostRecord>,
    #[serde(default)]
    pub groups: Vec<HostGroup>,
}

pub struct HostStore {
    file: Snapshot,
    key: [u8; 32],
    hosts: Vec<HostRecord>,
    groups: Vec<HostGroup>,
}

impl HostStore {
    pub fn load(path: impl Into<PathBuf>, key: [u8; 32]) -> Result<Self, StoreError> {
        let p: PathBuf = path.into();
        let (file, payload) = Snapshot::load::<HostsFilePayload>(p, false)?;
        if payload.version > 1 {
            return Err(StoreError::Invalid("主机库由较新版本创建，请先升级 TianShell。".into()));
        }
        Ok(Self {
            file,
            key,
            hosts: payload.hosts,
            groups: payload.groups,
        })
    }

    /// 独立客户端必须在使用授权和主机标签前确认持久化版本。
    pub(crate) fn refresh(&mut self) -> Result<(), StoreError> {
        if let Some(path) = self.file.changed_path()? {
            let current = Self::load(path, self.key)?;
            current.file.require_present()?;
            *self = current;
        }
        Ok(())
    }

    pub fn list(&self) -> &[HostRecord] {
        &self.hosts
    }

    pub fn list_public(&self) -> Vec<PublicHost> {
        let mut items: Vec<_> = self.hosts.iter().map(HostRecord::to_public).collect();
        items.sort_by(|a, b| a.alias.to_lowercase().cmp(&b.alias.to_lowercase()));
        items
    }

    pub fn list_groups(&self) -> &[HostGroup] {
        &self.groups
    }

    pub fn list_groups_sorted(&self) -> Vec<HostGroup> {
        let mut groups = self.groups.clone();
        groups.sort_by(|a, b| a.order.cmp(&b.order).then_with(|| a.name.cmp(&b.name)));
        groups
    }

    pub fn save_group(&mut self, name: &str, parent_id: Option<String>) -> Result<HostGroup, StoreError> {
        self.save_group_draft(&json!({ "name": name, "parentId": parent_id }))
    }

    pub fn save_group_draft(&mut self, draft: &Value) -> Result<HostGroup, StoreError> {
        let name = require_text(draft.get("name"), "分组名称", 48)?;
        let id = text_field(draft, "id");
        let parent_present = draft.get("parentId").is_some();
        let parent_id = if parent_present && !draft["parentId"].is_null() {
            draft["parentId"].as_str().map(|s| s.to_string())
        } else if parent_present {
            None
        } else {
            None
        };
        self.check_group_parent(id.as_deref(), parent_id.as_deref())?;
        let order = draft.get("order").map(|v| v.as_i64().and_then(|n| i32::try_from(n).ok())
            .ok_or_else(|| StoreError::Invalid("分组顺序超出范围，请输入有效整数。".into()))).transpose()?;
        if self.group_name_taken(&name, id.as_deref()) {
            return Err(StoreError::Invalid(format!("已经有叫「{name}」的分组了")));
        }
        if let Some(id) = id.clone() {
            if let Some(existing) = self.groups.iter_mut().find(|g| g.id == id) {
                existing.name = name;
                if parent_present {
                    existing.parent_id = parent_id;
                }
                if let Some(order) = order {
                    existing.order = order;
                }
                let group = existing.clone();
                self.persist()?;
                return Ok(group);
            }
        }
        let group = HostGroup {
            id: id.unwrap_or_else(|| Uuid::new_v4().to_string()),
            name,
            parent_id,
            order: order.unwrap_or(self.groups.len() as i32),
        };
        self.groups.push(group.clone());
        self.persist()?;
        Ok(group)
    }

    /// 只允许选择存在且不会形成循环的父分组。
    fn check_group_parent(&self, id: Option<&str>, parent: Option<&str>) -> Result<(), StoreError> {
        let mut next = parent;
        let mut seen = std::collections::HashSet::new();
        while let Some(key) = next {
            if Some(key) == id || !seen.insert(key) {
                return Err(StoreError::Invalid("分组层级出现循环，请重新选择上级分组。".into()));
            }
            next = self.groups.iter().find(|g| g.id == key)
                .ok_or_else(|| StoreError::Invalid("上级分组已不存在，请刷新列表后重试。".into()))?
                .parent_id.as_deref();
        }
        Ok(())
    }

    fn group_name_taken(&self, name: &str, except_id: Option<&str>) -> bool {
        self.groups.iter().any(|group| group.name.eq_ignore_ascii_case(name) && Some(group.id.as_str()) != except_id)
    }

    pub fn delete_group(&mut self, id: &str) -> Result<(), StoreError> {
        let before = self.groups.len();
        self.groups.retain(|g| g.id != id);
        if self.groups.len() == before {
            return Err(StoreError::Invalid("找不到这个分组".into()));
        }
        for child in &mut self.groups {
            if child.parent_id.as_deref() == Some(id) {
                child.parent_id = None;
            }
        }
        for host in &mut self.hosts {
            if host.group_id.as_deref() == Some(id) {
                host.group_id = None;
            }
        }
        self.persist()?;
        Ok(())
    }

    pub fn save(&mut self, mut record: HostRecord) -> Result<HostRecord, StoreError> {
        if record.id.is_empty() {
            record.id = Uuid::new_v4().to_string();
        }
        if let Some(jump_id) = &record.jump_host_id {
            self.check_cycle(&record.id, jump_id)?;
        }
        let now = iso_now();
        if record.created_at.is_empty() {
            record.created_at = now.clone();
        }
        record.updated_at = now;
        if let Some(existing) = self.hosts.iter_mut().find(|h| h.id == record.id) {
            *existing = record.clone();
        } else {
            self.hosts.push(record.clone());
        }
        self.persist()?;
        Ok(record)
    }

    /// 编辑未填写的凭据沿用原值，授权字段独立校验。
    fn sudo_settings(&self, draft: &Value, old: Option<&HostRecord>) -> Result<crate::types::SudoSettings, StoreError> {
        let mut settings = old.map(|h| h.sudo.clone()).unwrap_or_default();
        if draft.get("sudoUsername").is_some() {
            settings.sudo_username = text_field(draft, "sudoUsername");
        }
        if let Some(user) = &settings.sudo_username {
            if user.starts_with('-') || user.len() > 128 || user.chars().any(|c| c.is_control() || c.is_whitespace()) {
                return Err(StoreError::Invalid("sudo 账号格式有误，请检查空格、长度和开头的短横线。".into()));
            }
        }
        if draft["clearSudoPassword"] == true {
            settings.sudo_password = None;
        } else if let Some(password) = draft["sudoPassword"].as_str().filter(|s| !s.is_empty()) {
            if password.contains(['\r', '\n', '\0']) {
                return Err(StoreError::Invalid("sudo 密码中包含换行或空字符，请重新输入。".into()));
            }
            settings.sudo_password = Some(self.seal_secret(password)?);
        }
        settings.auto_sudo = draft["autoSudo"].as_bool().unwrap_or(settings.auto_sudo);
        settings.allow_credential_read = draft["allowCredentialRead"].as_bool().unwrap_or(settings.allow_credential_read);
        Ok(settings)
    }

    /// 验证主机草稿并加密保存凭据。
    pub fn save_draft(&mut self, draft: &Value) -> Result<PublicHost, StoreError> {
        let record = self.prepare_draft(draft)?;
        Ok(self.save(record)?.to_public())
    }

    /// 预检指纹来自后端握手，不接受客户端直接写入。主机与新分组只提交一次。
    pub(crate) fn save_import(&mut self, draft: &Value, group: Option<&str>, fingerprint: Option<String>)
        -> Result<PublicHost, StoreError> {
        let mut record = self.prepare_draft(draft)?;
        record.fingerprint = fingerprint.filter(|fp| !fp.is_empty());
        let previous_len = self.groups.len();
        if let Some(name) = group {
            record.group_id = Some(self.stage_group(name)?);
        }
        let result = self.save(record);
        if result.is_err() {
            self.groups.truncate(previous_len);
        }
        result.map(|h| h.to_public())
    }

    /// 在当前主机事务内解析已有分组或暂存新的顶层分组。
    fn stage_group(&mut self, name: &str) -> Result<String, StoreError> {
        if let Some(found) = self.groups.iter().find(|g| g.id == name || g.name.eq_ignore_ascii_case(name)) {
            return Ok(found.id.clone());
        }
        let name = require_text(Some(&json!(name)), "分组名称", 48)?;
        let id = Uuid::new_v4().to_string();
        let order = i32::try_from(self.groups.len()).map_err(|_| StoreError::Invalid(
            "分组数量超出范围，请整理已有分组。".into()))?;
        self.groups.push(HostGroup { id: id.clone(), name, parent_id: None, order });
        Ok(id)
    }

    /// 先校验并生成记录，避免后续失败时残留部分写入。
    fn prepare_draft(&self, draft: &Value) -> Result<HostRecord, StoreError> {
        let id_opt = text_field(draft, "id");
        let existing = if let Some(id) = &id_opt {
            Some(
                self.hosts
                    .iter()
                    .find(|h| &h.id == id)
                    .cloned()
                    .ok_or_else(|| StoreError::HostNotFound(id.clone()))?,
            )
        } else {
            None
        };
        let alias = require_text(draft.get("alias"), "别名", 64)?;
        let host = require_text(draft.get("host"), "主机地址", 253)?;
        if host.chars().any(char::is_whitespace) {
            return Err(StoreError::Invalid("主机地址里不能有空格".into()));
        }
        let username = require_text(draft.get("username"), "用户名", 128)?;
        if username.chars().any(char::is_whitespace) {
            return Err(StoreError::Invalid("用户名里不能有空格".into()));
        }
        let fallback_port = existing.as_ref().map(|h| h.port).unwrap_or(22);
        let port = if draft.get("port").is_none() {
            fallback_port
        } else {
            parse_port(draft.get("port"), fallback_port)?
        };
        let auth = match draft.get("authType").and_then(|v| v.as_str()) {
            Some("password") => AuthType::Password,
            Some("privateKey") | Some("privatekey") => AuthType::PrivateKey,
            _ => return Err(StoreError::Invalid("认证方式只能是密码或私钥".into())),
        };
        let raw_secret = draft.get("secret").and_then(|v| v.as_str()).unwrap_or("");
        let secret = if !raw_secret.is_empty() {
            if auth == AuthType::PrivateKey && !raw_secret.contains("PRIVATE KEY") {
                return Err(StoreError::Invalid(
                    "私钥需要是 OpenSSH 或 PEM 格式（内容里要有 PRIVATE KEY）".into(),
                ));
            }
            self.seal_secret(raw_secret)?
        } else if existing.as_ref().map(|h| h.auth_type == auth).unwrap_or(false) {
            existing.as_ref().map(|h| h.secret.clone()).unwrap_or_default()
        } else if auth == AuthType::Password {
            return Err(StoreError::Invalid("请填写密码".into()));
        } else {
            return Err(StoreError::Invalid("请填写私钥".into()));
        };
        let passphrase = if auth != AuthType::PrivateKey {
            None
        } else if draft.get("clearPassphrase").and_then(|v| v.as_bool()).unwrap_or(false) {
            None
        } else if let Some(phrase) = draft.get("passphrase").and_then(|v| v.as_str()).filter(|s| !s.is_empty()) {
            Some(self.seal_secret(phrase)?)
        } else {
            existing.as_ref().and_then(|h| h.passphrase.clone())
        };
        let fingerprint = if draft.get("clearFingerprint").and_then(|v| v.as_bool()).unwrap_or(false) {
            None
        } else {
            existing.as_ref().and_then(|h| h.fingerprint.clone())
        };
        let group_id = optional_id(draft, "groupId", existing.as_ref().and_then(|h| h.group_id.clone()));
        let jump_host_id = optional_id(draft, "jumpHostId", existing.as_ref().and_then(|h| h.jump_host_id.clone()));
        let tags = if let Some(arr) = draft.get("tags").and_then(|v| v.as_array()) {
            arr.iter()
                .filter_map(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .collect()
        } else {
            existing.as_ref().map(|h| h.tags.clone()).unwrap_or_default()
        };
        let notes = if draft.get("notes").is_none() {
            existing.as_ref().and_then(|h| h.notes.clone())
        } else if draft["notes"].is_null() {
            None
        } else {
            draft["notes"].as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string)
        };
        let now = iso_now();
        let record = HostRecord {
            id: existing.as_ref().map(|h| h.id.clone()).unwrap_or_else(|| Uuid::new_v4().to_string()),
            alias,
            host,
            port,
            username,
            auth_type: auth,
            secret,
            passphrase,
            sudo: self.sudo_settings(draft, existing.as_ref())?,
            fingerprint,
            group_id,
            jump_host_id,
            tags,
            notes,
            created_at: existing.as_ref().map(|h| h.created_at.clone()).filter(|s| !s.is_empty()).unwrap_or_else(|| now.clone()),
            updated_at: now,
        };
        if self.hosts.iter().any(|h| h.id != record.id && h.alias.eq_ignore_ascii_case(&record.alias)) {
            return Err(StoreError::DuplicateAlias(record.alias));
        }
        Ok(record)
    }

    pub fn set_notes(&mut self, query: &str, notes: Option<String>) -> Result<PublicHost, StoreError> {
        if let Some(text) = notes.as_deref() {
            if crate::redact::contains_secret(text) {
                return Err(StoreError::Invalid("笔记里不能保存私钥、密码或令牌".into()));
            }
            if text.chars().count() > 2000 {
                return Err(StoreError::Invalid("笔记太长了".into()));
            }
        }
        let needle = query.trim();
        if needle.is_empty() {
            return Err(StoreError::Invalid("请指定主机".into()));
        }
        let host = self
            .hosts
            .iter_mut()
            .find(|host| host.id == needle || host.alias.eq_ignore_ascii_case(needle))
            .ok_or_else(|| StoreError::HostNotFound(needle.to_string()))?;
        host.notes = notes.map(|text| text.trim().to_string()).filter(|text| !text.is_empty());
        host.updated_at = iso_now();
        let public = host.to_public();
        self.persist()?;
        Ok(public)
    }

    pub fn delete(&mut self, id: &str) -> Result<bool, StoreError> {
        if self.hosts.iter().any(|h| h.jump_host_id.as_deref() == Some(id)) {
            return Err(StoreError::Invalid("还有主机使用这台跳板机，请先调整它们的跳板设置后再删除。".into()));
        }
        let before = self.hosts.len();
        self.hosts.retain(|h| h.id != id);
        if self.hosts.len() == before {
            return Ok(false);
        }
        self.persist()?;
        Ok(true)
    }

    pub fn remember_fingerprint(&mut self, id: &str, fingerprint: &str) -> Result<bool, StoreError> {
        if fingerprint.is_empty() {
            return Err(StoreError::Invalid("服务器未提供有效指纹，请检查连接。".into()));
        }
        let host = self.hosts.iter_mut().find(|h| h.id == id)
            .ok_or_else(|| StoreError::HostNotFound(id.to_string()))?;
        if let Some(existing) = host.fingerprint.as_deref().filter(|v| !v.is_empty()) {
            if existing != fingerprint {
                return Err(StoreError::Invalid("连接指纹与已保存记录不一致，已停止连接。请核对服务器身份。".into()));
            }
            return Ok(true);
        }
        host.fingerprint = Some(fingerprint.to_string());
        host.updated_at = iso_now();
        self.persist()?;
        Ok(true)
    }

    pub fn seal_secret(&self, plaintext: &str) -> Result<String, StoreError> {
        Ok(seal(&self.key, plaintext)?)
    }

    pub fn open_secret(&self, sealed: &str) -> Result<String, StoreError> {
        Ok(open(&self.key, sealed)?)
    }

    fn check_cycle(&self, target_id: &str, jump_id: &str) -> Result<(), StoreError> {
        let mut curr = Some(jump_id);
        let mut guard = 0;
        while let Some(cid) = curr {
            if cid == target_id || guard > 32 {
                return Err(StoreError::CycleDetected(target_id.to_string()));
            }
            guard += 1;
            let jump = self.hosts.iter().find(|h| h.id == cid)
                .ok_or_else(|| StoreError::Invalid("跳板机已不存在，请重新选择后保存。".into()))?;
            curr = jump.jump_host_id.as_deref();
        }
        Ok(())
    }

    fn persist(&mut self) -> Result<(), StoreError> {
        let payload = HostsFilePayload {
            version: 1,
            hosts: self.hosts.clone(),
            groups: self.groups.clone(),
        };
        if let Err(error) = self.file.commit(&payload) {
            let previous: HostsFilePayload = self.file.previous()?;
            self.hosts = previous.hosts;
            self.groups = previous.groups;
            return Err(error.into());
        }
        Ok(())
    }
}

pub struct SnippetStore {
    file: Snapshot,
    snippets: Vec<Snippet>,
}

impl SnippetStore {
    pub fn load(path: impl Into<PathBuf>) -> Result<Self, StoreError> {
        let p: PathBuf = path.into();
        let (file, snippets) = Snapshot::load::<Vec<Snippet>>(p, true)?;
        Ok(Self { file, snippets })
    }

    pub fn list(&self) -> &[Snippet] {
        &self.snippets
    }

    pub fn save(&mut self, mut snippet: Snippet) -> Result<Snippet, StoreError> {
        if snippet.id.is_empty() {
            snippet.id = Uuid::new_v4().to_string();
        }
        if snippet.created_at.is_empty() {
            snippet.created_at = iso_now();
        }
        if snippet.category.trim().is_empty() {
            snippet.category = "常用".into();
        }
        if let Some(pos) = self.snippets.iter().position(|it| it.id == snippet.id) {
            self.snippets[pos] = snippet.clone();
        } else {
            self.snippets.push(snippet.clone());
        }
        self.file.persist(&mut self.snippets)?;
        Ok(snippet)
    }

    pub fn save_draft(&mut self, draft: &Value) -> Result<Snippet, StoreError> {
        let name = require_text(draft.get("name"), "快捷命令名称", 80)?;
        let command = require_text(draft.get("command"), "快捷命令内容", 8000)?;
        let category = draft
            .get("category")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("常用")
            .to_string();
        let description = draft
            .get("description")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let id = text_field(draft, "id").unwrap_or_default();
        self.save(Snippet {
            id,
            name,
            category,
            command,
            description,
            created_at: String::new(),
        })
    }

    pub fn delete(&mut self, id: &str) -> Result<(), StoreError> {
        let before = self.snippets.len();
        self.snippets.retain(|s| s.id != id);
        if self.snippets.len() == before {
            return Err(StoreError::Invalid("找不到该快捷命令".into()));
        }
        self.file.persist(&mut self.snippets)?;
        Ok(())
    }
}

pub struct SettingsStore {
    file: Snapshot,
    settings: AppSettings,
}

impl SettingsStore {
    pub fn load(path: impl Into<PathBuf>) -> Result<Self, StoreError> {
        let p: PathBuf = path.into();
        let (file, settings) = Snapshot::load(p, false)?;
        let settings = normalize_settings(settings)?;
        Ok(Self { file, settings })
    }

    /// 外部更新策略时重新解析，损坏或删除时禁止继续沿用旧值。
    pub(crate) fn refresh(&mut self) -> Result<(), StoreError> {
        if let Some(path) = self.file.changed_path()? {
            let current = Self::load(path)?;
            current.file.require_present()?;
            *self = current;
        }
        Ok(())
    }

    pub fn get(&self) -> &AppSettings {
        &self.settings
    }

    pub fn update(&mut self, settings: AppSettings) -> Result<AppSettings, StoreError> {
        let next = normalize_settings(settings)?;
        self.file.commit(&next)?;
        self.settings = next;
        Ok(self.settings.clone())
    }

    pub fn apply_patch(&mut self, patch: &Value) -> Result<AppSettings, StoreError> {
        let mut next = self.settings.clone();
        if let Some(theme) = patch.get("theme").and_then(|v| v.as_str()) {
            next.theme = theme.to_string();
        }
        if let Some(size) = patch.get("fontSize").and_then(|v| v.as_u64()) {
            next.font_size = size.min(255) as u8;
        }
        if let Some(family) = patch.get("fontFamily").and_then(|v| v.as_str()) {
            let trimmed = family.trim();
            if has_invalid_font_chars(trimmed) {
                return Err(StoreError::Invalid("字体名称包含非法字符".into()));
            }
            if trimmed.chars().count() > 200 {
                return Err(StoreError::Invalid("字体名称太长了".into()));
            }
            next.font_family = trimmed.to_string();
        }
        if let Some(interval) = patch.get("monitorIntervalMs").and_then(|v| v.as_u64()) {
            next.monitor_interval_ms = interval;
        }
        if let Some(hidden) = patch.get("showHiddenFiles").and_then(|v| v.as_bool()) {
            next.show_hidden_files = hidden;
        }
        if let Some(policy) = patch.get("mcpPolicy").and_then(|v| v.as_str()) {
            next.mcp_policy = policy.to_string();
        }
        if let Some(block_dangerous) = patch.get("mcpBlockDangerous").and_then(|v| v.as_bool()) {
            next.mcp_block_dangerous = block_dangerous;
        }
        if let Some(dir) = patch.get("downloadDir").and_then(|v| v.as_str()) {
            let trimmed = dir.trim();
            if trimmed.contains('\0') {
                return Err(StoreError::Invalid("下载目录路径包含非法字符".into()));
            }
            if trimmed.chars().count() > 512 {
                return Err(StoreError::Invalid("下载目录路径太长了".into()));
            }
            next.download_dir = trimmed.to_string();
        }
        if let Some(ignored) = patch.get("ignoredUpdateVersion").and_then(|v| v.as_str()) {
            let clean = crate::util::normalize_version(ignored);
            if clean.chars().count() > 64 {
                return Err(StoreError::Invalid("忽略的版本号格式无效".into()));
            }
            next.ignored_update_version = clean;
        }
        self.update(next)
    }
}

pub struct TunnelStore {
    file: Snapshot,
    rules: Vec<TunnelRule>,
}

impl TunnelStore {
    pub fn load(path: impl Into<PathBuf>) -> Result<Self, StoreError> {
        let p: PathBuf = path.into();
        let (file, rules) = Snapshot::load::<Vec<TunnelRule>>(p, false)?;
        Ok(Self { file, rules })
    }

    pub fn list(&self) -> &[TunnelRule] {
        &self.rules
    }

    pub fn save_draft(&mut self, draft: &Value) -> Result<TunnelRule, StoreError> {
        let name = require_text(draft.get("name"), "隧道名称", 80)?;
        let host_id = require_text(draft.get("hostId"), "关联 SSH 主机", 80)?;
        let mode = draft.get("mode").and_then(|v| v.as_str()).unwrap_or("");
        if mode != "local" && mode != "remote" && mode != "socks5" {
            return Err(StoreError::Invalid("不支持的隧道模式".into()));
        }
        let local_port = parse_port(draft.get("localPort"), 0)?;
        if local_port == 0 {
            return Err(StoreError::Invalid("本地端口必须是 1 到 65535 的整数".into()));
        }
        let local_host = draft
            .get("localHost")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("127.0.0.1")
            .to_string();
        let (remote_host, remote_port) = if mode == "socks5" {
            (None, None)
        } else {
            let host = draft
                .get("remoteHost")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("127.0.0.1")
                .to_string();
            let port = parse_port(draft.get("remotePort"), 0)?;
            if port == 0 {
                return Err(StoreError::Invalid("目标端口必须是 1 到 65535 的整数".into()));
            }
            (Some(host), Some(port))
        };
        let rule = TunnelRule {
            id: text_field(draft, "id").unwrap_or_else(|| Uuid::new_v4().to_string()),
            name,
            host_id,
            mode: mode.to_string(),
            local_host,
            local_port,
            remote_host,
            remote_port,
        };
        if let Some(pos) = self.rules.iter().position(|r| r.id == rule.id) {
            self.rules[pos] = rule.clone();
        } else {
            self.rules.push(rule.clone());
        }
        self.file.persist(&mut self.rules)?;
        Ok(rule)
    }

    pub fn delete(&mut self, id: &str) -> Result<(), StoreError> {
        let before = self.rules.len();
        self.rules.retain(|r| r.id != id);
        if self.rules.len() == before {
            return Err(StoreError::Invalid("找不到该隧道规则".into()));
        }
        self.file.persist(&mut self.rules)?;
        Ok(())
    }
}

fn normalize_settings(mut settings: AppSettings) -> Result<AppSettings, StoreError> {
    if settings.theme != "light" {
        settings.theme = "dark".into();
    }
    if !(11..=22).contains(&settings.font_size) {
        settings.font_size = 14;
    }
    let font_family = settings.font_family.trim().to_string();
    if has_invalid_font_chars(&font_family) || font_family.chars().count() > 200 {
        return Err(StoreError::Invalid("字体名称无效，请检查设置中的字体名称或清空该字段。".into()));
    }
    settings.font_family = font_family;
    if !(1000..=10_000).contains(&settings.monitor_interval_ms) {
        settings.monitor_interval_ms = 2500;
    }
    if !matches!(settings.mcp_policy.as_str(), "full" | "readonly" | "paused") {
        return Err(StoreError::Invalid("无法识别 MCP 权限策略，请选择 full、readonly 或 paused。".into()));
    }
    settings.download_dir = settings.download_dir.trim().to_string();
    settings.ignored_update_version = crate::util::normalize_version(&settings.ignored_update_version);
    Ok(settings)
}

fn has_invalid_font_chars(value: &str) -> bool {
    value
        .chars()
        .any(|c| c == '\0' || c == '\r' || c == '\n' || c == ';' || c == '{' || c == '}')
}

fn require_text(value: Option<&Value>, label: &str, max: usize) -> Result<String, StoreError> {
    let text = value.and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    if text.is_empty() {
        return Err(StoreError::Invalid(format!("请填写{label}")));
    }
    if text.chars().count() > max {
        return Err(StoreError::Invalid(format!("{label}太长了")));
    }
    Ok(text)
}

fn text_field(draft: &Value, key: &str) -> Option<String> {
    draft.get(key).and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string)
}

fn optional_id(draft: &Value, key: &str, previous: Option<String>) -> Option<String> {
    match draft.get(key) {
        None => previous,
        Some(value) if value.is_null() => None,
        Some(value) => value.as_str().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string),
    }
}

fn parse_port(value: Option<&Value>, fallback: u16) -> Result<u16, StoreError> {
    let Some(value) = value else {
        return Ok(fallback);
    };
    if value.is_null() {
        return Ok(fallback);
    }
    let port = value
        .as_u64()
        .ok_or_else(|| StoreError::Invalid("端口需要是 1 到 65535 的整数".into()))?;
    if (1..=65535).contains(&port) {
        Ok(port as u16)
    } else {
        Err(StoreError::Invalid("端口需要是 1 到 65535 的整数".into()))
    }
}
