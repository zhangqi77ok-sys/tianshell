//! 应用自动更新引擎：检查 GitHub Releases 最新版本、流式下载安装包、校验完整性并触发 Windows 静默覆盖安装。

use std::cmp::Ordering as CmpOrdering;
use std::fs::File;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};

use crate::transfer::SpeedMeter;
use crate::VERSION;

pub const GITHUB_LATEST_RELEASE_API: &str =
    "https://api.github.com/repos/zhangqi77ok-sys/tianshell/releases/latest";
const ALLOWED_DOWNLOAD_PREFIX: &str =
    "https://github.com/zhangqi77ok-sys/tianshell/releases/download/";
const ALLOWED_HTML_PREFIX: &str =
    "https://github.com/zhangqi77ok-sys/tianshell/releases/";
const DEFAULT_RELEASES_HTML: &str =
    "https://github.com/zhangqi77ok-sys/tianshell/releases";
const POLL_PROGRESS_INTERVAL: Duration = Duration::from_millis(120);
const HASH_BUFFER_BYTES: usize = 64 * 1024;
const MAX_RELEASE_NOTES_CHARS: usize = 32_000;

/// 已解析的语义化版本（支持可选预发布后缀，如 `0.0.2-rc.1`）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SemVer {
    pub major: u64,
    pub minor: u64,
    pub patch: u64,
    pub pre: Vec<String>,
}

/// 标准化版本号字符串（去除前后空白及 `v`/`V` 前缀）。
pub fn normalize_version(raw: &str) -> String {
    let trimmed = raw.trim();
    trimmed
        .strip_prefix('v')
        .or_else(|| trimmed.strip_prefix('V'))
        .unwrap_or(trimmed)
        .trim()
        .to_string()
}

/// 解析语义化版本号，非法格式返回 `None`。
pub fn parse_semver(raw: &str) -> Option<SemVer> {
    let clean = normalize_version(raw);
    let no_build = clean.split('+').next().unwrap_or("");
    let (core, pre_part) = match no_build.split_once('-') {
        Some((c, p)) => (c, Some(p)),
        None => (no_build, None),
    };
    let mut nums = core.split('.');
    let major = nums.next()?.parse::<u64>().ok()?;
    let minor = nums.next()?.parse::<u64>().ok()?;
    let patch = nums.next()?.parse::<u64>().ok()?;
    if nums.next().is_some() {
        return None;
    }
    let pre = match pre_part {
        Some(p) if !p.is_empty() => {
            let parts: Vec<String> = p.split('.').map(str::to_string).collect();
            if parts.iter().any(|s| s.is_empty()) {
                return None;
            }
            parts
        }
        Some(_) => return None,
        None => Vec::new(),
    };
    Some(SemVer { major, minor, patch, pre })
}

impl Ord for SemVer {
    fn cmp(&self, other: &Self) -> CmpOrdering {
        (self.major, self.minor, self.patch)
            .cmp(&(other.major, other.minor, other.patch))
            .then_with(|| compare_prerelease(&self.pre, &other.pre))
    }
}

impl PartialOrd for SemVer {
    fn partial_cmp(&self, other: &Self) -> Option<CmpOrdering> {
        Some(self.cmp(other))
    }
}

fn compare_prerelease(a: &[String], b: &[String]) -> CmpOrdering {
    match (a.is_empty(), b.is_empty()) {
        (true, true) => CmpOrdering::Equal,
        (true, false) => CmpOrdering::Greater,
        (false, true) => CmpOrdering::Less,
        (false, false) => {
            for (x, y) in a.iter().zip(b.iter()) {
                let ord = match (x.parse::<u64>(), y.parse::<u64>()) {
                    (Ok(nx), Ok(ny)) => nx.cmp(&ny),
                    (Ok(_), Err(_)) => CmpOrdering::Less,
                    (Err(_), Ok(_)) => CmpOrdering::Greater,
                    (Err(_), Err(_)) => x.cmp(y),
                };
                if ord != CmpOrdering::Equal {
                    return ord;
                }
            }
            a.len().cmp(&b.len())
        }
    }
}

/// 判断候选版本是否严格高于当前版本。
pub fn is_newer_version(current: &str, candidate: &str) -> bool {
    match (parse_semver(current), parse_semver(candidate)) {
        (Some(cur), Some(next)) => next > cur,
        _ => false,
    }
}

/// 校验安装包下载地址是否严格属于官方 GitHub Release 路径，防止任意跳转或第三方劫持。
pub fn is_allowed_download_url(url: &str) -> bool {
    let trimmed = url.trim();
    if !trimmed.starts_with(ALLOWED_DOWNLOAD_PREFIX) {
        return false;
    }
    !trimmed.chars().any(|ch| ch.is_control() || ch.is_whitespace())
}

/// 从 GitHub Release 响应 JSON 中提取出的规范化版本信息。
#[derive(Debug, Clone)]
pub struct ReleaseInfo {
    pub version: String,
    pub release_name: String,
    pub notes: String,
    pub published_at: Option<String>,
    pub html_url: String,
    pub asset_name: Option<String>,
    pub asset_url: Option<String>,
    pub asset_size: u64,
    pub checksum_url: Option<String>,
}

/// 解析 GitHub `/releases/latest` JSON，提取 Windows 安装包及其可选 `.sha256` 校验资产。
pub fn parse_github_release(raw_json: &str) -> Result<ReleaseInfo, String> {
    let val: Value = serde_json::from_str(raw_json)
        .map_err(|err| format!("解析更新元数据失败: {err}"))?;
    if val.get("draft").and_then(Value::as_bool).unwrap_or(false)
        || val.get("prerelease").and_then(Value::as_bool).unwrap_or(false)
    {
        return Err("最新 Release 为草稿或预发布版本，跳过自动推送".into());
    }
    let tag = val
        .get("tag_name")
        .and_then(Value::as_str)
        .map(normalize_version)
        .filter(|s| parse_semver(s).is_some())
        .ok_or_else(|| "Release 缺少合法的语义化版本号".to_string())?;
    let release_name = val
        .get("name")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| format!("TianShell v{tag}"));
    let raw_notes = val.get("body").and_then(Value::as_str).unwrap_or("").trim();
    let notes: String = raw_notes.chars().take(MAX_RELEASE_NOTES_CHARS).collect();
    let published_at = val
        .get("published_at")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let html_url = val
        .get("html_url")
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|u| u.starts_with(ALLOWED_HTML_PREFIX))
        .unwrap_or(DEFAULT_RELEASES_HTML)
        .to_string();

    let (asset_name, asset_url, asset_size, checksum_url) = pick_release_assets(&val);
    Ok(ReleaseInfo {
        version: tag,
        release_name,
        notes,
        published_at,
        html_url,
        asset_name,
        asset_url,
        asset_size,
        checksum_url,
    })
}

fn pick_release_assets(val: &Value) -> (Option<String>, Option<String>, u64, Option<String>) {
    let Some(assets) = val.get("assets").and_then(Value::as_array) else {
        return (None, None, 0, None);
    };
    // 优先匹配 TianShell-Setup-*.exe，其次回退到任意 .exe 安装包，并强制校验官方下载域名白名单
    let installer = assets
        .iter()
        .find(|a| {
            let name = a.get("name").and_then(Value::as_str).unwrap_or("").to_ascii_lowercase();
            let url = a.get("browser_download_url").and_then(Value::as_str).unwrap_or("");
            name.starts_with("tianshell-setup-") && name.ends_with(".exe") && is_allowed_download_url(url)
        })
        .or_else(|| {
            assets.iter().find(|a| {
                let name = a.get("name").and_then(Value::as_str).unwrap_or("").to_ascii_lowercase();
                let url = a.get("browser_download_url").and_then(Value::as_str).unwrap_or("");
                name.ends_with(".exe") && is_allowed_download_url(url)
            })
        });
    let Some(inst) = installer else {
        return (None, None, 0, None);
    };
    let name = inst.get("name").and_then(Value::as_str).unwrap_or("").to_string();
    let url = inst.get("browser_download_url").and_then(Value::as_str).unwrap_or("").to_string();
    let size = inst.get("size").and_then(Value::as_u64).unwrap_or(0);
    let wanted_sha = format!("{name}.sha256").to_ascii_lowercase();
    let checksum_url = assets.iter().find_map(|a| {
        let aname = a.get("name").and_then(Value::as_str).unwrap_or("").to_ascii_lowercase();
        let aurl = a.get("browser_download_url").and_then(Value::as_str).unwrap_or("");
        if (aname == wanted_sha || aname == "sha256sums.txt") && is_allowed_download_url(aurl) {
            Some(aurl.to_string())
        } else {
            None
        }
    });
    (Some(name), Some(url), size, checksum_url)
}

/// 从 `.sha256` 或 `SHA256SUMS.txt` 文本中解析目标文件的 64 位十六进制 SHA-256 摘要。
pub fn parse_sha256_for_asset(text: &str, asset_name: &str) -> Option<String> {
    let target = asset_name.trim().to_ascii_lowercase();
    let mut fallback: Option<String> = None;
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let Some(hash) = parts.next() else { continue };
        if !is_hex_sha256(hash) {
            continue;
        }
        match parts.next() {
            Some(file) => {
                let clean_file = file.trim_start_matches('*').to_ascii_lowercase();
                if clean_file == target || clean_file.ends_with(&format!("/{target}")) {
                    return Some(hash.to_ascii_lowercase());
                }
            }
            None => {
                if fallback.is_none() {
                    fallback = Some(hash.to_ascii_lowercase());
                }
            }
        }
    }
    fallback
}

fn is_hex_sha256(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

/// 校验下载完成的安装包：大小一致、具备 Windows PE `MZ` 魔数，且在提供摘要时比对 SHA-256。
pub fn verify_installer_file(
    path: &Path,
    expected_size: u64,
    expected_sha256: Option<&str>,
) -> Result<(), String> {
    let meta = std::fs::metadata(path).map_err(|err| format!("读取安装包失败: {err}"))?;
    if meta.len() < 2 {
        return Err("下载的安装包为空或已损坏".into());
    }
    if expected_size > 0 && meta.len() != expected_size {
        return Err(format!(
            "安装包大小校验失败（期望 {} 字节，实际 {} 字节）",
            expected_size,
            meta.len()
        ));
    }
    let mut file = File::open(path).map_err(|err| format!("打开安装包失败: {err}"))?;
    let mut buf = vec![0u8; HASH_BUFFER_BYTES];
    let first = file.read(&mut buf).map_err(|err| format!("读取安装包头失败: {err}"))?;
    if first < 2 || &buf[..2] != b"MZ" {
        return Err("安装包文件头无效（非合法 Windows 可执行安装包）".into());
    }
    if let Some(wanted) = expected_sha256 {
        let mut hasher = Sha256::new();
        hasher.update(&buf[..first]);
        loop {
            let n = file.read(&mut buf).map_err(|err| format!("计算安装包校验和失败: {err}"))?;
            if n == 0 {
                break;
            }
            hasher.update(&buf[..n]);
        }
        let actual = crate::util::hex_encode(&hasher.finalize());
        if !actual.eq_ignore_ascii_case(wanted) {
            return Err("安装包 SHA-256 完整性校验失败，已中止安装".into());
        }
    }
    Ok(())
}

/// 面向前端展示与 WS 推送的更新状态快照。
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateSnapshot {
    pub current_version: String,
    pub latest_version: Option<String>,
    pub has_update: bool,
    pub ignored: bool,
    pub can_auto_install: bool,
    pub phase: String,
    pub release_name: Option<String>,
    pub notes: String,
    pub published_at: Option<String>,
    pub html_url: Option<String>,
    pub asset_name: Option<String>,
    pub asset_size: u64,
    pub downloaded: u64,
    pub speed_bps: u64,
    pub error: Option<String>,
    pub checked_at: Option<u64>,
}

impl UpdateSnapshot {
    fn idle(current_version: &str) -> Self {
        Self {
            current_version: current_version.to_string(),
            latest_version: None,
            has_update: false,
            ignored: false,
            can_auto_install: false,
            phase: "idle".into(),
            release_name: None,
            notes: String::new(),
            published_at: None,
            html_url: None,
            asset_name: None,
            asset_size: 0,
            downloaded: 0,
            speed_bps: 0,
            error: None,
            checked_at: None,
        }
    }
}

#[derive(Debug)]
struct InnerState {
    snapshot: UpdateSnapshot,
    asset_url: Option<String>,
    checksum_url: Option<String>,
    active_cancel: Option<Arc<AtomicBool>>,
}

/// 线程安全的更新状态管理器：隔离最新检查结果、下载任务互斥与取消令牌。
pub struct UpdateManager {
    current_version: String,
    api_url: String,
    updates_dir: PathBuf,
    inner: Mutex<InnerState>,
}

impl UpdateManager {
    pub fn new(updates_dir: PathBuf) -> Self {
        Self::with_config(VERSION.to_string(), GITHUB_LATEST_RELEASE_API.to_string(), updates_dir)
    }

    pub fn with_config(current_version: String, api_url: String, updates_dir: PathBuf) -> Self {
        let snap = UpdateSnapshot::idle(&current_version);
        Self {
            current_version,
            api_url,
            updates_dir,
            inner: Mutex::new(InnerState {
                snapshot: snap,
                asset_url: None,
                checksum_url: None,
                active_cancel: None,
            }),
        }
    }

    pub fn snapshot(&self, ignored_version: &str) -> UpdateSnapshot {
        let mut snap = self.inner.lock().unwrap_or_else(|e| e.into_inner()).snapshot.clone();
        snap.ignored = is_version_ignored(snap.latest_version.as_deref(), ignored_version);
        snap
    }

    /// 标记已忽略指定版本后同步更新内存态快照。
    pub fn mark_ignored(&self, ignored_version: &str) -> UpdateSnapshot {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.snapshot.ignored =
            is_version_ignored(guard.snapshot.latest_version.as_deref(), ignored_version);
        guard.snapshot.clone()
    }

    /// 检查 GitHub Releases 最新版本；若当前正在下载或安装，则直接返回当前进度快照不打断流程。
    pub fn check_latest(&self, ignored_version: &str) -> Result<UpdateSnapshot, String> {
        {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            if matches!(guard.snapshot.phase.as_str(), "downloading" | "verifying" | "installing") {
                return Ok(guard.snapshot.clone());
            }
            guard.snapshot.phase = "checking".into();
            guard.snapshot.error = None;
        }

        let body = match fetch_text_url(&self.api_url, 15) {
            Ok(text) => text,
            Err(err) => {
                let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
                guard.snapshot.phase = "error".into();
                guard.snapshot.error = Some(err.clone());
                return Err(err);
            }
        };
        let info = match parse_github_release(&body) {
            Ok(info) => info,
            Err(err) => {
                let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
                guard.snapshot.phase = "error".into();
                guard.snapshot.error = Some(err.clone());
                return Err(err);
            }
        };
        Ok(self.apply_release_info(info, ignored_version))
    }

    /// 将已解析的 Release 信息写入状态机（独立纯方法，方便单测直接覆盖）。
    pub fn apply_release_info(&self, info: ReleaseInfo, ignored_version: &str) -> UpdateSnapshot {
        let has_update = is_newer_version(&self.current_version, &info.version);
        let ignored = has_update && is_version_ignored(Some(&info.version), ignored_version);
        let can_auto = cfg!(target_os = "windows") && info.asset_url.is_some();
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.asset_url = info.asset_url;
        guard.checksum_url = info.checksum_url;
        guard.snapshot = UpdateSnapshot {
            current_version: self.current_version.clone(),
            latest_version: Some(info.version),
            has_update,
            ignored,
            can_auto_install: can_auto,
            phase: if has_update { "available".into() } else { "up_to_date".into() },
            release_name: Some(info.release_name),
            notes: info.notes,
            published_at: info.published_at,
            html_url: Some(info.html_url),
            asset_name: info.asset_name,
            asset_size: info.asset_size,
            downloaded: 0,
            speed_bps: 0,
            error: None,
            checked_at: Some(now),
        };
        guard.snapshot.clone()
    }

    /// 预占下载任务并返回执行所需参数（防并发重复下载，且只使用后端已解析的白名单 URL）。
    pub fn begin_install(&self) -> Result<InstallJob, String> {
        if !cfg!(target_os = "windows") {
            return Err("当前平台暂不支持自动静默安装，请前往 GitHub Release 页面手动下载".into());
        }
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if matches!(guard.snapshot.phase.as_str(), "downloading" | "verifying" | "installing") {
            return Err("更新任务正在进行中".into());
        }
        if !guard.snapshot.has_update {
            return Err("当前已是最新版本，无需更新".into());
        }
        let asset_url = guard
            .asset_url
            .clone()
            .filter(|u| is_allowed_download_url(u))
            .ok_or_else(|| "该版本未附带受信任的 Windows 安装包，请手动前往 GitHub 下载".to_string())?;
        let asset_name = guard
            .snapshot
            .asset_name
            .clone()
            .unwrap_or_else(|| "TianShell-Setup.exe".into());
        let asset_size = guard.snapshot.asset_size;
        let checksum_url = guard.checksum_url.clone().filter(|u| is_allowed_download_url(u));
        let cancel = Arc::new(AtomicBool::new(false));
        guard.active_cancel = Some(cancel.clone());
        guard.snapshot.phase = "downloading".into();
        guard.snapshot.downloaded = 0;
        guard.snapshot.speed_bps = 0;
        guard.snapshot.error = None;
        Ok(InstallJob {
            asset_name,
            asset_url,
            asset_size,
            checksum_url,
            updates_dir: self.updates_dir.clone(),
            cancel,
            snapshot: guard.snapshot.clone(),
        })
    }

    /// 取消进行中的安装包下载。
    pub fn cancel_install(&self) -> bool {
        let guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(cancel) = &guard.active_cancel {
            cancel.store(true, Ordering::Relaxed);
            return true;
        }
        false
    }

    /// 更新下载进度并返回最新快照供 WS 推送。
    pub fn update_progress(&self, downloaded: u64, speed_bps: u64) -> UpdateSnapshot {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.snapshot.downloaded = downloaded;
        guard.snapshot.speed_bps = speed_bps;
        guard.snapshot.clone()
    }

    /// 切换阶段（如 `verifying` / `installing` / `available` / `error`）并在终态释放取消令牌。
    pub fn transition(&self, phase: &str, error: Option<String>, clear_cancel: bool) -> UpdateSnapshot {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.snapshot.phase = phase.into();
        guard.snapshot.error = error;
        if phase == "available" {
            guard.snapshot.downloaded = 0;
            guard.snapshot.speed_bps = 0;
        }
        if clear_cancel {
            guard.active_cancel = None;
        }
        guard.snapshot.clone()
    }
}

/// 已经过预校验的安装下载作业上下文。
pub struct InstallJob {
    pub asset_name: String,
    pub asset_url: String,
    pub asset_size: u64,
    pub checksum_url: Option<String>,
    pub updates_dir: PathBuf,
    pub cancel: Arc<AtomicBool>,
    pub snapshot: UpdateSnapshot,
}

fn is_version_ignored(latest: Option<&str>, ignored_version: &str) -> bool {
    let ign = normalize_version(ignored_version);
    if ign.is_empty() {
        return false;
    }
    latest.map(|v| normalize_version(v) == ign).unwrap_or(false)
}

/// 解析默认更新暂存目录（优先 `%LOCALAPPDATA%\TianShell\updates`，回退系统临时目录）。
pub fn default_updates_dir() -> PathBuf {
    if let Some(local) = dirs::data_local_dir() {
        return local.join("TianShell").join("updates");
    }
    std::env::temp_dir().join("tianshell-updates")
}

/// 执行完整的下载 -> 完整性校验 -> 原子重命名流程，成功后返回本地 `.exe` 安装包路径。
pub fn download_and_verify_installer(
    job: &InstallJob,
    mut on_progress: impl FnMut(u64, u64),
    mut on_verifying: impl FnMut(),
) -> Result<PathBuf, DownloadErr> {
    std::fs::create_dir_all(&job.updates_dir)
        .map_err(|err| DownloadErr::Failed(format!("无法创建更新缓存目录: {err}")))?;
    let safe_name = crate::transfer::sanitize_local_filename(&job.asset_name);
    let part_path = job
        .updates_dir
        .join(format!("{safe_name}.{}.part", uuid::Uuid::new_v4().simple()));
    let final_path = job.updates_dir.join(&safe_name);

    let dl_res = download_url_to_file(&job.asset_url, &part_path, &job.cancel, &mut on_progress);
    if let Err(err) = dl_res {
        let _ = std::fs::remove_file(&part_path);
        return Err(err);
    }

    on_verifying();
    let expected_sha = match &job.checksum_url {
        Some(url) => {
            let text = fetch_text_url(url, 15).map_err(|err| {
                let _ = std::fs::remove_file(&part_path);
                DownloadErr::Failed(format!("拉取 SHA-256 校验文件失败: {err}"))
            })?;
            let parsed = parse_sha256_for_asset(&text, &job.asset_name).ok_or_else(|| {
                let _ = std::fs::remove_file(&part_path);
                DownloadErr::Failed("SHA-256 校验文件格式异常或未包含目标安装包摘要".into())
            })?;
            Some(parsed)
        }
        None => None,
    };

    if let Err(err) = verify_installer_file(&part_path, job.asset_size, expected_sha.as_deref()) {
        let _ = std::fs::remove_file(&part_path);
        return Err(DownloadErr::Failed(err));
    }

    if final_path.exists() {
        let _ = std::fs::remove_file(&final_path);
    }
    std::fs::rename(&part_path, &final_path).map_err(|err| {
        let _ = std::fs::remove_file(&part_path);
        DownloadErr::Failed(format!("保存安装包失败: {err}"))
    })?;
    Ok(final_path)
}

#[derive(Debug)]
pub enum DownloadErr {
    Cancelled,
    Failed(String),
}

#[cfg(any(target_os = "windows", test))]
const PS_FETCH_SCRIPT: &str = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor 3072 -bor 12288
Add-Type -AssemblyName System.Net.Http
$handler = New-Object System.Net.Http.HttpClientHandler
$handler.UseProxy = $true
$handler.AllowAutoRedirect = $true
$client = New-Object System.Net.Http.HttpClient($handler)
$client.Timeout = [TimeSpan]::FromSeconds([int]$env:TIANSHELL_UPD_TIMEOUT)
$client.DefaultRequestHeaders.UserAgent.ParseAdd('TianShell/' + $env:TIANSHELL_UPD_VER)
$client.DefaultRequestHeaders.Accept.ParseAdd('application/vnd.github+json')
try {
  $resp = $client.GetAsync($env:TIANSHELL_UPD_URL).GetAwaiter().GetResult()
  if (-not $resp.IsSuccessStatusCode) {
    [Console]::Error.WriteLine('HTTP ' + [int]$resp.StatusCode + ' ' + $resp.ReasonPhrase)
    exit 2
  }
  $text = $resp.Content.ReadAsStringAsync().GetAwaiter().GetResult()
  [Console]::Out.Write($text)
} catch {
  [Console]::Error.WriteLine($_.Exception.GetBaseException().Message)
  exit 1
} finally {
  $client.Dispose()
  $handler.Dispose()
}
"#;

#[cfg(any(target_os = "windows", test))]
const PS_DOWNLOAD_SCRIPT: &str = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor 3072 -bor 12288
Add-Type -AssemblyName System.Net.Http
$handler = New-Object System.Net.Http.HttpClientHandler
$handler.UseProxy = $true
$handler.AllowAutoRedirect = $true
$client = New-Object System.Net.Http.HttpClient($handler)
$client.Timeout = [TimeSpan]::FromMinutes(20)
$client.DefaultRequestHeaders.UserAgent.ParseAdd('TianShell/' + $env:TIANSHELL_UPD_VER)
try {
  $resp = $client.GetAsync($env:TIANSHELL_UPD_URL, [System.Net.Http.HttpCompletionOption]::ResponseHeadersRead).GetAwaiter().GetResult()
  if (-not $resp.IsSuccessStatusCode) {
    [Console]::Error.WriteLine('HTTP ' + [int]$resp.StatusCode + ' ' + $resp.ReasonPhrase)
    exit 2
  }
  $inStream = $resp.Content.ReadAsStreamAsync().GetAwaiter().GetResult()
  $outStream = [System.IO.File]::Open($env:TIANSHELL_UPD_OUT, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write, [System.IO.FileShare]::Read)
  try {
    $buf = New-Object byte[] 65536
    while (($n = $inStream.Read($buf, 0, $buf.Length)) -gt 0) {
      $outStream.Write($buf, 0, $n)
    }
    $outStream.Flush()
  } finally {
    $outStream.Dispose()
    $inStream.Dispose()
  }
} catch {
  [Console]::Error.WriteLine($_.Exception.GetBaseException().Message)
  exit 1
} finally {
  $client.Dispose()
  $handler.Dispose()
}
"#;

#[cfg(any(target_os = "windows", test))]
const PS_APPLY_INSTALLER_SCRIPT: &str = r#"
$ErrorActionPreference = 'SilentlyContinue'
$parentPid = [int]$env:TIANSHELL_UPD_PID
for ($i = 0; $i -lt 50; $i++) {
  if (-not (Get-Process -Id $parentPid -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Milliseconds 150
}
if (Get-Process -Id $parentPid -ErrorAction SilentlyContinue) {
  Stop-Process -Id $parentPid -Force -ErrorAction SilentlyContinue
  Start-Sleep -Milliseconds 500
} else {
  Start-Sleep -Milliseconds 350
}
$installer = $env:TIANSHELL_UPD_INSTALLER
$proc = Start-Process -FilePath $installer -ArgumentList '/S' -Wait -PassThru
$regKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\TianShell'
$instDir = (Get-ItemProperty -Path $regKey -Name 'InstallLocation' -ErrorAction SilentlyContinue).InstallLocation
$targetExe = if ($instDir) { Join-Path $instDir 'tianshell.exe' } else { Join-Path $env:LOCALAPPDATA 'Programs\TianShell\tianshell.exe' }
if (-not (Test-Path -LiteralPath $targetExe)) {
  $targetExe = $env:TIANSHELL_UPD_FALLBACK_EXE
}
if ($proc -and $proc.ExitCode -eq 0) {
  Remove-Item -LiteralPath $installer -Force -ErrorAction SilentlyContinue
} elseif ($env:APPDATA) {
  $logDir = Join-Path $env:APPDATA 'tianshell'
  New-Item -ItemType Directory -Force -Path $logDir | Out-Null
  $code = if ($proc) { $proc.ExitCode } else { -1 }
  Add-Content -Path (Join-Path $logDir 'debug.log') -Value ('[auto-update] silent installer exited with code ' + $code)
}
if ($targetExe -and (Test-Path -LiteralPath $targetExe)) {
  Start-Process -FilePath $targetExe
}
"#;

/// 拉取 HTTPS 文本响应（Windows 使用 `.NET HttpClient` 继承系统代理与根证书；非 Windows 使用 `curl`）。
pub fn fetch_text_url(url: &str, timeout_secs: u64) -> Result<String, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let output = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", PS_FETCH_SCRIPT])
            .env("TIANSHELL_UPD_URL", url)
            .env("TIANSHELL_UPD_TIMEOUT", timeout_secs.to_string())
            .env("TIANSHELL_UPD_VER", VERSION)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|err| format!("无法执行更新检查: {err}"))?;
        if !output.status.success() {
            let err_msg = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(if err_msg.is_empty() {
                "检查更新网络请求失败".into()
            } else {
                format!("检查更新失败: {err_msg}")
            });
        }
        Ok(String::from_utf8_lossy(&output.stdout).to_string())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let output = std::process::Command::new("curl")
            .args([
                "-fsSL",
                "--connect-timeout",
                "15",
                "--max-time",
                &timeout_secs.to_string(),
                "-H",
                "Accept: application/vnd.github+json",
                "-A",
                &format!("TianShell/{VERSION}"),
                url,
            ])
            .output()
            .map_err(|err| format!("无法调用 curl 检查更新: {err}"))?;
        if !output.status.success() {
            let err_msg = String::from_utf8_lossy(&output.stderr).trim().to_string();
            return Err(if err_msg.is_empty() {
                "检查更新网络请求失败".into()
            } else {
                format!("检查更新失败: {err_msg}")
            });
        }
        Ok(String::from_utf8_lossy(&output.stdout).to_string())
    }
}

/// 将官方安装包流式下载到 `.part` 文件，同时每 120ms 上报字节进度与速率并响应取消信号。
fn download_url_to_file(
    url: &str,
    dest: &Path,
    cancel: &AtomicBool,
    on_progress: &mut impl FnMut(u64, u64),
) -> Result<(), DownloadErr> {
    let mut child = spawn_download_process(url, dest).map_err(DownloadErr::Failed)?;
    let mut meter = SpeedMeter::new(Instant::now());
    loop {
        if cancel.load(Ordering::Relaxed) {
            let _ = child.kill();
            let _ = child.wait();
            return Err(DownloadErr::Cancelled);
        }
        let downloaded = std::fs::metadata(dest).map(|m| m.len()).unwrap_or(0);
        let speed = meter.sample(downloaded, Instant::now());
        on_progress(downloaded, speed);

        match child.try_wait() {
            Ok(Some(status)) => {
                if status.success() {
                    let final_len = std::fs::metadata(dest).map(|m| m.len()).unwrap_or(downloaded);
                    on_progress(final_len, speed);
                    return Ok(());
                }
                let mut stderr = String::new();
                if let Some(mut pipe) = child.stderr.take() {
                    let _ = pipe.read_to_string(&mut stderr);
                }
                let msg = stderr.trim();
                return Err(DownloadErr::Failed(if msg.is_empty() {
                    "下载安装包失败，请检查网络连接".into()
                } else {
                    format!("下载安装包失败: {msg}")
                }));
            }
            Ok(None) => std::thread::sleep(POLL_PROGRESS_INTERVAL),
            Err(err) => {
                let _ = child.kill();
                return Err(DownloadErr::Failed(format!("监控下载进程失败: {err}")));
            }
        }
    }
}

fn spawn_download_process(url: &str, dest: &Path) -> Result<std::process::Child, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", PS_DOWNLOAD_SCRIPT])
            .env("TIANSHELL_UPD_URL", url)
            .env("TIANSHELL_UPD_OUT", dest)
            .env("TIANSHELL_UPD_VER", VERSION)
            .stderr(std::process::Stdio::piped())
            .stdout(std::process::Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|err| format!("启动下载任务失败: {err}"))
    }
    #[cfg(not(target_os = "windows"))]
    {
        std::process::Command::new("curl")
            .args([
                "-fsSL",
                "--connect-timeout",
                "15",
                "-A",
                &format!("TianShell/{VERSION}"),
                "-o",
            ])
            .arg(dest)
            .arg(url)
            .stderr(std::process::Stdio::piped())
            .stdout(std::process::Stdio::null())
            .spawn()
            .map_err(|err| format!("启动 curl 下载失败: {err}"))
    }
}

/// 以完全脱离当前进程树的方式启动 Windows 静默安装守护流程：
/// 等待当前 TianShell 优雅退出 -> 执行 `/S` 静默覆盖安装 -> 成功后清理安装包并自动重启新版。
pub fn launch_detached_silent_installer(installer_path: &Path) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        let current_exe = std::env::current_exe().unwrap_or_default();
        let pid = std::process::id();
        std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-WindowStyle", "Hidden", "-Command", PS_APPLY_INSTALLER_SCRIPT])
            .env("TIANSHELL_UPD_INSTALLER", installer_path)
            .env("TIANSHELL_UPD_PID", pid.to_string())
            .env("TIANSHELL_UPD_FALLBACK_EXE", current_exe)
            .stdin(std::process::Stdio::null())
            .stdout(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .creation_flags(CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP)
            .spawn()
            .map_err(|err| format!("启动安装守护程序失败: {err}"))?;
        Ok(())
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = installer_path;
        Err("当前平台暂不支持自动静默安装".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use tempfile::tempdir;

    #[test]
    fn semver_comparison_handles_v_prefix_and_prerelease() {
        assert!(is_newer_version("0.0.1", "0.0.2"));
        assert!(is_newer_version("v0.0.2", "V0.1.0"));
        assert!(is_newer_version("0.0.2-rc.1", "0.0.2"));
        assert!(is_newer_version("0.0.2-alpha.1", "0.0.2-alpha.2"));
        assert!(!is_newer_version("0.0.2", "0.0.2"));
        assert!(!is_newer_version("0.0.2", "0.0.1"));
        assert!(!is_newer_version("0.0.2", "0.0.2-rc.1"));
        assert!(!is_newer_version("0.0.2", "not-a-version"));
    }

    #[test]
    fn github_release_parser_extracts_installer_and_sha256_and_blocks_untrusted_urls() {
        let json = r####"{
            "tag_name": "v0.0.3",
            "name": "TianShell v0.0.3",
            "body": "### 新增\n- 自动更新",
            "published_at": "2026-12-09T01:00:00Z",
            "html_url": "https://github.com/zhangqi77ok-sys/tianshell/releases/tag/v0.0.3",
            "draft": false,
            "prerelease": false,
            "assets": [
                {
                    "name": "TianShell-Setup-0.0.3.exe",
                    "size": 7000000,
                    "browser_download_url": "https://github.com/zhangqi77ok-sys/tianshell/releases/download/v0.0.3/TianShell-Setup-0.0.3.exe"
                },
                {
                    "name": "TianShell-Setup-0.0.3.exe.sha256",
                    "size": 92,
                    "browser_download_url": "https://github.com/zhangqi77ok-sys/tianshell/releases/download/v0.0.3/TianShell-Setup-0.0.3.exe.sha256"
                }
            ]
        }"####;
        let info = parse_github_release(json).expect("valid release");
        assert_eq!(info.version, "0.0.3");
        assert_eq!(info.asset_name.as_deref(), Some("TianShell-Setup-0.0.3.exe"));
        assert_eq!(info.asset_size, 7_000_000);
        assert!(info.checksum_url.is_some());

        // 仿冒第三方下载地址必须被拒绝
        assert!(!is_allowed_download_url("https://evil.com/TianShell-Setup-0.0.3.exe"));
        assert!(!is_allowed_download_url("https://github.com/other/repo/releases/download/v0.0.3/a.exe"));
    }

    #[test]
    fn verify_installer_checks_pe_header_size_and_sha256() {
        let dir = tempdir().unwrap();
        let path = dir.path().join("TianShell-Setup-0.0.3.exe");
        let payload = b"MZ\x90\x00test-installer-binary-content";
        let mut f = File::create(&path).unwrap();
        f.write_all(payload).unwrap();
        drop(f);

        let digest = crate::util::hex_encode(&Sha256::digest(payload));
        assert!(verify_installer_file(&path, payload.len() as u64, Some(&digest)).is_ok());
        assert!(verify_installer_file(&path, payload.len() as u64 + 1, None).is_err());
        assert!(verify_installer_file(&path, payload.len() as u64, Some(&"0".repeat(64))).is_err());

        let bad_pe = dir.path().join("not-pe.exe");
        std::fs::write(&bad_pe, b"<!DOCTYPE html>404").unwrap();
        assert!(verify_installer_file(&bad_pe, 18, None).is_err());

        let sums = format!("{digest}  TianShell-Setup-0.0.3.exe\n");
        assert_eq!(parse_sha256_for_asset(&sums, "TianShell-Setup-0.0.3.exe").as_deref(), Some(digest.as_str()));
        assert_eq!(parse_sha256_for_asset(&digest, "TianShell-Setup-0.0.3.exe").as_deref(), Some(digest.as_str()));
    }

    #[test]
    fn update_manager_tracks_ignore_and_version_upgrade() {
        let dir = tempdir().unwrap();
        let mgr = UpdateManager::with_config(
            "0.0.2".into(),
            GITHUB_LATEST_RELEASE_API.into(),
            dir.path().to_path_buf(),
        );
        let rel = ReleaseInfo {
            version: "0.0.3".into(),
            release_name: "v0.0.3".into(),
            notes: "- fix".into(),
            published_at: None,
            html_url: DEFAULT_RELEASES_HTML.into(),
            asset_name: Some("TianShell-Setup-0.0.3.exe".into()),
            asset_url: Some(
                "https://github.com/zhangqi77ok-sys/tianshell/releases/download/v0.0.3/TianShell-Setup-0.0.3.exe".into(),
            ),
            asset_size: 1024,
            checksum_url: None,
        };
        let snap1 = mgr.apply_release_info(rel.clone(), "");
        assert!(snap1.has_update);
        assert!(!snap1.ignored);

        let snap2 = mgr.mark_ignored("0.0.3");
        assert!(snap2.ignored);

        // 当 v0.0.4 发布时，此前忽略的 v0.0.3 不应屏蔽新版本提示
        let mut rel4 = rel;
        rel4.version = "0.0.4".into();
        let snap4 = mgr.apply_release_info(rel4, "0.0.3");
        assert!(snap4.has_update);
        assert!(!snap4.ignored);
    }

    #[test]
    fn windows_powershell_scripts_contain_no_double_quotes() {
        // powershell.exe -Command 会剥离未转义双引号，脚本中严禁出现双引号字符
        assert!(!PS_FETCH_SCRIPT.contains('"'));
        assert!(!PS_DOWNLOAD_SCRIPT.contains('"'));
        assert!(!PS_APPLY_INSTALLER_SCRIPT.contains('"'));
    }
}
