use std::collections::{HashMap, VecDeque};
use std::ffi::{c_char, c_int, CString};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use bytes::Bytes;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use ssh2::Session;
use thiserror::Error;
use crate::transfer::{
    choose_worker_count, plan_segments, AdaptiveWindow, DEFAULT_PARALLEL_WORKERS,
    MAX_UPLOAD_WINDOW_BYTES, PARALLEL_BLOCK_BYTES, PARALLEL_THRESHOLD_BYTES,
};

extern "C" {
    fn libssh2_sftp_posix_rename_ex(
        sftp: *mut ssh2::libssh2_sys::LIBSSH2_SFTP,
        source_filename: *const c_char,
        source_filename_len: usize,
        dest_filename: *const c_char,
        dest_filename_len: usize,
    ) -> c_int;
}

/// 不可变目录快照：原始条目 + 懒构建排序索引 + 懒缓存序列化响应，HTTP/MCP/UI 共享同一份。
/// 快照一旦建立不再修改；写操作和生命周期事件通过 `DirListCache` 整体失效。
pub struct DirSnapshot {
    pub resolved: String,
    pub entries: Arc<Vec<SftpEntry>>,
    lower_names: std::sync::OnceLock<Vec<String>>,
    orders: [std::sync::OnceLock<Arc<Vec<u32>>>; 3],
    page_orders: [std::sync::OnceLock<Arc<PageOrder>>; 3],
    full_api_json: std::sync::OnceLock<Bytes>,
    full_with_dir_api_json: std::sync::OnceLock<Bytes>,
}

#[derive(Serialize)]
struct ApiOkEnvelope<T: Serialize> {
    ok: bool,
    data: T,
}

#[derive(Serialize)]
struct DirEntriesPayload<'a> {
    dir: &'a str,
    entries: &'a [SftpEntry],
}

struct PageOrder {
    /// 目录在前、文件在后，组内按字段升序。
    indices: Arc<Vec<u32>>,
    dir_count: usize,
}

impl DirSnapshot {
    pub fn new(resolved: String, entries: Vec<SftpEntry>) -> Arc<Self> {
        Arc::new(Self {
            resolved,
            entries: Arc::new(entries),
            lower_names: std::sync::OnceLock::new(),
            orders: std::array::from_fn(|_| std::sync::OnceLock::new()),
            page_orders: std::array::from_fn(|_| std::sync::OnceLock::new()),
            full_api_json: std::sync::OnceLock::new(),
            full_with_dir_api_json: std::sync::OnceLock::new(),
        })
    }

    fn lower_names(&self) -> &[String] {
        self.lower_names.get_or_init(|| {
            self.entries.iter().map(|entry| entry.name.to_lowercase()).collect()
        })
    }

    fn sort_idx(sort_by: &str) -> usize {
        match sort_by {
            "size" => 1,
            "mtime" => 2,
            _ => 0,
        }
    }

    fn order(&self, idx: usize) -> Arc<Vec<u32>> {
        self.orders[idx]
            .get_or_init(|| {
                let mut indices: Vec<u32> = (0..self.entries.len() as u32).collect();
                match idx {
                    1 => indices.sort_by_key(|&i| self.entries[i as usize].size),
                    2 => indices.sort_by_key(|&i| self.entries[i as usize].mtime_ms),
                    _ => {
                        let lower = self.lower_names();
                        indices.sort_by(|&a, &b| {
                            lower[a as usize]
                                .cmp(&lower[b as usize])
                                .then_with(|| self.entries[a as usize].name.cmp(&self.entries[b as usize].name))
                        });
                    }
                }
                Arc::new(indices)
            })
            .clone()
    }

    fn page_order(&self, idx: usize) -> Arc<PageOrder> {
        self.page_orders[idx]
            .get_or_init(|| {
                let all = self.order(idx);
                let mut dirs = Vec::new();
                let mut files = Vec::new();
                for &entry_idx in all.iter() {
                    if self.entries[entry_idx as usize].kind == "dir" {
                        dirs.push(entry_idx);
                    } else {
                        files.push(entry_idx);
                    }
                }
                let dir_count = dirs.len();
                dirs.extend(files);
                Arc::new(PageOrder { indices: Arc::new(dirs), dir_count })
            })
            .clone()
    }

    fn hidden_or_glob_filter(query_glob: Option<&str>, show_hidden: bool, entry: &SftpEntry) -> bool {
        if !show_hidden && entry.name.starts_with('.') {
            return false;
        }
        match query_glob.map(str::trim).filter(|glob| !glob.is_empty()) {
            Some(glob) => glob_match(glob, &entry.name),
            None => true,
        }
    }

    fn ordered_index(&self, order: &PageOrder, desc: bool, position: usize) -> u32 {
        let total = order.indices.len();
        if !desc {
            return order.indices[position];
        }
        let dirs = order.dir_count;
        if position < dirs {
            order.indices[dirs - 1 - position]
        } else {
            order.indices[total - 1 - (position - dirs)]
        }
    }

    /// Web 文件面板分页：目录优先、按字段排序，支持隐藏项/glob 过滤与偏移分页。
    pub fn page(&self, query: &WebListQuery) -> ListPage {
        let order = self.page_order(Self::sort_idx(&query.sort_by));
        let total_entries = order.indices.len();
        let limit = if query.limit == 0 {
            MAX_LIST_PAGE_LIMIT
        } else {
            query.limit.clamp(1, MAX_LIST_PAGE_LIMIT)
        };
        let glob = query.glob.as_deref().map(str::trim).filter(|g| !g.is_empty());
        let unfiltered = query.show_hidden && glob.is_none();
        if unfiltered {
            let offset = query.offset.min(total_entries);
            let end = (offset + limit).min(total_entries);
            let entries = (offset..end)
                .map(|position| self.entries[self.ordered_index(&order, query.desc, position) as usize].clone())
                .collect::<Vec<_>>();
            let returned = entries.len();
            return ListPage {
                path: self.resolved.clone(),
                total: total_entries,
                returned,
                offset,
                has_more: offset + returned < total_entries,
                entries,
            };
        }
        let mut total = 0usize;
        let mut page = Vec::new();
        for position in 0..total_entries {
            let entry = &self.entries[self.ordered_index(&order, query.desc, position) as usize];
            if !Self::hidden_or_glob_filter(glob, query.show_hidden, entry) {
                continue;
            }
            if total >= query.offset && page.len() < limit {
                page.push(entry.clone());
            }
            total += 1;
        }
        let offset = query.offset.min(total);
        let returned = page.len();
        ListPage {
            path: self.resolved.clone(),
            total,
            returned,
            offset,
            has_more: offset + returned < total,
            entries: page,
        }
    }

    /// MCP 分页：与旧 `filter_list_entries` 语义一致（不强制目录优先）。
    pub fn filter_page(&self, query: &ListQuery) -> ListPage {
        let order = self.order(Self::sort_idx(&query.sort_by));
        let limit = query.limit.unwrap_or(MAX_LIST_PAGE_LIMIT).clamp(1, MAX_LIST_PAGE_LIMIT);
        let kind = query.kind.as_deref().map(str::trim).filter(|k| !k.is_empty());
        let glob = query.glob.as_deref().map(str::trim).filter(|g| !g.is_empty());
        let unfiltered = kind.is_none() && glob.is_none();
        let total_entries = order.len();
        if unfiltered {
            let offset = query.offset.min(total_entries);
            let end = (offset + limit).min(total_entries);
            let entries = (offset..end)
                .map(|position| {
                    let pos = if query.desc { total_entries - 1 - position } else { position };
                    self.entries[order[pos] as usize].clone()
                })
                .collect::<Vec<_>>();
            let returned = entries.len();
            return ListPage {
                path: self.resolved.clone(),
                total: total_entries,
                returned,
                offset,
                has_more: offset + returned < total_entries,
                entries,
            };
        }
        let mut total = 0usize;
        let mut page = Vec::new();
        for position in 0..total_entries {
            let pos = if query.desc { total_entries - 1 - position } else { position };
            let entry = &self.entries[order[pos] as usize];
            if let Some(kind) = kind {
                if !entry.kind.eq_ignore_ascii_case(kind) {
                    continue;
                }
            }
            if let Some(glob) = glob {
                if !glob_match(glob, &entry.name) {
                    continue;
                }
            }
            if total >= query.offset && page.len() < limit {
                page.push(entry.clone());
            }
            total += 1;
        }
        let offset = query.offset.min(total);
        let returned = page.len();
        ListPage {
            path: self.resolved.clone(),
            total,
            returned,
            offset,
            has_more: offset + returned < total,
            entries: page,
        }
    }

    /// 缓存完整列表接口的 `{"ok":true,"data":[...]}` 响应体，重复访问零序列化成本。
    pub fn full_api_json(&self) -> Bytes {
        self.full_api_json
            .get_or_init(|| {
                Bytes::from(
                    serde_json::to_vec(&ApiOkEnvelope {
                        ok: true,
                        data: self.entries.as_ref(),
                    })
                    .unwrap_or_else(|_| b"{}".to_vec()),
                )
            })
            .clone()
    }

    pub fn full_with_dir_api_json(&self) -> Bytes {
        self.full_with_dir_api_json
            .get_or_init(|| {
                Bytes::from(
                    serde_json::to_vec(&ApiOkEnvelope {
                        ok: true,
                        data: DirEntriesPayload {
                            dir: &self.resolved,
                            entries: self.entries.as_ref(),
                        },
                    })
                    .unwrap_or_else(|_| b"{}".to_vec()),
                )
            })
            .clone()
    }
}

/// 目录列举快照缓存：同一主机同一路径在短时间内重复列目录（界面切换、刷新、MCP 分页）直接命中内存。
/// 按目录数 + 条目总数双重预算淘汰；写操作调用方通过 `invalidate_host` 立即失效。
pub struct DirListCache {
    ttl: Duration,
    inner: Mutex<DirCacheInner>,
}

struct DirCacheInner {
    entries: HashMap<String, DirCacheEntry>,
    order: VecDeque<String>,
    total_entries: usize,
}

struct DirCacheEntry {
    snapshot: Arc<DirSnapshot>,
    stored_at: Instant,
    count: usize,
}

const DIR_CACHE_DEFAULT_TTL: Duration = Duration::from_secs(3);
const DIR_CACHE_MAX_DIRS: usize = 32;
const DIR_CACHE_MAX_TOTAL_ENTRIES: usize = 60_000;

impl DirListCache {
    pub fn new() -> Self {
        Self::with_ttl(DIR_CACHE_DEFAULT_TTL)
    }

    pub fn with_ttl(ttl: Duration) -> Self {
        Self {
            ttl,
            inner: Mutex::new(DirCacheInner {
                entries: HashMap::new(),
                order: VecDeque::new(),
                total_entries: 0,
            }),
        }
    }

    fn key(host_id: &str, path: &str) -> String {
        format!("{host_id}\0{path}")
    }

    pub fn get(&self, host_id: &str, path: &str) -> Option<Arc<DirSnapshot>> {
        let key = Self::key(host_id, path);
        let mut inner = crate::util::lock(&self.inner);
        let stale = inner
            .entries
            .get(&key)
            .is_some_and(|entry| entry.stored_at.elapsed() >= self.ttl);
        if stale {
            inner.remove_key(&key);
            return None;
        }
        let snapshot = inner.entries.get(&key)?.snapshot.clone();
        if let Some(pos) = inner.order.iter().position(|item| item == &key) {
            inner.order.remove(pos);
        }
        inner.order.push_back(key);
        Some(snapshot)
    }

    /// 存入快照并返回共享对象；超过总条目预算的大目录只返回不缓存，避免占满内存。
    pub fn insert(
        &self,
        host_id: &str,
        path: &str,
        resolved: &str,
        entries: Vec<SftpEntry>,
    ) -> Arc<DirSnapshot> {
        let count = entries.len();
        let snapshot = DirSnapshot::new(resolved.to_string(), entries);
        if count > DIR_CACHE_MAX_TOTAL_ENTRIES {
            return snapshot;
        }
        let key = Self::key(host_id, path);
        let mut inner = crate::util::lock(&self.inner);
        let expired: Vec<String> = inner
            .entries
            .iter()
            .filter(|(_, entry)| entry.stored_at.elapsed() >= self.ttl)
            .map(|(key, _)| key.clone())
            .collect();
        for stale_key in expired {
            inner.remove_key(&stale_key);
        }
        inner.remove_key(&key);
        inner.total_entries = inner.total_entries.saturating_add(count);
        inner.order.push_back(key.clone());
        inner.entries.insert(
            key,
            DirCacheEntry {
                snapshot: snapshot.clone(),
                stored_at: Instant::now(),
                count,
            },
        );
        while inner.entries.len() > DIR_CACHE_MAX_DIRS || inner.total_entries > DIR_CACHE_MAX_TOTAL_ENTRIES {
            let Some(oldest) = inner.order.pop_front() else { break };
            if let Some(entry) = inner.entries.remove(&oldest) {
                inner.total_entries = inner.total_entries.saturating_sub(entry.count);
            }
        }
        snapshot
    }

    pub fn invalidate_host(&self, host_id: &str) {
        let prefix = format!("{host_id}\0");
        let mut inner = crate::util::lock(&self.inner);
        let mut removed = 0usize;
        inner.entries.retain(|key, entry| {
            if key.starts_with(&prefix) {
                removed = removed.saturating_add(entry.count);
                false
            } else {
                true
            }
        });
        inner.order.retain(|key| !key.starts_with(&prefix));
        inner.total_entries = inner.total_entries.saturating_sub(removed);
    }

    pub fn clear(&self) {
        let mut inner = crate::util::lock(&self.inner);
        inner.entries.clear();
        inner.order.clear();
        inner.total_entries = 0;
    }
}

impl Default for DirListCache {
    fn default() -> Self {
        Self::new()
    }
}

impl DirCacheInner {
    fn remove_key(&mut self, key: &str) {
        if let Some(entry) = self.entries.remove(key) {
            self.total_entries = self.total_entries.saturating_sub(entry.count);
        }
        if let Some(pos) = self.order.iter().position(|item| item == key) {
            self.order.remove(pos);
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SftpEntry {
    pub name: String,
    pub path: String,
    pub kind: String,
    pub size: u64,
    #[serde(rename = "mtimeMs")]
    pub mtime_ms: u64,
    pub mode: u32,
    pub permissions: String,
}

#[derive(Debug, Error)]
pub enum SftpError {
    #[error("SFTP 引擎错误: {0}")]
    Ssh(#[from] ssh2::Error),
    #[error("IO 错误: {0}")]
    Io(#[from] std::io::Error),
    #[error("文本解码错误: {0}")]
    Utf8(#[from] std::string::FromUtf8Error),
    #[error("{0}")]
    Rejected(String),
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct RemoteText {
    pub content: String,
    pub truncated: bool,
    #[serde(rename = "totalSize", skip_serializing_if = "Option::is_none")]
    pub total_size: Option<u64>,
    #[serde(rename = "offsetUsed", skip_serializing_if = "Option::is_none")]
    pub offset_used: Option<u64>,
    #[serde(rename = "bytesRead", skip_serializing_if = "Option::is_none")]
    pub bytes_read: Option<usize>,
    #[serde(rename = "hasMore", skip_serializing_if = "Option::is_none")]
    pub has_more: Option<bool>,
}

fn format_unix_mode(mode: u32) -> String {
    let ftype = if (mode & 0o170000) == 0o040000 {
        'd'
    } else if (mode & 0o170000) == 0o120000 {
        'l'
    } else {
        '-'
    };
    let bits = [
        0o400, 0o200, 0o100, 0o040, 0o020, 0o010, 0o004, 0o002, 0o001,
    ];
    let mut perms = String::with_capacity(10);
    perms.push(ftype);
    for (i, bit) in bits.iter().enumerate() {
        if mode & bit != 0 {
            let rwx = ['r', 'w', 'x'];
            perms.push(rwx[i % 3]);
        } else {
            perms.push('-');
        }
    }
    perms
}

/// 将空路径、`~` 或 `~/sub` 展开为远端真实家目录；非波浪线路径保持原样。
pub fn expand_tilde_dir(raw: &str, home_dir: Option<&str>) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed == "~" {
        return match home_dir.map(str::trim).filter(|s| !s.is_empty()) {
            Some("/") => "/".into(),
            Some(h) => h.trim_end_matches('/').to_string(),
            None => "/".into(),
        };
    }
    if let Some(rest) = trimmed.strip_prefix("~/") {
        let base = match home_dir.map(str::trim).filter(|s| !s.is_empty()) {
            Some("/") | None => "",
            Some(h) => h.trim_end_matches('/'),
        };
        let suffix = rest.trim_start_matches('/');
        if suffix.is_empty() {
            return if base.is_empty() { "/".into() } else { base.to_string() };
        }
        return format!("{base}/{suffix}");
    }
    trimmed.to_string()
}

/// 将底层 SFTP 写入/建目录错误翻译为带目标路径的可读中文提示（如 SFTP(3) permission denied）。
pub fn format_sftp_write_error(err: ssh2::Error, target_path: &str) -> SftpError {
    match err.code() {
        ssh2::ErrorCode::SFTP(3) => {
            let parent = parent_posix(target_path);
            let dir_hint = if parent == "." || parent.is_empty() { "/" } else { parent.as_str() };
            SftpError::Rejected(format!(
                "权限不足：当前登录账号对远端目录 {dir_hint} 没有写入权限（SFTP(3) permission denied），请切换到有写权限的目录（如用户家目录或 /tmp）后再试"
            ))
        }
        ssh2::ErrorCode::SFTP(2) => SftpError::Rejected(format!(
            "远端目录或路径不存在：{target_path}（SFTP(2) no such file）"
        )),
        _ => SftpError::Ssh(err),
    }
}

const MAX_EXEC_LIST_BYTES: usize = 32 * 1024 * 1024;

fn shell_single_quote(value: &str) -> String {
    format!("'{}'", value.replace('\'', "'\\''"))
}

fn parse_find_mtime_ms(raw: &[u8]) -> u64 {
    let text = std::str::from_utf8(raw).unwrap_or("");
    let seconds = text.split('.').next().unwrap_or("").trim();
    seconds.parse::<i64>().unwrap_or(0).max(0).saturating_mul(1000) as u64
}

/// 解析 `find -printf '%f\0%y\0%s\0%T@\0%m\0'` 的 NUL 分隔流；
/// 任何字段缺失或格式异常都返回 None，由调用方回退 SFTP readdir 保证正确性。
fn parse_find_printf(stdout: &[u8], resolved: &str) -> Option<Vec<SftpEntry>> {
    if stdout.is_empty() || !stdout.ends_with(&[0]) {
        return None;
    }
    let mut fields: Vec<&[u8]> = stdout.split(|byte| *byte == 0).collect();
    if fields.last().is_some_and(|part| part.is_empty()) {
        fields.pop();
    }
    if fields.is_empty() || fields.len() % 5 != 0 {
        return None;
    }
    let mut entries = Vec::with_capacity(fields.len() / 5);
    for chunk in fields.chunks_exact(5) {
        let name = match std::str::from_utf8(chunk[0]) {
            Ok(name) => name,
            // 与旧 SFTP 路径一致：不可解码的文件名跳过，不把替换字符写入列表。
            Err(_) => continue,
        };
        if name.is_empty() || name == "." || name == ".." {
            continue;
        }
        let type_byte = chunk[1].first().copied().unwrap_or(b'?');
        let kind = match type_byte {
            b'd' => "dir",
            b'l' => "symlink",
            _ => "file",
        };
        let size = std::str::from_utf8(chunk[2]).ok()?.trim().parse::<u64>().unwrap_or(0);
        let mtime_ms = parse_find_mtime_ms(chunk[3]);
        let raw_mode = u32::from_str_radix(std::str::from_utf8(chunk[4]).ok()?.trim(), 8).unwrap_or(0);
        let link_mode = match type_byte {
            b'd' => 0o040000 | raw_mode,
            b'l' => 0o120000 | raw_mode,
            b'b' => 0o060000 | raw_mode,
            b'c' => 0o020000 | raw_mode,
            b'p' => 0o010000 | raw_mode,
            b's' => 0o140000 | raw_mode,
            _ => 0o100000 | raw_mode,
        };
        entries.push(SftpEntry {
            name: name.to_string(),
            path: format!("{}/{}", resolved.trim_end_matches('/'), name),
            kind: kind.to_string(),
            size,
            mtime_ms,
            mode: raw_mode & 0o777,
            permissions: format_unix_mode(link_mode),
        });
    }
    if entries.is_empty() {
        return None;
    }
    Some(entries)
}

/// 绝对路径目录优先走单次 SSH exec 流式枚举：一次往返拿走全部条目，避免 SFTP 每包约 100 项
/// 导致万项目录 100+ 次串行 READDIR 往返。任何失败/空输出都回退现有 SFTP readdir。
fn list_dir_via_exec(sess: &Session, resolved: &str) -> Option<Vec<SftpEntry>> {
    if !resolved.starts_with('/') || resolved.contains('\0') {
        return None;
    }
    let quoted = shell_single_quote(resolved);
    let command = format!(
        "test -d {quoted} && LC_ALL=C find -H {quoted} -mindepth 1 -maxdepth 1 -printf '%f\\0%y\\0%s\\0%T@\\0%m\\0' 2>/dev/null"
    );
    let (exit_code, stdout, _stderr) =
        crate::ssh::exec_command_bytes(sess, &command, MAX_EXEC_LIST_BYTES).ok()?;
    if exit_code != 0 {
        return None;
    }
    parse_find_printf(&stdout, resolved)
}

/// 列举远端目录并返回解析后的真实目录路径（支持 `~` / `~/` 自动展开为远端家目录）。
pub fn list_dir_resolved(sess: &Session, dir_path: &str) -> Result<(String, Vec<SftpEntry>), SftpError> {
    let trimmed = dir_path.trim();
    if trimmed.starts_with('/') {
        if let Some(entries) = list_dir_via_exec(sess, trimmed) {
            return Ok((trimmed.to_string(), entries));
        }
    }
    let sftp = sess.sftp()?;
    let home = if trimmed.is_empty() || trimmed == "~" || trimmed.starts_with("~/") {
        sftp.realpath(Path::new("."))
            .ok()
            .and_then(|p| p.to_str().map(str::to_string))
    } else {
        None
    };
    let resolved = expand_tilde_dir(trimmed, home.as_deref());
    // 家目录/~/子目录也走单次 exec 快路径：先通过一次 SFTP realpath 解析出绝对路径，
    // 之后与绝对路径一样一次往返拿全目录，避免默认打开的 `~` 仍退回 100+ 次 READDIR。
    if home.is_some() && resolved.starts_with('/') {
        if let Some(entries) = list_dir_via_exec(sess, &resolved) {
            return Ok((resolved, entries));
        }
    }
    let path_obj = Path::new(&resolved);
    let mut entries = Vec::new();

    for item in sftp.readdir(path_obj)? {
        let name = item.0.file_name().and_then(|n| n.to_str()).unwrap_or("").to_string();
        if name == "." || name == ".." || name.is_empty() {
            continue;
        }
        let stat = item.1;
        let link_mode = stat.perm.unwrap_or(0);
        let kind = if (link_mode & 0o170000) == 0o040000 {
            "dir"
        } else if (link_mode & 0o170000) == 0o120000 {
            "symlink"
        } else {
            "file"
        };
        let path = format!("{}/{}", resolved.trim_end_matches('/'), name);
        // 符号链接自身权限通常为 0777，展示权限串为 lrwxrwxrwx。
        // 不在列目录时同步 stat 探测目标权限，避免跨国高延迟下发生 N+1 串行网络往返阻塞。
        let mode = link_mode & 0o777;
        entries.push(SftpEntry {
            name: name.clone(),
            path,
            kind: kind.to_string(),
            size: stat.size.unwrap_or(0),
            mtime_ms: stat.mtime.unwrap_or(0).saturating_mul(1000),
            mode,
            permissions: format_unix_mode(link_mode),
        });
    }
    Ok((resolved, entries))
}

pub fn list_dir(sess: &Session, dir_path: &str) -> Result<Vec<SftpEntry>, SftpError> {
    list_dir_resolved(sess, dir_path).map(|(_, entries)| entries)
}

pub use crate::types::ReadNode;

pub fn read_node(perm: Option<u32>) -> ReadNode {
    let Some(perm) = perm else {
        return ReadNode::Regular;
    };
    match perm & 0o170000 {
        0o040000 => ReadNode::Directory,
        0o100000 | 0 => ReadNode::Regular,
        _ => ReadNode::Special,
    }
}

fn ensure_regular_file(sftp: &ssh2::Sftp, path: &str) -> Result<(), SftpError> {
    let stat = sftp.stat(Path::new(path))?;
    match read_node(stat.perm) {
        ReadNode::Regular => Ok(()),
        ReadNode::Directory => Err(SftpError::Rejected("这是目录，不能当作文件读取".into())),
        ReadNode::Special => Err(SftpError::Rejected("这不是普通文件，没有读取".into())),
    }
}

pub fn read_text(sess: &Session, file_path: &str, max_bytes: usize) -> Result<String, SftpError> {
    let sftp = sess.sftp()?;
    ensure_regular_file(&sftp, file_path)?;
    let mut file = sftp.open(Path::new(file_path))?;
    let mut buf = Vec::new();
    let mut take = (&mut file).take(max_bytes as u64);
    take.read_to_end(&mut buf)?;
    Ok(String::from_utf8(buf)?)
}

pub fn write_text(sess: &Session, file_path: &str, content: &str) -> Result<(), SftpError> {
    write_bytes(sess, file_path, content.as_bytes(), |_, _| true)
}

/// 读取远端文件字节；`max_bytes` 为 `None` 时读取完整文件（不限制大小），为 `Some(n)` 时按调用方上限截断；始终拦截私钥内容。
pub fn read_bytes_limited(
    sess: &Session,
    file_path: &str,
    max_bytes: Option<usize>,
) -> Result<(Vec<u8>, bool), SftpError> {
    let sftp = sess.sftp()?;
    ensure_regular_file(&sftp, file_path)?;
    let mut file = sftp.open(Path::new(file_path))?;
    let mut buf = Vec::new();
    let mut tmp = [0u8; STREAM_CHUNK_BYTES];
    let mut truncated = false;
    loop {
        let n = file.read(&mut tmp)?;
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&tmp[..n]);
        if let Some(limit) = max_bytes {
            if buf.len() > limit {
                buf.truncate(limit);
                truncated = true;
                break;
            }
        }
    }
    if looks_like_private_key(&buf) {
        return Err(SftpError::Rejected("拒绝返回私钥内容".into()));
    }
    Ok((buf, truncated))
}

pub(crate) fn looks_like_private_key(buf: &[u8]) -> bool {
    // 检查整个已读取窗口，避免注释占满首块后漏检，也不复制大块文本。
    const MARKER: &[u8] = b"PRIVATE KEY";
    buf.windows(MARKER.len()).any(|part| part.eq_ignore_ascii_case(MARKER))
}

const MAX_PATCH_BYTES: usize = 524_288;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PatchResult {
    pub path: String,
    pub replacements: usize,
    pub before_sha256: String,
    pub after_sha256: String,
    pub bytes: usize,
}

/// 计算字节切片的 64 位小写 SHA-256 十六进制摘要，用于局部补丁乐观锁。
pub fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut hex = String::with_capacity(digest.len() * 2);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{b:02x}");
    }
    hex
}

/// 纯函数局部文本补丁：校验乐观锁、唯一性或全部替换，不触及文件内其余行。
pub fn apply_text_patch(
    original: &str,
    old_text: &str,
    new_text: &str,
    replace_all: bool,
    expected_sha256: Option<&str>,
) -> Result<(String, usize), SftpError> {
    if old_text.is_empty() {
        return Err(SftpError::Rejected("old_text 不能为空".into()));
    }
    if let Some(expected) = expected_sha256.map(str::trim).filter(|s| !s.is_empty()) {
        let actual = sha256_hex(original.as_bytes());
        if !actual.eq_ignore_ascii_case(expected) {
            return Err(SftpError::Rejected(format!(
                "远端文件已变更（期望 sha256={expected}，实际={actual}），请重新读取后再补丁"
            )));
        }
    }
    let count = original.matches(old_text).count();
    if count == 0 {
        return Err(SftpError::Rejected("未在目标文件中找到匹配的 old_text".into()));
    }
    if count > 1 && !replace_all {
        return Err(SftpError::Rejected(format!(
            "old_text 在文件中命中 {count} 处，请提供更长上下文以唯一匹配，或显式设置 replace_all=true"
        )));
    }
    let updated = if replace_all {
        original.replace(old_text, new_text)
    } else {
        original.replacen(old_text, new_text, 1)
    };
    Ok((updated, if replace_all { count } else { 1 }))
}

/// 通过 SFTP 对远端 UTF-8 文本文件执行局部补丁并原子写回，保留文件内其它配置与密钥不被误改。
pub fn patch_text(
    sess: &Session,
    file_path: &str,
    old_text: &str,
    new_text: &str,
    replace_all: bool,
    expected_sha256: Option<&str>,
) -> Result<PatchResult, SftpError> {
    let remote = read_text_limited(sess, file_path, MAX_PATCH_BYTES)?;
    if remote.truncated {
        return Err(SftpError::Rejected(
            "目标文件超过 512KB 局部补丁上限，已中止修改".into(),
        ));
    }
    let before_sha256 = sha256_hex(remote.content.as_bytes());
    let (updated, replacements) = apply_text_patch(
        &remote.content,
        old_text,
        new_text,
        replace_all,
        expected_sha256,
    )?;
    if updated.len() > MAX_PATCH_BYTES {
        return Err(SftpError::Rejected("补丁后内容超过 512KB 上限，已中止写入".into()));
    }
    write_text(sess, file_path, &updated)?;
    let after_sha256 = sha256_hex(updated.as_bytes());
    Ok(PatchResult {
        path: file_path.to_string(),
        replacements,
        before_sha256,
        after_sha256,
        bytes: updated.len(),
    })
}

pub fn trim_leading_continuation_bytes(buf: &[u8]) -> usize {
    let mut skip = 0;
    while skip < buf.len().min(4) && (buf[skip] & 0b1100_0000) == 0b1000_0000 {
        skip += 1;
    }
    skip
}

pub fn read_text_range(
    sess: &Session,
    file_path: &str,
    offset: Option<u64>,
    tail: bool,
    max_bytes: usize,
) -> Result<RemoteText, SftpError> {
    use std::io::Seek;
    let limit = max_bytes.clamp(256, MAX_PATCH_BYTES);
    let sftp = sess.sftp()?;
    ensure_regular_file(&sftp, file_path)?;

    // 获取文件元数据得到实际大小，支持瞬间定位 tail
    let stat = sftp.stat(Path::new(file_path))?;
    let total_size = stat.size.unwrap_or(0);

    let mut file = sftp.open(Path::new(file_path))?;

    // 计算实际偏移位置
    let start_offset = if tail {
        if total_size > limit as u64 {
            total_size - (limit as u64)
        } else {
            0
        }
    } else {
        offset.unwrap_or(0).min(total_size)
    };

    if start_offset > 0 {
        // 尾读和偏移读取可能只看到密钥正文，先核对文件头。
        const PREFIX_LIMIT: u64 = 64 * 1024;
        let mut prefix = Vec::new();
        (&mut file).take(PREFIX_LIMIT).read_to_end(&mut prefix)?;
        if looks_like_private_key(&prefix) {
            return Err(SftpError::Rejected("文件头包含私钥标记，请选择不含密钥的文本。".into()));
        }
        file.seek(std::io::SeekFrom::Start(start_offset))?;
    }

    // 预分配内存，减少逐块读取扩容次数；单次读取块扩至 32KB 降低往返延迟
    let mut buf = Vec::with_capacity(limit.min(65_536));
    let mut tmp = [0u8; 32_768];
    while buf.len() <= limit {
        let n = file.read(&mut tmp)?;
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&tmp[..n]);
        if buf.len() > limit {
            break;
        }
    }

    // 当非 0 偏移或 tail 读取时，可能切入多字节 UTF-8 字符（如中文/Emoji）的延续字节内部
    // 自动跳过开头的延续字节（10xxxxxx），精准校准实际字符对齐偏移
    let leading_skip = if start_offset > 0 {
        trim_leading_continuation_bytes(&buf)
    } else {
        0
    };
    let aligned_buf = &buf[leading_skip..];
    let actual_start_offset = start_offset + leading_skip as u64;

    let mut preview = remote_text_preview(aligned_buf, limit)?;
    let actual_read = preview.content.len();
    let has_more = start_offset + (buf.len().min(limit) as u64) < total_size;

    preview.total_size = Some(total_size);
    preview.offset_used = Some(actual_start_offset);
    preview.bytes_read = Some(actual_read);
    preview.has_more = Some(has_more);

    Ok(preview)
}

pub fn read_text_limited(sess: &Session, file_path: &str, max_bytes: usize) -> Result<RemoteText, SftpError> {
    read_text_range(sess, file_path, None, false, max_bytes)
}

/// 编辑器和 MCP 读文本只接受能原样写回的 UTF-8。
/// 有 NUL，或整段不是 UTF-8 时直接拒绝。不能先换成替换字符再写回去，那样会改掉原字节。
/// 超过上限时只丢掉末尾没写完的字符，并标成截断，调用方不能把这段写回。
fn remote_text_preview(buf: &[u8], limit: usize) -> Result<RemoteText, SftpError> {
    let truncated = buf.len() > limit;
    let window = if truncated { trim_partial_utf8(&buf[..limit]) } else { buf };
    if window.contains(&0) {
        return Err(SftpError::Rejected("检测到二进制文件，暂不支持在线文本编辑".into()));
    }
    let text = std::str::from_utf8(window).map_err(|_| {
        SftpError::Rejected("这个文件不是 UTF-8 文本，没有打开，原文件没有改动".into())
    })?;
    if looks_like_private_key(window) {
        return Err(SftpError::Rejected("拒绝返回私钥内容".into()));
    }
    Ok(RemoteText {
        content: text.to_string(),
        truncated,
        total_size: None,
        offset_used: None,
        bytes_read: None,
        has_more: None,
    })
}

fn trim_partial_utf8(buf: &[u8]) -> &[u8] {
    if std::str::from_utf8(buf).is_ok() {
        return buf;
    }
    let floor = buf.len().saturating_sub(3);
    let mut end = buf.len();
    while end > floor {
        end -= 1;
        if std::str::from_utf8(&buf[..end]).is_ok() {
            return &buf[..end];
        }
    }
    buf
}

pub fn mkdir(sess: &Session, dir_path: &str) -> Result<(), SftpError> {
    let sftp = sess.sftp()?;
    sftp.mkdir(Path::new(dir_path), 0o755)
        .map_err(|err| format_sftp_write_error(err, dir_path))?;
    Ok(())
}

pub fn rename(sess: &Session, old_path: &str, new_path: &str) -> Result<(), SftpError> {
    let sftp = sess.sftp()?;
    sftp.rename(Path::new(old_path), Path::new(new_path), None)?;
    Ok(())
}

pub fn stat_target_mode(sess: &Session, file_path: &str) -> Result<u32, SftpError> {
    let sftp = sess.sftp()?;
    let stat = sftp.stat(Path::new(file_path))?;
    Ok(stat.perm.unwrap_or(0) & 0o777)
}

pub fn chmod(sess: &Session, file_path: &str, mode: u32) -> Result<(), SftpError> {
    let sftp = sess.sftp()?;
    // `stat` 穿过符号链接。目标不存在就停下来，不会新建文件。
    // 只提交权限位。把读到的大小一起送回去时，目录上的 truncate 会失败，
    // 调用方看到错误，但权限可能已经被改掉。
    sftp.stat(Path::new(file_path))?;
    let stat = ssh2::FileStat {
        size: None,
        uid: None,
        gid: None,
        perm: Some(mode),
        mtime: None,
        atime: None,
    };
    sftp.setstat(Path::new(file_path), stat)?;
    Ok(())
}

pub fn remove_path(sess: &Session, file_path: &str) -> Result<(), SftpError> {
    if file_path.trim_end_matches('/').rsplit('/').next().is_none_or(|s| matches!(s, "" | "." | "..")) {
        return Err(SftpError::Rejected("安全拦截：禁止删除根目录 /".into()));
    }
    let sftp = sess.sftp()?;
    remove_rec(&sftp, file_path, 0)
}

/// `stat` 会穿过符号链接。链接指向目录时，跟着走就会删掉目标里的内容。
/// 链接本身只做 unlink。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RemoveAction {
    Unlink,
    Recurse,
}

pub fn remove_action(is_symlink: bool, is_dir: bool) -> RemoveAction {
    if is_symlink || !is_dir {
        RemoveAction::Unlink
    } else {
        RemoveAction::Recurse
    }
}

/// 递归删除与目录传输使用同一个深度上限。
fn remove_rec(sftp: &ssh2::Sftp, file_path: &str, depth: usize) -> Result<(), SftpError> {
    if depth >= MAX_TRANSFER_DEPTH {
        return Err(SftpError::Rejected(format!("目录层级达到 {MAX_TRANSFER_DEPTH} 层，删除已中止。请核对已删除内容，再分目录处理。")));
    }
    let stat = sftp.lstat(Path::new(file_path))?;
    if remove_action(stat.file_type().is_symlink(), stat.is_dir()) == RemoveAction::Recurse {
        for item in sftp.readdir(Path::new(file_path))? {
            let name = item.0.file_name().and_then(|n| n.to_str()).unwrap_or("");
            if name == "." || name == ".." || name.is_empty() {
                continue;
            }
            let child = format!("{}/{}", file_path.trim_end_matches('/'), name);
            remove_rec(sftp, &child, depth + 1)?;
        }
        sftp.rmdir(Path::new(file_path))?;
    } else {
        sftp.unlink(Path::new(file_path))?;
    }
    Ok(())
}

pub fn read_chunks(sess: &Session, file_path: &str, mut on_chunk: impl FnMut(&[u8]) -> bool) -> Result<(), SftpError> {
    let sftp = sess.sftp()?;
    ensure_regular_file(&sftp, file_path)?;
    let mut file = sftp.open(Path::new(file_path))?;
    let mut buf = [0u8; 32_768];
    loop {
        let n = file.read(&mut buf)?;
        if n == 0 {
            break;
        }
        if !on_chunk(&buf[..n]) {
            break;
        }
    }
    Ok(())
}

/// `sftp.create` 带截断标志。文件一打开，原来的内容就没了，取消或中途失败也找不回来。
/// 先写到同目录的临时文件，全部写完再换上。失败时只删临时文件。
///
/// 换上已有文件：
/// posix-rename 成功 -> 旧目录项被替换
/// 扩展不存在，目标本来就没有 -> 普通改名
/// 扩展不存在或改名失败，目标还在 -> 删临时文件，原文件不动
/// 不会先删掉旧文件再改名。
pub fn write_bytes(sess: &Session, file_path: &str, bytes: &[u8], mut on_progress: impl FnMut(u64, u64) -> bool) -> Result<(), SftpError> {
    let sftp = sess.sftp()?;
    let target = follow_write_target(file_path, |path| classify_node(&sftp, path))?;
    let temp = staged_upload_path(&target.path, &uuid::Uuid::new_v4().simple().to_string())?;
    let mode = staging_mode(target.mode);
    if let Err(err) = write_exclusive(&sftp, &temp, bytes, mode, &mut on_progress) {
        let _ = sftp.unlink(Path::new(&temp));
        return Err(err);
    }
    if let Some(mode) = target.mode {
        match sftp.lstat(Path::new(&temp)) {
            Ok(mut stat) => {
                stat.perm = Some(mode);
                if let Err(err) = sftp.setstat(Path::new(&temp), stat) {
                    let _ = sftp.unlink(Path::new(&temp));
                    return Err(err.into());
                }
            }
            Err(err) => {
                let _ = sftp.unlink(Path::new(&temp));
                return Err(err.into());
            }
        }
    }
    if let Err(err) = commit_staged_upload(&sftp, sess, &temp, &target) {
        let _ = sftp.unlink(Path::new(&temp));
        return Err(err);
    }
    Ok(())
}

/// 第 3 版 `SSH_FXP_RENAME` 的报文里没有覆盖标志。
/// OpenSSH 对普通文件是 `link` 再 `unlink`：目标已存在时 `EEXIST` 变成 SFTP(4)，新名字则成功。
/// 覆盖要走扩展 `posix-rename@openssh.com`，也就是 `rename(2)`，不先删旧文件。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PosixAttempt {
    Done,
    Unsupported,
    Failed,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum StagedCommit {
    Done,
    PlainCreate,
    KeepOriginal,
}

fn staged_commit(existing: bool, attempt: PosixAttempt) -> StagedCommit {
    match attempt {
        PosixAttempt::Done => StagedCommit::Done,
        PosixAttempt::Unsupported if !existing => StagedCommit::PlainCreate,
        PosixAttempt::Unsupported | PosixAttempt::Failed => StagedCommit::KeepOriginal,
    }
}

struct PosixOutcome {
    attempt: PosixAttempt,
    error: Option<ssh2::Error>,
}

fn commit_staged_upload(sftp: &ssh2::Sftp, sess: &Session, temp: &str, target: &WriteTarget) -> Result<(), SftpError> {
    // 目标为新建文件时优先复用已有 SFTP 会话执行标准 rename，省去一次额外的 libssh2_sftp_init 往返。
    if target.mode.is_none()
        && sftp
            .rename(Path::new(temp), Path::new(&target.path), Some(ssh2::RenameFlags::empty()))
            .is_ok()
    {
        return Ok(());
    }
    let outcome = posix_rename_outcome(sess, temp, &target.path)?;
    match staged_commit(target.mode.is_some(), outcome.attempt) {
        StagedCommit::Done => Ok(()),
        StagedCommit::PlainCreate => {
            sftp.rename(Path::new(temp), Path::new(&target.path), Some(ssh2::RenameFlags::empty()))?;
            Ok(())
        }
        StagedCommit::KeepOriginal => Err(match outcome.error {
            Some(err) => err.into(),
            None => SftpError::Rejected("远端没有换上文件，原文件没有改动".into()),
        }),
    }
}

fn posix_rename_outcome(sess: &Session, source: &str, dest: &str) -> Result<PosixOutcome, SftpError> {
    let source = CString::new(source).map_err(|_| SftpError::Rejected("路径里有空字节，没有写入".into()))?;
    let dest = CString::new(dest).map_err(|_| SftpError::Rejected("路径里有空字节，没有写入".into()))?;
    let mut guard = sess.raw();
    let session = &mut *guard as *mut ssh2::libssh2_sys::LIBSSH2_SESSION;
    unsafe {
        let sftp = ssh2::libssh2_sys::libssh2_sftp_init(session);
        if sftp.is_null() {
            let rc = ssh2::libssh2_sys::libssh2_session_last_errno(session);
            return Err(ssh2::Error::from_session_error_raw(session, rc).into());
        }
        let rc = libssh2_sftp_posix_rename_ex(
            sftp,
            source.as_ptr(),
            source.as_bytes().len(),
            dest.as_ptr(),
            dest.as_bytes().len(),
        );
        let fx = ssh2::libssh2_sys::libssh2_sftp_last_error(sftp);
        let _ = ssh2::libssh2_sys::libssh2_sftp_shutdown(sftp);
        if rc == 0 {
            return Ok(PosixOutcome { attempt: PosixAttempt::Done, error: None });
        }
        let error = if fx != 0 {
            ssh2::Error::from_errno(ssh2::ErrorCode::SFTP(fx as c_int))
        } else {
            ssh2::Error::from_session_error_raw(session, rc)
        };
        let attempt = if fx as u64 == u64::from(ssh2::libssh2_sys::LIBSSH2_FX_OP_UNSUPPORTED as u32) {
            PosixAttempt::Unsupported
        } else {
            PosixAttempt::Failed
        };
        Ok(PosixOutcome { attempt, error: Some(error) })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum NodeKind {
    Missing,
    Symlink(String),
    Directory,
    File { mode: Option<u32> },
    Other,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct WriteTarget {
    path: String,
    mode: Option<u32>,
}

fn is_missing(err: &ssh2::Error) -> bool {
    // libssh2: LIBSSH2_FX_NO_SUCH_FILE = 2，LIBSSH2_FX_NO_SUCH_PATH = 10。
    matches!(err.code(), ssh2::ErrorCode::SFTP(2) | ssh2::ErrorCode::SFTP(10))
}

fn classify_node(sftp: &ssh2::Sftp, path: &str) -> Result<NodeKind, SftpError> {
    match sftp.lstat(Path::new(path)) {
        Err(err) if is_missing(&err) => Ok(NodeKind::Missing),
        Err(err) => Err(err.into()),
        Ok(stat) => {
            if stat.file_type().is_symlink() {
                let link = sftp.readlink(Path::new(path))?;
                let text = link.to_str().ok_or_else(|| SftpError::Rejected("符号链接目标不是文本，没有写入".into()))?;
                Ok(NodeKind::Symlink(text.to_string()))
            } else if stat.is_dir() {
                Ok(NodeKind::Directory)
            } else if stat.file_type().is_file() {
                Ok(NodeKind::File { mode: stat.perm.map(|perm| perm & 0o777) })
            } else {
                Ok(NodeKind::Other)
            }
        }
    }
}

/// 打包时，路径最后一截如果是指向目录的符号链接，`tar` 会只收这个链接，不会收目录里的文件。
/// 先跟到最终目录再打包。目录里面的符号链接不跟。`..` 不按字符串消掉。
#[derive(Debug, Clone, PartialEq, Eq)]
enum ArchiveNode {
    Directory,
    Symlink(String),
    Other,
    Missing,
}

pub fn archive_tree(sess: &Session, requested: &str) -> Result<String, SftpError> {
    let sftp = sess.sftp()?;
    follow_archive_tree(requested, |path| match sftp.lstat(Path::new(path)) {
        Err(err) if is_missing(&err) => Ok(ArchiveNode::Missing),
        Err(err) => Err(err.into()),
        Ok(stat) => {
            if stat.file_type().is_symlink() {
                let link = sftp.readlink(Path::new(path))?;
                let text = link.to_str().ok_or_else(|| SftpError::Rejected("符号链接目标不是文本，没有打包".into()))?;
                Ok(ArchiveNode::Symlink(text.to_string()))
            } else if stat.is_dir() {
                Ok(ArchiveNode::Directory)
            } else {
                Ok(ArchiveNode::Other)
            }
        }
    })
}

fn follow_archive_tree(start: &str, mut inspect: impl FnMut(&str) -> Result<ArchiveNode, SftpError>) -> Result<String, SftpError> {
    let trimmed = start.trim_end_matches('/');
    let original = if trimmed.is_empty() { "/".to_string() } else { trimmed.to_string() };
    let mut current = original.clone();
    let mut followed = false;
    for _ in 0..8 {
        match inspect(&current)? {
            ArchiveNode::Symlink(link) => {
                followed = true;
                current = join_link_target(&current, &link);
            }
            ArchiveNode::Directory if followed => return Ok(current),
            ArchiveNode::Directory | ArchiveNode::Other => return Ok(original),
            ArchiveNode::Missing => return Err(SftpError::Rejected("远端路径不可用，没有打包".into())),
        }
    }
    Err(SftpError::Rejected("符号链接套得太深，没有打包".into()))
}

fn follow_write_target(start: &str, mut inspect: impl FnMut(&str) -> Result<NodeKind, SftpError>) -> Result<WriteTarget, SftpError> {
    let mut current = start.to_string();
    for _ in 0..8 {
        match inspect(&current)? {
            NodeKind::Missing => return Ok(WriteTarget { path: current, mode: None }),
            NodeKind::Directory => return Err(SftpError::Rejected("这是目录，不能当作文件写入".into())),
            NodeKind::Other => return Err(SftpError::Rejected("这个路径不是普通文件，没有写入".into())),
            NodeKind::File { mode } => {
                // 服务端没给出权限时按仅所有者处理，避免临时文件先变成 0644。
                return Ok(WriteTarget { path: current, mode: Some(mode.unwrap_or(0o600)) });
            }
            NodeKind::Symlink(link) => current = join_link_target(&current, &link),
        }
    }
    Err(SftpError::Rejected("符号链接套得太深，没有写入".into()))
}

/// 已有文件用它自己的权限位创建临时文件。新文件仍是 0644。
/// 不能先用 0644 再改回 0600，那段时间里替换内容可被其他用户读取。
fn staging_mode(existing: Option<u32>) -> u32 {
    match existing {
        Some(mode) => mode & 0o777,
        None => 0o644,
    }
}

fn join_link_target(current: &str, link: &str) -> String {
    if link.starts_with('/') {
        return tidy_path(link);
    }
    let parent = parent_posix(current);
    let joined = if parent == "." {
        link.to_string()
    } else if parent == "/" {
        format!("/{link}")
    } else {
        format!("{parent}/{link}")
    };
    tidy_path(&joined)
}

fn parent_posix(path: &str) -> String {
    match path.rfind('/') {
        Some(0) => "/".to_string(),
        Some(index) => {
            let parent = &path[..index];
            if parent.is_empty() { "/".to_string() } else { parent.to_string() }
        }
        None => ".".to_string(),
    }
}

/// 只去掉 `.` 和重复斜杠。`..` 留给文件系统解析。
/// 父目录本身是符号链接时，按字符串消掉 `..` 会写到另一个文件。
fn tidy_path(path: &str) -> String {
    let absolute = path.starts_with('/');
    let mut parts = Vec::new();
    for part in path.split('/') {
        if part.is_empty() || part == "." {
            continue;
        }
        parts.push(part);
    }
    if absolute {
        if parts.is_empty() { "/".to_string() } else { format!("/{}", parts.join("/")) }
    } else if parts.is_empty() {
        ".".to_string()
    } else {
        parts.join("/")
    }
}

fn staged_upload_path(dest: &str, nonce: &str) -> Result<String, SftpError> {
    if nonce.is_empty() || !nonce.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return Err(SftpError::Rejected("临时文件名无效".into()));
    }
    let (parent, name) = split_file_name(dest)?;
    let staged = format!(".{name}.tianshell-uploading-{nonce}");
    if parent == "/" {
        Ok(format!("/{staged}"))
    } else if parent == "." {
        Ok(staged)
    } else {
        Ok(format!("{parent}/{staged}"))
    }
}

fn split_file_name(path: &str) -> Result<(&str, &str), SftpError> {
    let trimmed = path.trim_end_matches('/');
    if trimmed.is_empty() {
        return Err(SftpError::Rejected("不能写入这个路径".into()));
    }
    let (parent, name) = match trimmed.rfind('/') {
        Some(0) => ("/", &trimmed[1..]),
        Some(index) => (&trimmed[..index], &trimmed[index + 1..]),
        None => (".", trimmed),
    };
    if name.is_empty() || name == "." || name == ".." {
        return Err(SftpError::Rejected("不能写入这个路径".into()));
    }
    Ok((parent, name))
}

fn write_exclusive(sftp: &ssh2::Sftp, path: &str, bytes: &[u8], mode: u32, on_progress: &mut impl FnMut(u64, u64) -> bool) -> Result<(), SftpError> {
    let mut file = sftp.open_mode(
        Path::new(path),
        ssh2::OpenFlags::WRITE | ssh2::OpenFlags::EXCLUSIVE,
        staging_mode(Some(mode)) as i32,
        ssh2::OpenType::File,
    )?;
    let total = bytes.len() as u64;
    let mut sent = 0u64;
    for chunk in bytes.chunks(32_768) {
        file.write_all(chunk)?;
        sent += chunk.len() as u64;
        if !on_progress(sent, total) {
            return Err(SftpError::Rejected("传输已取消".into()));
        }
    }
    file.flush()?;
    Ok(())
}

const MAX_TRANSFER_DEPTH: usize = 32;
const STREAM_CHUNK_BYTES: usize = 65_536;
const PRIVATE_KEY_PROBE_BYTES: usize = 4096;

#[derive(Debug, Clone)]
pub struct TransferOptions {
    pub overwrite: bool,
    /// 可选总字节上限；默认 `None` 不限制文件大小。
    pub max_bytes: Option<u64>,
    /// 可选总文件数上限；默认 `None` 不限制文件数。
    pub max_files: Option<usize>,
}

impl Default for TransferOptions {
    fn default() -> Self {
        Self {
            overwrite: true,
            max_bytes: None,
            max_files: None,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TransferReport {
    pub direction: String,
    pub local_path: String,
    pub remote_path: String,
    pub files_transferred: usize,
    pub dirs_created: usize,
    pub total_bytes: u64,
    pub skipped: Vec<String>,
}

struct TransferRun<'a> {
    opts: &'a TransferOptions,
    report: TransferReport,
}

impl<'a> TransferRun<'a> {
    fn new(direction: &str, local_path: &Path, remote_path: &str, opts: &'a TransferOptions) -> Self {
        Self {
            opts,
            report: TransferReport {
                direction: direction.to_string(),
                local_path: local_path.to_string_lossy().to_string(),
                remote_path: remote_path.to_string(),
                ..TransferReport::default()
            },
        }
    }

    fn remaining_bytes(&self) -> Option<u64> {
        self.opts.max_bytes.map(|max| max.saturating_sub(self.report.total_bytes))
    }

    fn ensure_file_quota(&self) -> Result<(), SftpError> {
        if let Some(max_files) = self.opts.max_files {
            if self.report.files_transferred >= max_files {
                return Err(SftpError::Rejected(format!(
                    "传输文件数已达上限（{max_files}），已中止"
                )));
            }
        }
        Ok(())
    }
}

/// 校验远端传输路径：禁止空路径、空字节，默认拦截对根目录 `/` 的直接操作。
pub(crate) fn validate_remote_transfer_path(remote_path: &str, allow_root: bool) -> Result<String, SftpError> {
    if remote_path.is_empty() || remote_path.contains('\0') {
        return Err(SftpError::Rejected("远端路径为空或包含非法空字节".into()));
    }
    let trimmed = remote_path.trim_end_matches('/');
    let cleaned = if trimmed.is_empty() {
        "/".to_string()
    } else {
        trimmed.to_string()
    };
    if !allow_root && cleaned == "/" {
        return Err(SftpError::Rejected("安全拦截：禁止直接对根目录 / 执行传输".into()));
    }
    Ok(cleaned)
}

/// 校验单个路径文件名片段在 POSIX 与 Windows 上均为安全的普通单段名称（防止 `..` 或 Windows 盘符前缀逃逸）。
fn is_safe_entry_name(name: &str) -> bool {
    if name.is_empty() || name == "." || name == ".." || name.contains('/') || name.contains('\\') || name.contains('\0') {
        return false;
    }
    #[cfg(windows)]
    if crate::transfer::sanitize_local_filename(name) != name {
        return false;
    }
    let mut comps = Path::new(name).components();
    matches!(comps.next(), Some(std::path::Component::Normal(_))) && comps.next().is_none()
}

/// 解析单文件上传的目标远端路径；目标为目录或以 `/` 结尾时自动拼接源文件名。
pub(crate) fn resolve_upload_dest_file(
    local_file: &Path,
    remote_path: &str,
    remote_is_dir: bool,
) -> Result<String, SftpError> {
    if remote_path.is_empty() || remote_path.contains('\0') {
        return Err(SftpError::Rejected("远端路径为空或包含非法空字节".into()));
    }
    if remote_is_dir || remote_path.ends_with('/') {
        let name = local_file
            .file_name()
            .and_then(|n| n.to_str())
            .filter(|n| is_safe_entry_name(n))
            .ok_or_else(|| SftpError::Rejected("无法解析本地文件名".into()))?;
        let base = remote_path.trim_end_matches('/');
        return Ok(if base.is_empty() {
            format!("/{name}")
        } else {
            format!("{base}/{name}")
        });
    }
    validate_remote_transfer_path(remote_path, false)
}

/// 解析单文件下载的目标本地路径；目标为目录或以路径分隔符结尾时自动拼接远端文件名。
pub(crate) fn resolve_download_dest_file(
    local_path: &Path,
    remote_file: &str,
    local_is_dir: bool,
) -> Result<std::path::PathBuf, SftpError> {
    let raw = local_path.to_string_lossy();
    if raw.is_empty() || raw.contains('\0') || remote_file.contains('\0') {
        return Err(SftpError::Rejected("路径为空或包含非法空字节".into()));
    }
    let ends_with_sep = raw.ends_with('/') || raw.ends_with('\\');
    if local_is_dir || ends_with_sep {
        let trimmed = remote_file.trim_end_matches('/');
        let name = trimmed.rsplit('/').next().unwrap_or("");
        if !is_safe_entry_name(name) {
            return Err(SftpError::Rejected("远端文件名非法，拒绝拼接本地路径".into()));
        }
        return Ok(local_path.join(name));
    }
    Ok(local_path.to_path_buf())
}

/// 分块流式拷贝：先缓读至多 4KB 做私钥头检测，再使用自适应大窗口（256KB -> 2MB）直写；`remaining_budget` 为 `None` 时不限大小。
pub(crate) fn copy_stream_checked<R: Read, W: Write>(
    reader: &mut R,
    writer: &mut W,
    remaining_budget: Option<u64>,
) -> Result<u64, SftpError> {
    let mut window = AdaptiveWindow::for_download();
    let mut buf = vec![0u8; window.current()];
    let mut probe = Vec::with_capacity(PRIVATE_KEY_PROBE_BYTES);
    let mut probe_flushed = false;
    let mut total = 0u64;

    loop {
        if buf.len() != window.current() {
            buf.resize(window.current(), 0);
        }
        let started = Instant::now();
        let n = reader.read(&mut buf)?;
        if n == 0 {
            break;
        }
        total = total.checked_add(n as u64).ok_or_else(|| SftpError::Rejected("传输字节数溢出".into()))?;
        if let Some(budget) = remaining_budget {
            if total > budget {
                return Err(SftpError::Rejected("传输总字节数超出本次上限，已中止".into()));
            }
        }
        if probe_flushed {
            writer.write_all(&buf[..n])?;
        } else {
            let need = PRIVATE_KEY_PROBE_BYTES - probe.len();
            let take = need.min(n);
            probe.extend_from_slice(&buf[..take]);
            if probe.len() == PRIVATE_KEY_PROBE_BYTES {
                flush_checked_probe(&probe, &buf[take..n], writer)?;
                probe_flushed = true;
            }
        }
        window.record(n, started.elapsed());
    }
    if !probe_flushed && !probe.is_empty() {
        flush_checked_probe(&probe, &[], writer)?;
    }
    writer.flush()?;
    Ok(total)
}

fn flush_checked_probe<W: Write>(probe: &[u8], rest: &[u8], writer: &mut W) -> Result<(), SftpError> {
    if looks_like_private_key(probe) {
        return Err(SftpError::Rejected("安全拦截：拒绝传输私钥内容".into()));
    }
    writer.write_all(probe)?;
    if !rest.is_empty() {
        writer.write_all(rest)?;
    }
    Ok(())
}

/// 将读取流原子写入本地文件：先落同目录临时文件，校验通过并刷盘后再替换目标，失败自动清理临时文件。
pub(crate) fn write_local_atomic<R: Read>(
    dest: &Path,
    reader: &mut R,
    overwrite: bool,
    remaining_budget: Option<u64>,
) -> Result<Option<u64>, SftpError> {
    if !overwrite && dest.exists() {
        return Ok(None);
    }
    let parent = dest.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or_else(|| Path::new("."));
    std::fs::create_dir_all(parent)?;
    let name = dest
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty())
        .ok_or_else(|| SftpError::Rejected("无效的本地目标路径".into()))?;
    let nonce = uuid::Uuid::new_v4().simple().to_string();
    let staging = parent.join(format!(".{name}.tianshell-dl-{nonce}"));

    let written = {
        let mut file = std::fs::OpenOptions::new().write(true).create_new(true).open(&staging)?;
        match copy_stream_checked(reader, &mut file, remaining_budget) {
            Ok(bytes) => bytes,
            Err(err) => {
                drop(file);
                let _ = std::fs::remove_file(&staging);
                return Err(err);
            }
        }
    };
    if !overwrite && dest.exists() {
        let _ = std::fs::remove_file(&staging);
        return Ok(None);
    }
    if let Err(err) = commit_local_file(&staging, dest, overwrite) {
        let _ = std::fs::remove_file(&staging);
        return Err(err);
    }
    Ok(Some(written))
}

fn commit_local_file(staging: &Path, dest: &Path, overwrite: bool) -> Result<(), SftpError> {
    if !overwrite {
        // 同目录硬链接只能新建，不能覆盖竞态中已出现的目标或符号链接。
        std::fs::hard_link(staging, dest)?;
        std::fs::remove_file(staging)?;
        return Ok(());
    }
    match std::fs::rename(staging, dest) {
        Ok(()) => Ok(()),
        Err(_) if overwrite && dest.is_file() => {
            // Windows 上目标已存在时 rename 会失败：先移入同目录隐藏备份名再替换，失败可回滚原文件。
            let parent = dest.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or_else(|| Path::new("."));
            let name = dest.file_name().and_then(|n| n.to_str()).unwrap_or("file");
            let backup = parent.join(format!(".{name}.tianshell-bak-{}", uuid::Uuid::new_v4().simple()));
            std::fs::rename(dest, &backup)?;
            if !overwrite {
        // 同目录硬链接只能新建，不能覆盖竞态中已出现的目标或符号链接。
        std::fs::hard_link(staging, dest)?;
        std::fs::remove_file(staging)?;
        return Ok(());
    }
    match std::fs::rename(staging, dest) {
                Ok(()) => {
                    let _ = std::fs::remove_file(&backup);
                    Ok(())
                }
                Err(rename_err) => {
                    let _ = std::fs::rename(&backup, dest);
                    Err(rename_err.into())
                }
            }
        }
        Err(err) => Err(err.into()),
    }
}

/// 远端分片上传暂存目标信息，供并发分片写入与最终原子提交使用。
#[derive(Debug, Clone)]
pub struct StagedUpload {
    pub target_path: String,
    pub staging_path: String,
    pub target_mode: Option<u32>,
}

/// 准备远端临时上传文件（可选递归建父目录），不触动原有目标文件。
pub fn open_staged_upload(sess: &Session, file_path: &str, ensure_parent: bool) -> Result<StagedUpload, SftpError> {
    let sftp = sess.sftp()?;
    if ensure_parent {
        let parent = parent_posix(file_path);
        if parent != "." && parent != "/" {
            ensure_remote_dir(&sftp, &parent)?;
        }
    }
    let target = follow_write_target(file_path, |path| classify_node(&sftp, path))?;
    let staging_path = staged_upload_path(&target.path, &uuid::Uuid::new_v4().simple().to_string())?;
    let mode = staging_mode(target.mode);
    let _file = sftp
        .open_mode(
            Path::new(&staging_path),
            ssh2::OpenFlags::WRITE | ssh2::OpenFlags::EXCLUSIVE,
            mode as i32,
            ssh2::OpenType::File,
        )
        .map_err(|err| format_sftp_write_error(err, &target.path))?;
    Ok(StagedUpload {
        target_path: target.path,
        staging_path,
        target_mode: target.mode,
    })
}

/// 在远端暂存文件的指定偏移位置执行滑动窗口流式写入（支持多连接分片并行与断点续传）。
pub fn write_staged_chunk<R: Read>(
    sess: &Session,
    staging_path: &str,
    offset: u64,
    reader: &mut R,
    check_private_key: bool,
    mut on_delta: impl FnMut(u64) -> bool,
) -> Result<u64, SftpError> {
    let sftp = sess.sftp()?;
    let mut file = sftp.open_mode(
        Path::new(staging_path),
        ssh2::OpenFlags::WRITE,
        0o600,
        ssh2::OpenType::File,
    )?;
    file.seek(SeekFrom::Start(offset))?;
    if check_private_key && offset == 0 {
        let mut head = [0u8; PRIVATE_KEY_PROBE_BYTES];
        let mut head_len = 0usize;
        while head_len < PRIVATE_KEY_PROBE_BYTES {
            let n = reader.read(&mut head[head_len..])?;
            if n == 0 {
                break;
            }
            head_len += n;
        }
        if looks_like_private_key(&head[..head_len]) {
            return Err(SftpError::Rejected("安全拦截：拒绝传输私钥内容".into()));
        }
        let mut chained = std::io::Cursor::new(&head[..head_len]).chain(reader);
        return copy_stream_pipelined(&mut chained, &mut file, &mut on_delta);
    }
    copy_stream_pipelined(reader, &mut file, &mut on_delta)
}

/// 恢复原文件权限并原子提交暂存上传文件，失败自动清理临时文件。
pub fn finalize_staged_upload(
    sess: &Session,
    staging_path: &str,
    target_path: &str,
    target_mode: Option<u32>,
) -> Result<(), SftpError> {
    let sftp = sess.sftp()?;
    let target = WriteTarget {
        path: target_path.to_string(),
        mode: target_mode,
    };
    if let Some(orig_mode) = target_mode {
        if let Err(err) = restore_staged_mode(&sftp, staging_path, orig_mode) {
            let _ = sftp.unlink(Path::new(staging_path));
            return Err(err);
        }
    }
    if let Err(err) = commit_staged_upload(&sftp, sess, staging_path, &target) {
        let _ = sftp.unlink(Path::new(staging_path));
        return Err(err);
    }
    Ok(())
}

/// 尽力清理取消或失败的分片暂存文件。
pub fn abort_staged_upload(sess: &Session, staging_path: &str) {
    if let Ok(sftp) = sess.sftp() {
        let _ = sftp.unlink(Path::new(staging_path));
    }
}

/// 通过 SFTP 将任意读取流使用自适应滑动窗口写入远端临时文件并原子提交，不限制文件大小，O(1) 内存占用。
pub fn write_stream<R: Read>(
    sess: &Session,
    file_path: &str,
    reader: &mut R,
    total_hint: u64,
    on_progress: impl FnMut(u64, u64) -> bool,
) -> Result<u64, SftpError> {
    write_stream_with_options(sess, file_path, reader, total_hint, false, on_progress)
}

/// 带 `ensure_parent`（文件夹上传自动递归建目录）选项的高速滑动窗口流式上传。
pub fn write_stream_with_options<R: Read>(
    sess: &Session,
    file_path: &str,
    reader: &mut R,
    total_hint: u64,
    ensure_parent: bool,
    mut on_progress: impl FnMut(u64, u64) -> bool,
) -> Result<u64, SftpError> {
    let sftp = sess.sftp()?;
    if ensure_parent {
        let parent = parent_posix(file_path);
        if parent != "." && parent != "/" {
            ensure_remote_dir(&sftp, &parent)?;
        }
    }
    let target = follow_write_target(file_path, |path| classify_node(&sftp, path))?;
    let temp = staged_upload_path(&target.path, &uuid::Uuid::new_v4().simple().to_string())?;
    let mode = staging_mode(target.mode);
    let written = {
        let mut file = sftp
            .open_mode(
                Path::new(&temp),
                ssh2::OpenFlags::WRITE | ssh2::OpenFlags::EXCLUSIVE,
                mode as i32,
                ssh2::OpenType::File,
            )
            .map_err(|err| format_sftp_write_error(err, &target.path))?;
        match copy_stream_with_progress(reader, &mut file, total_hint, &mut on_progress) {
            Ok(bytes) => bytes,
            Err(err) => {
                drop(file);
                let _ = sftp.unlink(Path::new(&temp));
                return Err(err);
            }
        }
    };
    if let Some(orig_mode) = target.mode {
        if let Err(err) = restore_staged_mode(&sftp, &temp, orig_mode) {
            let _ = sftp.unlink(Path::new(&temp));
            return Err(err);
        }
    }
    if let Err(err) = commit_staged_upload(&sftp, sess, &temp, &target) {
        let _ = sftp.unlink(Path::new(&temp));
        return Err(err);
    }
    Ok(written)
}

fn copy_stream_with_progress<R: Read, W: Write>(
    reader: &mut R,
    writer: &mut W,
    total_hint: u64,
    on_progress: &mut impl FnMut(u64, u64) -> bool,
) -> Result<u64, SftpError> {
    let mut sent = 0u64;
    copy_stream_pipelined(reader, writer, &mut |delta| {
        sent = sent.saturating_add(delta);
        on_progress(sent, total_hint.max(sent))
    })
}

/// 自适应滑动窗口补水写循环：借助 `writer.write()` 返回的部分 ACK 字节立即补充新数据，
/// 保证底层 `libssh2` SFTP 流水线永不排空，最高自动扩展至 4MB 窗口。
fn copy_stream_pipelined<R: Read, W: Write>(
    reader: &mut R,
    writer: &mut W,
    on_delta: &mut impl FnMut(u64) -> bool,
) -> Result<u64, SftpError> {
    let mut window = AdaptiveWindow::for_upload();
    let mut pending: Vec<u8> = Vec::with_capacity(window.current());
    let mut head = 0usize;
    let mut eof = false;
    let mut sent = 0u64;

    loop {
        let avail = pending.len().saturating_sub(head);
        let target_win = window.current().min(MAX_UPLOAD_WINDOW_BYTES);
        // 余量低于半窗时及时压缩并补水，保持未确认前缀不动以契合 libssh2 `already` 流水线复用机制。
        if !eof && (avail == 0 || avail < target_win / 2) {
            if head > 0 {
                pending.drain(..head);
                head = 0;
            }
            let room = target_win.saturating_sub(pending.len());
            if room > 0 {
                let old_len = pending.len();
                pending.resize(old_len + room, 0);
                let n = reader.read(&mut pending[old_len..])?;
                pending.truncate(old_len + n);
                if n == 0 {
                    eof = true;
                }
            }
        }
        if head >= pending.len() {
            if eof {
                break;
            }
            continue;
        }
        let started = Instant::now();
        let written = writer.write(&pending[head..])?;
        if written == 0 {
            return Err(std::io::Error::new(std::io::ErrorKind::WriteZero, "远端写入返回 0 字节").into());
        }
        head += written;
        sent = sent.saturating_add(written as u64);
        window.record(written, started.elapsed());
        if !on_delta(written as u64) {
            return Err(SftpError::Rejected("传输已取消".into()));
        }
    }
    writer.flush()?;
    // 结束前再确认一次取消状态，避免 EOF 与取消信号并发导致误提交半成品。
    if !on_delta(0) {
        return Err(SftpError::Rejected("传输已取消".into()));
    }
    Ok(sent)
}

/// 通过 SFTP 将任意读取流按 64KB 分块写入远端临时文件并原子提交（含首 4KB 私钥头检测），不占用整文件内存。
pub fn write_reader<R: Read>(
    sess: &Session,
    file_path: &str,
    reader: &mut R,
    remaining_budget: Option<u64>,
) -> Result<u64, SftpError> {
    let sftp = sess.sftp()?;
    write_reader_with_sftp(&sftp, sess, file_path, reader, remaining_budget)
}

fn write_reader_with_sftp<R: Read>(
    sftp: &ssh2::Sftp,
    sess: &Session,
    file_path: &str,
    reader: &mut R,
    remaining_budget: Option<u64>,
) -> Result<u64, SftpError> {
    let target = follow_write_target(file_path, |path| classify_node(sftp, path))?;
    let temp = staged_upload_path(&target.path, &uuid::Uuid::new_v4().simple().to_string())?;
    let mode = staging_mode(target.mode);
    let written = {
        let mut file = sftp
            .open_mode(
                Path::new(&temp),
                ssh2::OpenFlags::WRITE | ssh2::OpenFlags::EXCLUSIVE,
                mode as i32,
                ssh2::OpenType::File,
            )
            .map_err(|err| format_sftp_write_error(err, &target.path))?;
        match copy_stream_checked(reader, &mut file, remaining_budget) {
            Ok(bytes) => bytes,
            Err(err) => {
                drop(file);
                let _ = sftp.unlink(Path::new(&temp));
                return Err(err);
            }
        }
    };
    if let Some(orig_mode) = target.mode {
        if let Err(err) = restore_staged_mode(sftp, &temp, orig_mode) {
            let _ = sftp.unlink(Path::new(&temp));
            return Err(err);
        }
    }
    if let Err(err) = commit_staged_upload(sftp, sess, &temp, &target) {
        let _ = sftp.unlink(Path::new(&temp));
        return Err(err);
    }
    Ok(written)
}

fn restore_staged_mode(sftp: &ssh2::Sftp, temp: &str, mode: u32) -> Result<(), SftpError> {
    let mut stat = sftp.lstat(Path::new(temp))?;
    stat.perm = Some(mode);
    sftp.setstat(Path::new(temp), stat)?;
    Ok(())
}

/// 逐级确保远端目录存在，返回本次新建的目录数。
pub fn ensure_remote_dir(sftp: &ssh2::Sftp, dir_path: &str) -> Result<usize, SftpError> {
    let cleaned = validate_remote_transfer_path(dir_path, true)?;
    if cleaned == "/" || cleaned == "." {
        return Ok(0);
    }
    let absolute = cleaned.starts_with('/');
    let mut current = String::new();
    let mut created = 0usize;
    for part in cleaned.split('/').filter(|p| !p.is_empty()) {
        if absolute || !current.is_empty() {
            current.push('/');
        }
        current.push_str(part);
        match sftp.stat(Path::new(&current)) {
            Ok(st) if st.is_dir() => {}
            Ok(_) => return Err(SftpError::Rejected(format!("远端路径 {current} 已存在且不是目录"))),
            Err(err) if is_missing(&err) => {
                let path = Path::new(&current);
                match sftp.mkdir(path, 0o755) {
                    Ok(()) => created += 1,
                    // 并发创建只有在重新确认是目录后才算成功。
                    Err(_) if sftp.stat(path).is_ok_and(|st| st.is_dir()) => {}
                    Err(err) => return Err(format_sftp_write_error(err, &current)),
                }
            }
            Err(err) => return Err(err.into()),
        }
    }
    Ok(created)
}

/// 尝试按目标并发度拨号额外 SSH 连接；远端拒连时平滑停止，确保至少保留主连接继续传输。
fn dial_extra_sessions(
    target_workers: usize,
    dial_extra: &(impl Fn() -> Result<Session, String> + Sync),
) -> Vec<Session> {
    let mut extras = Vec::new();
    for _ in 1..target_workers {
        match dial_extra() {
            Ok(sess) => extras.push(sess),
            Err(_) => break,
        }
    }
    extras
}

struct ParallelCoord<'a> {
    segments: &'a [crate::transfer::Segment],
    next_idx: AtomicUsize,
    failed: AtomicBool,
    first_err: Mutex<Option<SftpError>>,
    bytes: AtomicU64,
}

impl<'a> ParallelCoord<'a> {
    fn new(segments: &'a [crate::transfer::Segment]) -> Self {
        Self {
            segments,
            next_idx: AtomicUsize::new(0),
            failed: AtomicBool::new(false),
            first_err: Mutex::new(None),
            bytes: AtomicU64::new(0),
        }
    }

    fn fail(&self, err: SftpError) {
        self.failed.store(true, Ordering::Relaxed);
        if let Ok(mut guard) = self.first_err.lock() {
            if guard.is_none() {
                *guard = Some(err);
            }
        }
    }
}

fn run_parallel_upload_worker(
    sess: &Session,
    local_file: &Path,
    staging_path: &str,
    coord: &ParallelCoord<'_>,
) {
    let step: Result<(), SftpError> = (|| {
        let mut src = std::fs::File::open(local_file)?;
        let sftp_w = sess.sftp()?;
        let mut remote_file = sftp_w.open_mode(
            Path::new(staging_path),
            ssh2::OpenFlags::WRITE,
            0o600,
            ssh2::OpenType::File,
        )?;
        while !coord.failed.load(Ordering::Relaxed) {
            let idx = coord.next_idx.fetch_add(1, Ordering::Relaxed);
            let Some(seg) = coord.segments.get(idx) else { break };
            src.seek(SeekFrom::Start(seg.offset))?;
            remote_file.seek(SeekFrom::Start(seg.offset))?;
            let mut slice = (&mut src).take(seg.len);
            let written = copy_stream_pipelined(&mut slice, &mut remote_file, &mut |delta| {
                coord.bytes.fetch_add(delta, Ordering::Relaxed);
                !coord.failed.load(Ordering::Relaxed)
            })?;
            if written != seg.len {
                return Err(SftpError::Rejected("上传期间源文件长度发生变化，请检查后再试。".into()));
            }
        }
        Ok(())
    })();
    if let Err(err) = step {
        coord.fail(err);
    }
}

fn run_parallel_download_worker(
    sess: &Session,
    clean_remote: &str,
    staging: &Path,
    coord: &ParallelCoord<'_>,
) {
    let step: Result<(), SftpError> = (|| {
        let sftp_w = sess.sftp()?;
        let mut rf = sftp_w.open(Path::new(clean_remote))?;
        let mut lf = std::fs::OpenOptions::new().write(true).open(staging)?;
        let mut win = AdaptiveWindow::for_download();
        let mut buf = vec![0u8; win.current()];
        while !coord.failed.load(Ordering::Relaxed) {
            let idx = coord.next_idx.fetch_add(1, Ordering::Relaxed);
            let Some(seg) = coord.segments.get(idx) else { break };
            rf.seek(SeekFrom::Start(seg.offset))?;
            lf.seek(SeekFrom::Start(seg.offset))?;
            let mut left = seg.len;
            while left > 0 {
                if buf.len() != win.current() {
                    buf.resize(win.current(), 0);
                }
                let want = (left as usize).min(buf.len());
                let started = Instant::now();
                let n = rf.read(&mut buf[..want])?;
                if n == 0 {
                    return Err(SftpError::Rejected("远端文件在并行下载期间发生截断".into()));
                }
                lf.write_all(&buf[..n])?;
                left -= n as u64;
                coord.bytes.fetch_add(n as u64, Ordering::Relaxed);
                win.record(n, started.elapsed());
            }
        }
        Ok(())
    })();
    if let Err(err) = step {
        coord.fail(err);
    }
}

/// 本地大文件（>= 64MB）多连接并行分段上传到远端 SFTP；额外连接被拒绝时自动降级，始终保留首 4KB 私钥拦截与原子提交。
pub fn transfer_upload_file_parallel(
    primary: &Session,
    local_file: &Path,
    remote_path: &str,
    opts: &TransferOptions,
    dial_extra: impl Fn() -> Result<Session, String> + Sync,
) -> Result<(TransferReport, usize), SftpError> {
    let total = std::fs::metadata(local_file)?.len();
    if total < PARALLEL_THRESHOLD_BYTES || opts.max_bytes.is_some_and(|max| total > max) {
        return Ok((transfer_upload_path(primary, local_file, remote_path, opts)?, 1));
    }
    let sftp = primary.sftp()?;
    let remote_is_dir = matches!(sftp.stat(Path::new(remote_path)), Ok(st) if st.is_dir());
    let dest = resolve_upload_dest_file(local_file, remote_path, remote_is_dir)?;
    let mut report = TransferReport {
        direction: "upload".into(),
        local_path: local_file.to_string_lossy().to_string(),
        remote_path: dest.clone(),
        ..TransferReport::default()
    };
    if !opts.overwrite && sftp.lstat(Path::new(&dest)).is_ok() {
        report.skipped.push(format!("{dest} (已存在)"));
        return Ok((report, 1));
    }
    let mut head = [0u8; PRIVATE_KEY_PROBE_BYTES];
    let head_n = std::fs::File::open(local_file)?.read(&mut head)?;
    if looks_like_private_key(&head[..head_n]) {
        return Err(SftpError::Rejected("安全拦截：拒绝传输私钥内容".into()));
    }
    let parent = parent_posix(&dest);
    if parent != "." && parent != "/" {
        report.dirs_created += ensure_remote_dir(&sftp, &parent)?;
    }
    drop(sftp);
    let staged = open_staged_upload(primary, &dest, false)?;
    let extras = dial_extra_sessions(choose_worker_count(total, DEFAULT_PARALLEL_WORKERS), &dial_extra);
    let workers = 1 + extras.len();
    let segments = plan_segments(0, total, PARALLEL_BLOCK_BYTES * 2);
    let coord = ParallelCoord::new(&segments);
    std::thread::scope(|scope| {
        for extra in &extras {
            scope.spawn(|| run_parallel_upload_worker(extra, local_file, &staged.staging_path, &coord));
        }
        run_parallel_upload_worker(primary, local_file, &staged.staging_path, &coord);
    });
    if let Some(err) = coord.first_err.into_inner().ok().flatten() {
        abort_staged_upload(primary, &staged.staging_path);
        return Err(err);
    }
    finalize_staged_upload(primary, &staged.staging_path, &staged.target_path, staged.target_mode)?;
    report.files_transferred = 1;
    report.total_bytes = coord.bytes.load(Ordering::Relaxed);
    Ok((report, workers))
}

/// 远端大文件（>= 64MB）多连接并行分段下载到本地文件；额外连接被拒绝时自动降级，始终保留首 4KB 私钥拦截与原子替换。
pub fn transfer_download_file_parallel(
    primary: &Session,
    remote_path: &str,
    local_path: &Path,
    opts: &TransferOptions,
    dial_extra: impl Fn() -> Result<Session, String> + Sync,
) -> Result<(TransferReport, usize), SftpError> {
    let clean_remote = validate_remote_transfer_path(remote_path, false)?;
    let sftp = primary.sftp()?;
    let stat = sftp.stat(Path::new(&clean_remote))?;
    let total = stat.size.unwrap_or(0);
    if read_node(stat.perm) != ReadNode::Regular
        || total < PARALLEL_THRESHOLD_BYTES
        || opts.max_bytes.is_some_and(|max| total > max)
    {
        drop(sftp);
        return Ok((transfer_download_path(primary, remote_path, local_path, opts)?, 1));
    }
    let dest = resolve_download_dest_file(local_path, &clean_remote, local_path.is_dir())?;
    let mut report = TransferReport {
        direction: "download".into(),
        local_path: dest.to_string_lossy().to_string(),
        remote_path: clean_remote.clone(),
        ..TransferReport::default()
    };
    if !opts.overwrite && dest.exists() {
        report.skipped.push(format!("{} (已存在)", dest.display()));
        return Ok((report, 1));
    }
    let mut head = [0u8; PRIVATE_KEY_PROBE_BYTES];
    let head_n = sftp.open(Path::new(&clean_remote))?.read(&mut head)?;
    if looks_like_private_key(&head[..head_n]) {
        return Err(SftpError::Rejected("安全拦截：拒绝传输私钥内容".into()));
    }
    drop(sftp);
    let parent = dest.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or_else(|| Path::new("."));
    std::fs::create_dir_all(parent)?;
    let name = dest
        .file_name()
        .and_then(|n| n.to_str())
        .filter(|n| !n.is_empty())
        .ok_or_else(|| SftpError::Rejected("无效的本地目标路径".into()))?;
    let staging = parent.join(format!(".{name}.tianshell-dl-{}", uuid::Uuid::new_v4().simple()));
    std::fs::OpenOptions::new().write(true).create_new(true).open(&staging)?.set_len(total)?;
    let extras = dial_extra_sessions(choose_worker_count(total, DEFAULT_PARALLEL_WORKERS), &dial_extra);
    let workers = 1 + extras.len();
    let segments = plan_segments(0, total, PARALLEL_BLOCK_BYTES * 2);
    let coord = ParallelCoord::new(&segments);
    std::thread::scope(|scope| {
        for extra in &extras {
            scope.spawn(|| run_parallel_download_worker(extra, &clean_remote, &staging, &coord));
        }
        run_parallel_download_worker(primary, &clean_remote, &staging, &coord);
    });
    if let Some(err) = coord.first_err.into_inner().ok().flatten() {
        let _ = std::fs::remove_file(&staging);
        return Err(err);
    }
    if let Err(err) = commit_local_file(&staging, &dest, opts.overwrite) {
        let _ = std::fs::remove_file(&staging);
        return Err(err);
    }
    report.files_transferred = 1;
    report.total_bytes = coord.bytes.load(Ordering::Relaxed);
    Ok((report, workers))
}

/// 流式上传本地文件或目录到远端 SFTP，绕开 LLM 上下文与 base64 编码开销。
pub fn transfer_upload_path(
    sess: &Session,
    local_path: &Path,
    remote_path: &str,
    opts: &TransferOptions,
) -> Result<TransferReport, SftpError> {
    let meta = std::fs::metadata(local_path)?;
    let sftp = sess.sftp()?;
    let mut run = TransferRun::new("upload", local_path, remote_path, opts);
    if meta.is_file() {
        let remote_is_dir = matches!(sftp.stat(Path::new(remote_path)), Ok(st) if st.is_dir());
        let dest = resolve_upload_dest_file(local_path, remote_path, remote_is_dir)?;
        run.report.remote_path = dest.clone();
        let parent = parent_posix(&dest);
        if parent != "." && parent != "/" {
            run.report.dirs_created += ensure_remote_dir(&sftp, &parent)?;
        }
        upload_one_file(&sftp, sess, local_path, &dest, &mut run)?;
        return Ok(run.report);
    }
    if meta.is_dir() {
        let dest_dir = validate_remote_transfer_path(remote_path, false)?;
        run.report.remote_path = dest_dir.clone();
        run.report.dirs_created += ensure_remote_dir(&sftp, &dest_dir)?;
        upload_dir_rec(&sftp, sess, local_path, &dest_dir, 0, &mut run)?;
        return Ok(run.report);
    }
    Err(SftpError::Rejected("本地路径既不是普通文件也不是目录".into()))
}

fn upload_one_file(
    sftp: &ssh2::Sftp,
    sess: &Session,
    local_file: &Path,
    remote_dest: &str,
    run: &mut TransferRun<'_>,
) -> Result<(), SftpError> {
    if !run.opts.overwrite && sftp.lstat(Path::new(remote_dest)).is_ok() {
        run.report.skipped.push(format!("{remote_dest} (已存在)"));
        return Ok(());
    }
    run.ensure_file_quota()?;
    let mut src = std::fs::File::open(local_file)?;
    let bytes = write_reader_with_sftp(sftp, sess, remote_dest, &mut src, run.remaining_bytes())?;
    run.report.files_transferred += 1;
    run.report.total_bytes += bytes;
    Ok(())
}

fn upload_dir_rec(
    sftp: &ssh2::Sftp,
    sess: &Session,
    local_dir: &Path,
    remote_dir: &str,
    depth: usize,
    run: &mut TransferRun<'_>,
) -> Result<(), SftpError> {
    if depth >= MAX_TRANSFER_DEPTH {
        return Err(SftpError::Rejected(format!("目录递归深度超过上限 ({MAX_TRANSFER_DEPTH})")));
    }
    for entry in std::fs::read_dir(local_dir)? {
        let entry = entry?;
        let path = entry.path();
        let ftype = entry.file_type()?;
        if ftype.is_symlink() {
            run.report.skipped.push(format!("{} (符号链接)", path.display()));
            continue;
        }
        let Some(name) = entry.file_name().to_str().map(str::to_string) else {
            run.report.skipped.push(format!("{} (非 UTF-8 文件名)", path.display()));
            continue;
        };
        let child_remote = format!("{}/{}", remote_dir.trim_end_matches('/'), name);
        if ftype.is_dir() {
            run.report.dirs_created += ensure_remote_dir(sftp, &child_remote)?;
            upload_dir_rec(sftp, sess, &path, &child_remote, depth + 1, run)?;
        } else if ftype.is_file() {
            upload_one_file(sftp, sess, &path, &child_remote, run)?;
        }
    }
    Ok(())
}

/// 流式下载远端 SFTP 文件或目录到本地文件系统，绕开 LLM 上下文与 base64 编码开销。
pub fn transfer_download_path(
    sess: &Session,
    remote_path: &str,
    local_path: &Path,
    opts: &TransferOptions,
) -> Result<TransferReport, SftpError> {
    let clean_remote = validate_remote_transfer_path(remote_path, false)?;
    let sftp = sess.sftp()?;
    let stat = sftp.stat(Path::new(&clean_remote))?;
    let mut run = TransferRun::new("download", local_path, &clean_remote, opts);
    match read_node(stat.perm) {
        ReadNode::Regular => {
            let dest = resolve_download_dest_file(local_path, &clean_remote, local_path.is_dir())?;
            run.report.local_path = dest.to_string_lossy().to_string();
            download_one_file(&sftp, &clean_remote, &dest, &mut run)?;
            Ok(run.report)
        }
        ReadNode::Directory => {
            if !local_path.exists() {
                std::fs::create_dir_all(local_path)?;
                run.report.dirs_created += 1;
            } else if !local_path.is_dir() {
                return Err(SftpError::Rejected("本地目标路径已存在且不是目录".into()));
            }
            download_dir_rec(&sftp, &clean_remote, local_path, 0, &mut run)?;
            Ok(run.report)
        }
        ReadNode::Special => Err(SftpError::Rejected("远端路径不是普通文件或目录，拒绝下载".into())),
    }
}

fn download_one_file(
    sftp: &ssh2::Sftp,
    remote_file: &str,
    local_dest: &Path,
    run: &mut TransferRun<'_>,
) -> Result<(), SftpError> {
    if !run.opts.overwrite && local_dest.exists() {
        run.report.skipped.push(format!("{} (已存在)", local_dest.display()));
        return Ok(());
    }
    run.ensure_file_quota()?;
    let mut file = sftp.open(Path::new(remote_file))?;
    match write_local_atomic(local_dest, &mut file, run.opts.overwrite, run.remaining_bytes())? {
        Some(bytes) => {
            run.report.files_transferred += 1;
            run.report.total_bytes += bytes;
        }
        None => run.report.skipped.push(format!("{} (已存在)", local_dest.display())),
    }
    Ok(())
}

/// 本地已有目录不能把递归下载重定向到另一处。
fn check_download_directory(path: &Path) -> Result<(), SftpError> {
    let meta = std::fs::symlink_metadata(path)?;
    #[cfg(windows)]
    let redirected = {
        use std::os::windows::fs::MetadataExt;
        const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x400;
        meta.file_attributes() & FILE_ATTRIBUTE_REPARSE_POINT != 0
    };
    #[cfg(not(windows))]
    let redirected = meta.file_type().is_symlink();
    if !meta.is_dir() || redirected {
        return Err(SftpError::Rejected(format!(
            "无法安全写入 {}，请选择不含链接的普通目录。", path.display()
        )));
    }
    Ok(())
}

fn download_dir_rec(
    sftp: &ssh2::Sftp,
    remote_dir: &str,
    local_dir: &Path,
    depth: usize,
    run: &mut TransferRun<'_>,
) -> Result<(), SftpError> {
    if depth >= MAX_TRANSFER_DEPTH {
        return Err(SftpError::Rejected(format!("目录递归深度超过上限 ({MAX_TRANSFER_DEPTH})")));
    }
    check_download_directory(local_dir)?;
    for (entry_path, stat) in sftp.readdir(Path::new(remote_dir))? {
        let name = entry_path.file_name().and_then(|n| n.to_str()).unwrap_or("");
        if !is_safe_entry_name(name) {
            return Err(SftpError::Rejected(format!(
                "目录 {remote_dir} 中有本机无法原样保存的文件名，请检查名称后重试。"
            )));
        }
        let child_remote = format!("{}/{}", remote_dir.trim_end_matches('/'), name);
        let perm = stat.perm.unwrap_or(0);
        if (perm & 0o170000) == 0o120000 {
            run.report.skipped.push(format!("{child_remote} (符号链接)"));
            continue;
        }
        let child_local = local_dir.join(name);
        match read_node(stat.perm) {
            ReadNode::Directory => {
                if !child_local.exists() {
                    std::fs::create_dir_all(&child_local)?;
                    run.report.dirs_created += 1;
                }
                download_dir_rec(sftp, &child_remote, &child_local, depth + 1, run)?;
            }
            ReadNode::Regular => download_one_file(sftp, &child_remote, &child_local, run)?,
            ReadNode::Special => run.report.skipped.push(format!("{child_remote} (特殊文件)")),
        }
    }
    Ok(())
}

pub const MAX_LIST_PAGE_LIMIT: usize = 1000;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LineSlice {
    pub content: String,
    pub start_line: usize,
    pub end_line: usize,
    pub total_lines: usize,
    pub exact_line_numbers: bool,
}

#[derive(Debug, Clone, Default)]
pub struct ListQuery {
    pub glob: Option<String>,
    pub kind: Option<String>,
    pub sort_by: String,
    pub desc: bool,
    pub offset: usize,
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListPage {
    pub path: String,
    pub total: usize,
    pub returned: usize,
    pub offset: usize,
    pub has_more: bool,
    pub entries: Vec<SftpEntry>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SftpStatInfo {
    pub path: String,
    pub kind: String,
    pub size: u64,
    pub mtime_ms: u64,
    pub mode: u32,
    pub mode_octal: String,
    pub permissions: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub symlink_target: Option<String>,
}

/// 按行范围或尾部行数切分文本，可选前置 1-based 行号；不触发额外网络往返。
pub fn slice_text_lines(
    text: &str,
    start_line: Option<usize>,
    end_line: Option<usize>,
    tail_lines: Option<usize>,
    numbered: bool,
    exact_line_numbers: bool,
) -> LineSlice {
    let lines: Vec<&str> = text.lines().collect();
    let total_lines = lines.len();
    if total_lines == 0 {
        return LineSlice {
            content: String::new(),
            start_line: 0,
            end_line: 0,
            total_lines: 0,
            exact_line_numbers,
        };
    }
    let (start_idx, end_idx) = if let Some(tail_n) = tail_lines {
        let count = tail_n.clamp(1, total_lines);
        (total_lines - count, total_lines)
    } else {
        let start = start_line.unwrap_or(1).max(1).saturating_sub(1).min(total_lines);
        let end = end_line.map(|e| e.min(total_lines)).unwrap_or(total_lines).max(start);
        (start, end)
    };
    let slice = &lines[start_idx..end_idx];
    let content = if numbered {
        slice
            .iter()
            .enumerate()
            .map(|(i, line)| format!("{:>6} | {line}", start_idx + i + 1))
            .collect::<Vec<_>>()
            .join("\n")
    } else {
        slice.join("\n")
    };
    LineSlice {
        content,
        start_line: if slice.is_empty() { 0 } else { start_idx + 1 },
        end_line: if slice.is_empty() { 0 } else { end_idx },
        total_lines,
        exact_line_numbers,
    }
}

/// 迭代式通配符匹配（支持 `*` 与 `?`），无递归爆栈与 ReDoS 风险。
pub fn glob_match(pattern: &str, text: &str) -> bool {
    let p: Vec<char> = pattern.chars().collect();
    let t: Vec<char> = text.chars().collect();
    let (mut pi, mut ti) = (0usize, 0usize);
    let (mut star_p, mut star_t) = (None, 0usize);

    while ti < t.len() {
        if pi < p.len() && (p[pi] == '?' || p[pi] == t[ti]) {
            pi += 1;
            ti += 1;
        } else if pi < p.len() && p[pi] == '*' {
            star_p = Some(pi);
            star_t = ti;
            pi += 1;
        } else if let Some(sp) = star_p {
            pi = sp + 1;
            star_t += 1;
            ti = star_t;
        } else {
            return false;
        }
    }
    while pi < p.len() && p[pi] == '*' {
        pi += 1;
    }
    pi == p.len()
}

/// 对目录项按类型与通配符过滤，排序后执行偏移分页，返回总数与是否有下一页。
/// 独立切片入口保留给测试与轻量调用；HTTP/MCP 热路径直接复用 `DirSnapshot` 预排序索引。
pub fn filter_list_entries(path: &str, entries: &[SftpEntry], query: &ListQuery) -> ListPage {
    DirSnapshot::new(path.to_string(), entries.to_vec()).filter_page(query)
}

/// Web 文件面板的分页查询：与前端一致，目录始终优先，再按字段与方向排序。
#[derive(Debug, Clone)]
pub struct WebListQuery {
    pub offset: usize,
    pub limit: usize,
    pub sort_by: String,
    pub desc: bool,
    pub glob: Option<String>,
    pub show_hidden: bool,
}

impl Default for WebListQuery {
    fn default() -> Self {
        Self {
            offset: 0,
            limit: 200,
            sort_by: "name".into(),
            desc: false,
            glob: None,
            show_hidden: true,
        }
    }
}

/// 对 Web 目录列表执行隐藏项/通配符过滤、目录优先排序和偏移分页。
pub fn page_list_entries(path: &str, entries: &[SftpEntry], query: &WebListQuery) -> ListPage {
    DirSnapshot::new(path.to_string(), entries.to_vec()).page(query)
}

/// 读取远端路径元数据（lstat，符号链接同时解析指向目标）。
pub fn stat_entry(sess: &Session, file_path: &str) -> Result<SftpStatInfo, SftpError> {
    if file_path.is_empty() || file_path.contains('\0') {
        return Err(SftpError::Rejected("路径为空或包含非法空字节".into()));
    }
    let sftp = sess.sftp()?;
    let stat = sftp.lstat(Path::new(file_path))?;
    let raw_mode = stat.perm.unwrap_or(0);
    let kind = if (raw_mode & 0o170000) == 0o040000 {
        "dir"
    } else if (raw_mode & 0o170000) == 0o120000 {
        "symlink"
    } else {
        "file"
    };
    let symlink_target = if kind == "symlink" {
        sftp.readlink(Path::new(file_path))
            .ok()
            .and_then(|p| p.to_str().map(str::to_string))
    } else {
        None
    };
    let mode = raw_mode & 0o7777;
    Ok(SftpStatInfo {
        path: file_path.to_string(),
        kind: kind.to_string(),
        size: stat.size.unwrap_or(0),
        mtime_ms: stat.mtime.unwrap_or(0).saturating_mul(1000),
        mode,
        mode_octal: format!("{mode:04o}"),
        permissions: format_unix_mode(raw_mode),
        symlink_target,
    })
}

/// 严格按八进制解析 POSIX 权限（如 `"755"`、`"0644"`、`"0o1777"`），防止十进制误传。
pub fn parse_octal_mode(raw: &str) -> Result<u32, SftpError> {
    let trimmed = raw.trim();
    let digits = trimmed
        .strip_prefix("0o")
        .or_else(|| trimmed.strip_prefix("0O"))
        .unwrap_or(trimmed);
    if !(3..=4).contains(&digits.len()) || !digits.bytes().all(|b| (b'0'..=b'7').contains(&b)) {
        return Err(SftpError::Rejected(format!(
            "无效的八进制权限「{raw}」，请传 3~4 位八进制数（如 0644、0755）"
        )));
    }
    u32::from_str_radix(digits, 8)
        .map_err(|_| SftpError::Rejected(format!("无效的八进制权限「{raw}」")))
}

/// 带非空目录保护的 SFTP 删除：未传 `recursive=true` 时拒绝删除非空目录，且始终不跟随目录符号链接。
pub fn remove_path_guarded(sess: &Session, file_path: &str, recursive: bool) -> Result<(), SftpError> {
    if file_path.trim_end_matches('/').rsplit('/').next().is_none_or(|s| matches!(s, "" | "." | "..")) {
        return Err(SftpError::Rejected("安全拦截：禁止删除根目录 /".into()));
    }
    let sftp = sess.sftp()?;
    let stat = sftp.lstat(Path::new(file_path))?;
    if remove_action(stat.file_type().is_symlink(), stat.is_dir()) == RemoveAction::Recurse && !recursive {
        let has_children = sftp.readdir(Path::new(file_path))?.into_iter().any(|(p, _)| {
            let name = p.file_name().and_then(|n| n.to_str()).unwrap_or("");
            !name.is_empty() && name != "." && name != ".."
        });
        if has_children {
            return Err(SftpError::Rejected(
                "目标是非空目录，请显式设置 recursive=true 确认递归删除".into(),
            ));
        }
        sftp.rmdir(Path::new(file_path))?;
        return Ok(());
    }
    remove_rec(&sftp, file_path, 0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn archive_directory_symlink_uses_the_target_directory() {
        let resolved = follow_archive_tree("/tmp/qa/link", |path| match path {
            "/tmp/qa/link" => Ok(ArchiveNode::Symlink("real".into())),
            "/tmp/qa/real" => Ok(ArchiveNode::Directory),
            other => panic!("{other}"),
        })
        .unwrap();
        assert_eq!(resolved, "/tmp/qa/real");

        let plain = follow_archive_tree("/tmp/qa/real", |path| {
            assert_eq!(path, "/tmp/qa/real");
            Ok(ArchiveNode::Directory)
        })
        .unwrap();
        assert_eq!(plain, "/tmp/qa/real");

        let file_link = follow_archive_tree("/tmp/qa/file-link", |path| match path {
            "/tmp/qa/file-link" => Ok(ArchiveNode::Symlink("a.txt".into())),
            "/tmp/qa/a.txt" => Ok(ArchiveNode::Other),
            other => panic!("{other}"),
        })
        .unwrap();
        assert_eq!(file_link, "/tmp/qa/file-link");

        let dotted = follow_archive_tree("/tmp/qa/link", |path| match path {
            "/tmp/qa/link" => Ok(ArchiveNode::Symlink("../secret".into())),
            "/tmp/qa/../secret" => Ok(ArchiveNode::Directory),
            other => panic!("{other}"),
        })
        .unwrap();
        assert_eq!(dotted, "/tmp/qa/../secret");

        let absolute = follow_archive_tree("/tmp/qa/link", |path| match path {
            "/tmp/qa/link" => Ok(ArchiveNode::Symlink("/var/data".into())),
            "/var/data" => Ok(ArchiveNode::Directory),
            other => panic!("{other}"),
        })
        .unwrap();
        assert_eq!(absolute, "/var/data");

        let missing = follow_archive_tree("/tmp/qa/link", |path| match path {
            "/tmp/qa/link" => Ok(ArchiveNode::Symlink("missing".into())),
            "/tmp/qa/missing" => Ok(ArchiveNode::Missing),
            other => panic!("{other}"),
        })
        .unwrap_err();
        assert!(missing.to_string().contains("没有打包"), "{missing}");

        let deep = follow_archive_tree("/tmp/qa/a", |_| Ok(ArchiveNode::Symlink("a".into()))).unwrap_err();
        assert!(deep.to_string().contains("太深"), "{deep}");
    }

    #[test]
    fn special_nodes_are_not_regular_files() {
        assert_eq!(read_node(Some(0o100644)), ReadNode::Regular);
        assert_eq!(read_node(Some(0o100000)), ReadNode::Regular);
        assert_eq!(read_node(Some(0o644)), ReadNode::Regular);
        assert_eq!(read_node(None), ReadNode::Regular);
        assert_eq!(read_node(Some(0o040755)), ReadNode::Directory);
        assert_eq!(read_node(Some(0o010644)), ReadNode::Special);
        assert_eq!(read_node(Some(0o020666)), ReadNode::Special);
        assert_eq!(read_node(Some(0o060666)), ReadNode::Special);
        assert_eq!(read_node(Some(0o140777)), ReadNode::Special);
    }

    #[test]
    fn a_symlink_is_removed_without_walking_into_its_target() {
        assert_eq!(remove_action(true, true), RemoveAction::Unlink);
        assert_eq!(remove_action(true, false), RemoveAction::Unlink);
        assert_eq!(remove_action(false, true), RemoveAction::Recurse);
        assert_eq!(remove_action(false, false), RemoveAction::Unlink);
    }

    #[cfg(unix)]
    #[test]
    fn local_symlink_metadata_selects_unlink_and_leaves_the_target() {
        let root = std::env::temp_dir().join(format!("ts-unlink-{}", std::process::id()));
        let real = root.join("real");
        let keep = real.join("keep");
        std::fs::create_dir_all(&keep).unwrap();
        std::fs::write(keep.join("data.txt"), b"keep-me").unwrap();
        let link = root.join("link");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        assert!(check_download_directory(&real).is_ok());
        assert!(check_download_directory(&link).is_err());
        let followed = std::fs::metadata(&link).unwrap();
        assert!(followed.is_dir());
        assert_eq!(remove_action(false, followed.is_dir()), RemoveAction::Recurse);
        let own = std::fs::symlink_metadata(&link).unwrap();
        let action = remove_action(own.file_type().is_symlink(), own.file_type().is_dir());
        assert_eq!(action, RemoveAction::Unlink);
        std::fs::remove_file(&link).unwrap();
        assert!(keep.join("data.txt").is_file());
        assert_eq!(std::fs::read(keep.join("data.txt")).unwrap(), b"keep-me");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn staged_upload_keeps_a_sibling_temp_name() {
        let staged = staged_upload_path("/var/app.log", "abc123").unwrap();
        assert_eq!(staged, "/var/.app.log.tianshell-uploading-abc123");
        assert!(staged_upload_path("/var/app.log", "ab/cd").is_err());
        assert!(staged_upload_path("/", "abc").is_err());
        assert!(staged_upload_path("/var/..", "abc").is_err());
        assert_eq!(staged_upload_path("notes.txt", "abc123").unwrap(), ".notes.txt.tianshell-uploading-abc123");
        assert_eq!(staging_mode(Some(0o600)), 0o600);
        assert_eq!(staging_mode(Some(0o1644)), 0o644);
        assert_eq!(staging_mode(None), 0o644);
    }

    #[test]
    fn write_target_follows_a_file_symlink_and_rejects_a_directory() {
        assert_eq!(join_link_target("/qa/sub/link", "../real/data.txt"), "/qa/sub/../real/data.txt");
        assert_eq!(join_link_target("/qa/link", "/abs/data.txt"), "/abs/data.txt");
        assert_eq!(join_link_target("notes.txt", "other.txt"), "other.txt");
        assert_eq!(join_link_target("dir/link", "../other.txt"), "dir/../other.txt");
        let file = follow_write_target("/qa/sub/link", |path| {
            if path == "/qa/sub/link" {
                Ok(NodeKind::Symlink("../real/data.txt".into()))
            } else if path == "/qa/sub/../real/data.txt" {
                Ok(NodeKind::File { mode: Some(0o700) })
            } else {
                Ok(NodeKind::Missing)
            }
        })
        .unwrap();
        assert_eq!(file.path, "/qa/sub/../real/data.txt");
        assert_eq!(file.mode, Some(0o700));
        let missing = follow_write_target("/qa/new.txt", |_| Ok(NodeKind::Missing)).unwrap();
        assert_eq!(missing.mode, None);
        let dir = follow_write_target("/qa/logs", |_| Ok(NodeKind::Directory)).unwrap_err();
        assert!(dir.to_string().contains("目录"));
        let deep = follow_write_target("/qa/loop", |_| Ok(NodeKind::Symlink("/qa/loop".into()))).unwrap_err();
        assert!(deep.to_string().contains("太深"));
    }

    #[test]
    fn truncating_open_discards_original_bytes_before_the_write_finishes() {
        let root = std::env::temp_dir().join(format!("ts-trunc-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let dest = root.join("keep.txt");
        std::fs::write(&dest, b"original-secret").unwrap();
        let file = std::fs::File::create(&dest).unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), b"");
        drop(file);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn staged_replace_keeps_original_until_rename() {
        let root = std::env::temp_dir().join(format!("ts-stage-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let dest = root.join("keep.txt");
        std::fs::write(&dest, b"original-secret").unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&dest, std::fs::Permissions::from_mode(0o700)).unwrap();
        }
        let dest_text = dest.to_str().unwrap();
        let target = follow_write_target(dest_text, local_node).unwrap();
        let temp = staged_upload_path(&target.path, "abc123").unwrap();
        std::fs::write(&temp, b"partial").unwrap();
        std::fs::remove_file(&temp).unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), b"original-secret");
        assert!(!std::path::Path::new(&temp).exists());

        let temp = staged_upload_path(&target.path, "def456").unwrap();
        std::fs::write(&temp, b"new-bytes").unwrap();
        #[cfg(unix)]
        if let Some(mode) = target.mode {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&temp, std::fs::Permissions::from_mode(mode)).unwrap();
        }
        std::fs::rename(&temp, &target.path).unwrap();
        assert_eq!(std::fs::read(&dest).unwrap(), b"new-bytes");
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&dest).unwrap().permissions().mode() & 0o777;
            assert_eq!(mode, 0o700);
        }
        let _ = std::fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn staged_replace_updates_a_symlink_target_without_replacing_the_link() {
        use std::os::unix::fs::PermissionsExt;
        let root = std::env::temp_dir().join(format!("ts-stage-link-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let real = root.join("real.txt");
        std::fs::write(&real, b"original-secret").unwrap();
        std::fs::set_permissions(&real, std::fs::Permissions::from_mode(0o600)).unwrap();
        let link = root.join("link");
        std::os::unix::fs::symlink(&real, &link).unwrap();
        let followed = std::fs::File::create(&link).unwrap();
        assert_eq!(std::fs::read(&real).unwrap(), b"");
        drop(followed);
        std::fs::write(&real, b"original-secret").unwrap();
        std::fs::set_permissions(&real, std::fs::Permissions::from_mode(0o600)).unwrap();

        let target = follow_write_target(link.to_str().unwrap(), local_node).unwrap();
        assert_eq!(target.path, real.to_str().unwrap());
        assert_eq!(target.mode, Some(0o600));
        let temp = staged_upload_path(&target.path, "abc123").unwrap();
        std::fs::write(&temp, b"partial").unwrap();
        std::fs::remove_file(&temp).unwrap();
        assert_eq!(std::fs::read(&real).unwrap(), b"original-secret");
        assert!(std::fs::symlink_metadata(&link).unwrap().file_type().is_symlink());

        let temp = staged_upload_path(&target.path, "def456").unwrap();
        std::fs::write(&temp, b"new-bytes").unwrap();
        std::fs::set_permissions(&temp, std::fs::Permissions::from_mode(0o600)).unwrap();
        std::fs::rename(&temp, &target.path).unwrap();
        assert_eq!(std::fs::read(&real).unwrap(), b"new-bytes");
        assert_eq!(std::fs::metadata(&real).unwrap().permissions().mode() & 0o777, 0o600);
        assert!(std::fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
        assert_eq!(std::fs::read_link(&link).unwrap(), real);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn private_replacement_is_unreadable_before_the_first_byte() {
        use std::io::Write;
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        let root = std::env::temp_dir().join(format!("ts-mode-{}", std::process::id()));
        std::fs::create_dir_all(&root).unwrap();
        let mode = staging_mode(Some(0o600));
        assert_eq!(mode, 0o600);
        let temp = root.join(".keep.txt.tianshell-uploading-abc123");
        let mut file = std::fs::OpenOptions::new().write(true).create_new(true).mode(mode).open(&temp).unwrap();
        let before = std::fs::symlink_metadata(&temp).unwrap().permissions().mode() & 0o777;
        assert_eq!(before & 0o077, 0);
        file.write_all(b"secret-bytes").unwrap();
        let during = std::fs::symlink_metadata(&temp).unwrap().permissions().mode() & 0o777;
        assert_eq!(during & 0o077, 0);
        let wide = root.join("wide.txt");
        std::fs::OpenOptions::new().write(true).create_new(true).mode(0o644).open(&wide).unwrap();
        let wide_mode = std::fs::symlink_metadata(&wide).unwrap().permissions().mode() & 0o777;
        assert_ne!(wide_mode & 0o044, 0);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    #[test]
    fn symlink_parent_dotdot_follows_the_filesystem_not_the_lexical_path() {
        let root = std::env::temp_dir().join(format!("ts-lex-{}", std::process::id()));
        let var_dir = root.join("var");
        let data_log = root.join("data").join("log");
        std::fs::create_dir_all(&var_dir).unwrap();
        std::fs::create_dir_all(&data_log).unwrap();
        let victim = var_dir.join("only-here.txt");
        let physical = root.join("data").join("only-here.txt");
        std::fs::write(&victim, b"do-not-touch").unwrap();
        std::fs::write(&physical, b"physical-original").unwrap();
        std::os::unix::fs::symlink(&data_log, var_dir.join("log")).unwrap();
        std::os::unix::fs::symlink("../only-here.txt", data_log.join("pointer")).unwrap();
        let start = var_dir.join("log").join("pointer");
        let target = follow_write_target(start.to_str().unwrap(), local_node).unwrap();
        let resolved = std::fs::canonicalize(&target.path).unwrap();
        assert_eq!(resolved, std::fs::canonicalize(&physical).unwrap());
        assert_ne!(resolved, std::fs::canonicalize(&victim).unwrap());
        std::fs::write(&target.path, b"updated-physical").unwrap();
        assert_eq!(std::fs::read(&physical).unwrap(), b"updated-physical");
        assert_eq!(std::fs::read(&victim).unwrap(), b"do-not-touch");
        let temp = staged_upload_path(&target.path, "abc123").unwrap();
        std::fs::write(&temp, b"staged").unwrap();
        assert_eq!(std::fs::canonicalize(&temp).unwrap().parent().unwrap(), std::fs::canonicalize(root.join("data")).unwrap());
        assert!(!var_dir.join(".only-here.txt.tianshell-uploading-abc123").exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[cfg(unix)]
    fn local_node(path: &str) -> Result<NodeKind, SftpError> {
        match std::fs::symlink_metadata(path) {
            Err(err) if err.kind() == std::io::ErrorKind::NotFound => Ok(NodeKind::Missing),
            Err(err) => Err(SftpError::Io(err)),
            Ok(meta) => {
                if meta.file_type().is_symlink() {
                    let link = std::fs::read_link(path)?;
                    Ok(NodeKind::Symlink(link.to_string_lossy().into_owned()))
                } else if meta.is_dir() {
                    Ok(NodeKind::Directory)
                } else if meta.is_file() {
                    #[cfg(unix)]
                    let mode = {
                        use std::os::unix::fs::PermissionsExt;
                        Some(meta.permissions().mode() & 0o777)
                    };
                    #[cfg(not(unix))]
                    let mode = None;
                    Ok(NodeKind::File { mode })
                } else {
                    Ok(NodeKind::Other)
                }
            }
        }
    }

    #[test]
    fn existing_overwrite_keeps_the_old_file_when_posix_rename_cannot_replace_it() {
        assert_eq!(staged_commit(true, PosixAttempt::Done), StagedCommit::Done);
        assert_eq!(staged_commit(true, PosixAttempt::Unsupported), StagedCommit::KeepOriginal);
        assert_eq!(staged_commit(true, PosixAttempt::Failed), StagedCommit::KeepOriginal);
        assert_eq!(staged_commit(false, PosixAttempt::Done), StagedCommit::Done);
        assert_eq!(staged_commit(false, PosixAttempt::Unsupported), StagedCommit::PlainCreate);
        assert_eq!(staged_commit(false, PosixAttempt::Failed), StagedCommit::KeepOriginal);
    }

    #[cfg(unix)]
    #[test]
    #[ignore = "仅供隔离 Linux CI，测试会创建临时 sshd 和系统用户"]
    fn openssh_plain_rename_leaves_an_existing_file_and_posix_rename_replaces_it() {
        if !std::path::Path::new("/usr/sbin/sshd").is_file() {
            return;
        }
        if !std::process::Command::new("sudo").args(["-n", "true"]).status().map(|status| status.success()).unwrap_or(false) {
            return;
        }
        if !std::path::Path::new("/usr/bin/ssh-keygen").is_file() {
            return;
        }
        let _server = match LocalSshd::start() {
            Ok(server) => server,
            Err(err) => panic!("{err}"),
        };
        let sess = connect_sftp(_server.port, &_server.key).unwrap_or_else(|err| panic!("{err}"));
        let dir = _server.work.clone();
        let keep = format!("{dir}/keep.txt");
        write_bytes(&sess, &keep, b"original-secret", |_, _| true).unwrap();
        chmod(&sess, &keep, 0o600).unwrap();
        assert_eq!(sftp_bytes(&sess, &keep).unwrap(), b"original-secret");
        assert_eq!(sftp_mode(&sess, &keep).unwrap() & 0o777, 0o600);

        let incoming = format!("{dir}/incoming.txt");
        write_bytes(&sess, &incoming, b"plain-rename-source", |_, _| true).unwrap();
        let plain = sess.sftp().unwrap().rename(Path::new(&incoming), Path::new(&keep), None).unwrap_err();
        assert!(plain.to_string().contains("SFTP(4)"), "{plain}");
        assert_eq!(sftp_bytes(&sess, &keep).unwrap(), b"original-secret");
        assert_eq!(sftp_mode(&sess, &keep).unwrap() & 0o777, 0o600);
        assert_eq!(sftp_bytes(&sess, &incoming).unwrap(), b"plain-rename-source");
        sess.sftp().unwrap().unlink(Path::new(&incoming)).unwrap();

        // 读取预览限制不能将局部补丁的 512 KiB 上限减半。
        let patch_file = format!("{dir}/patch.txt");
        let large = vec![b'x'; MAX_PATCH_BYTES - 1];
        write_bytes(&sess, &patch_file, &large, |_, _| true).unwrap();
        patch_text(&sess, &patch_file, "xxx", "yyy", true, None).unwrap();
        assert!(sftp_bytes(&sess, &patch_file).unwrap().starts_with(b"yyy"));
        let key_path = format!("{dir}/blocked-key");
        let mut key_data = b"-----BEGIN OPENSSH PRIVATE KEY-----\n".to_vec();
        key_data.resize(9000, b'A');
        write_bytes(&sess, &key_path, &key_data, |_, _| true).unwrap();
        assert!(read_text_range(&sess, &key_path, None, true, 1024).is_err());
        assert!(read_text_range(&sess, &key_path, Some(4096), false, 1024).is_err());
        let mut replacement = vec![0x5a; 262_144];
        replacement[..4].copy_from_slice(b"NEW!");
        let mut saw_private_temp = false;
        write_bytes(&sess, &keep, &replacement, |sent, _| {
            if sent >= 32_768 && !saw_private_temp {
                saw_private_temp = true;
                let mode = uploading_mode(&sess, &dir).unwrap();
                assert_eq!(mode & 0o077, 0, "临时文件权限 {mode:o}");
            }
            true
        })
        .unwrap();
        assert!(saw_private_temp);
        assert_eq!(sftp_bytes(&sess, &keep).unwrap(), replacement);
        assert_eq!(sftp_mode(&sess, &keep).unwrap() & 0o777, 0o600);
        assert!(uploading_names(&sess, &dir).unwrap().is_empty());

        std::os::unix::fs::symlink("keep.txt", std::path::Path::new(&dir).join("rel-link")).unwrap();
        let link = format!("{dir}/rel-link");
        write_bytes(&sess, &link, b"through-link", |_, _| true).unwrap();
        assert_eq!(sftp_bytes(&sess, &keep).unwrap(), b"through-link");
        assert_eq!(std::fs::read_link(&link).unwrap(), std::path::Path::new("keep.txt"));
        assert!(std::fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
        assert_eq!(sftp_mode(&sess, &keep).unwrap() & 0o777, 0o600);

        let cancel = format!("{dir}/cancel.txt");
        write_bytes(&sess, &cancel, b"cancel-original", |_, _| true).unwrap();
        chmod(&sess, &cancel, 0o600).unwrap();
        let cancelled = write_bytes(&sess, &cancel, &vec![7u8; 65_536], |sent, _| sent < 32_768).unwrap_err();
        assert!(cancelled.to_string().contains("取消"), "{cancelled}");
        assert_eq!(sftp_bytes(&sess, &cancel).unwrap(), b"cancel-original");
        assert_eq!(sftp_mode(&sess, &cancel).unwrap() & 0o777, 0o600);
        assert!(std::fs::symlink_metadata(&link).unwrap().file_type().is_symlink());
        assert!(uploading_names(&sess, &dir).unwrap().is_empty());

        let sub = format!("{dir}/subdir");
        sess.sftp().unwrap().mkdir(Path::new(&sub), 0o755).unwrap();
        let rejected = write_bytes(&sess, &sub, b"nope", |_, _| true).unwrap_err();
        assert!(rejected.to_string().contains("目录"), "{rejected}");
        let pipe = format!("{dir}/pipe");
        assert!(std::process::Command::new("mkfifo").arg(&pipe).status().unwrap().success());
        let rejected = write_bytes(&sess, &pipe, b"nope", |_, _| true).unwrap_err();
        assert!(rejected.to_string().contains("不是普通文件"), "{rejected}");
        assert!(std::path::Path::new(&pipe).exists());
        let binary = format!("{dir}/not-utf8.bin");
        let raw = b"PDF\xff\xfebinary-tail";
        write_bytes(&sess, &binary, raw, |_, _| true).unwrap();
        let refused = read_text_limited(&sess, &binary, 4096).unwrap_err();
        assert!(refused.to_string().contains("UTF-8"), "{refused}");
        assert!(!refused.to_string().contains('\u{FFFD}'));
        assert_eq!(sftp_bytes(&sess, &binary).unwrap(), raw);
        let mut late_nul = vec![b'a'; 2048];
        late_nul.extend_from_slice(b"tail");
        late_nul[1500] = 0;
        let nul_path = format!("{dir}/late-nul.txt");
        write_bytes(&sess, &nul_path, &late_nul, |_, _| true).unwrap();
        let refused = read_text_limited(&sess, &nul_path, 4096).unwrap_err();
        assert!(refused.to_string().contains("二进制"), "{refused}");
        assert_eq!(sftp_bytes(&sess, &nul_path).unwrap(), late_nul);
        write_bytes(&sess, &format!("{dir}/after.txt"), b"still-up", |_, _| true).unwrap();
        assert_eq!(sftp_bytes(&sess, &format!("{dir}/after.txt")).unwrap(), b"still-up");
        assert!(uploading_names(&sess, &dir).unwrap().is_empty());
    }

    #[cfg(unix)]
    struct LocalSshd {
        child: std::process::Child,
        pid_file: std::path::PathBuf,
        dir: std::path::PathBuf,
        work: String,
        key: std::path::PathBuf,
        port: u16,
    }

    #[cfg(unix)]
    impl Drop for LocalSshd {
        fn drop(&mut self) {
            let _ = self.child.kill();
            if let Ok(pid) = std::fs::read_to_string(&self.pid_file) {
                let _ = std::process::Command::new("sudo").args(["-n", "kill", pid.trim()]).status();
            }
            let _ = self.child.wait();
            let text = self.dir.to_string_lossy();
            if text.starts_with("/tmp/tianshell-qa/pr23-") {
                let _ = std::process::Command::new("sudo").args(["-n", "rm", "-rf", "--", text.as_ref()]).status();
            }
        }
    }

    #[cfg(unix)]
    impl LocalSshd {
        fn start() -> Result<Self, String> {
            let _ = std::process::Command::new("sudo").args(["-n", "mkdir", "-p", "/run/sshd"]).status();
            let _ = std::process::Command::new("sudo").args(["-n", "chmod", "755", "/run/sshd"]).status();
            let id = std::process::Command::new("id")
                .arg("tianshellsftp")
                .stdout(std::process::Stdio::null())
                .stderr(std::process::Stdio::null())
                .status()
                .map(|status| status.success())
                .unwrap_or(false);
            if !id {
                let created = std::process::Command::new("sudo")
                    .args(["-n", "useradd", "--system", "--create-home", "--home-dir", "/var/lib/tianshell-sftp-test", "--shell", "/usr/sbin/nologin", "tianshellsftp"])
                    .status()
                    .map_err(|err| err.to_string())?;
                if !created.success() {
                    return Err("创建测试用户失败".into());
                }
            }
            let unlocked = std::process::Command::new("sudo")
                .args(["-n", "usermod", "-p", "$6$rounds=1000$tianshell$notapasswordhash000000000000000000000000000000000000", "tianshellsftp"])
                .status()
                .map_err(|err| err.to_string())?;
            if !unlocked.success() {
                return Err("测试用户不能用于公钥登录".into());
            }
            // 两个实时测试会同时启动。目录和端口按进程号会撞在同一把密钥上，ssh-keygen 拒绝覆盖。
            use std::sync::atomic::{AtomicU64, Ordering};
            static NEXT: AtomicU64 = AtomicU64::new(1);
            let n = NEXT.fetch_add(1, Ordering::Relaxed);
            let dir = std::path::PathBuf::from(format!(
                "/tmp/tianshell-qa/pr23-overwrite-{}-{}",
                std::process::id(),
                n
            ));
            std::fs::create_dir_all(&dir).map_err(|err| err.to_string())?;
            let work = dir.join("work");
            std::fs::create_dir_all(&work).map_err(|err| err.to_string())?;
            {
                use std::os::unix::fs::PermissionsExt;
                std::fs::set_permissions(&work, std::fs::Permissions::from_mode(0o777)).map_err(|err| err.to_string())?;
            }
            let host = dir.join("host");
            let client = dir.join("client");
            for path in [&host, &client] {
                let generated = std::process::Command::new("ssh-keygen")
                    .args(["-q", "-t", "ed25519", "-f", path.to_str().unwrap(), "-N", ""])
                    .status()
                    .map_err(|err| err.to_string())?;
                if !generated.success() {
                    return Err("ssh-keygen 失败".into());
                }
            }
            std::fs::copy(client.with_extension("pub"), dir.join("authorized_keys")).map_err(|err| err.to_string())?;
            let port = (20_000
                + ((std::process::id() as u64).wrapping_mul(131) + n.wrapping_mul(997)) % 20_000)
                as u16;
            let pid_file = dir.join("sshd.pid");
            let log_file = dir.join("sshd.log");
            let config = format!(
                "Port {port}\nListenAddress 127.0.0.1\nHostKey {host}\nPidFile {pid}\nAuthorizedKeysFile {keys}\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nChallengeResponseAuthentication no\nUsePAM no\nPubkeyAuthentication yes\nPermitRootLogin no\nStrictModes no\nAllowUsers tianshellsftp\nSubsystem sftp internal-sftp\n",
                host = host.display(),
                pid = pid_file.display(),
                keys = dir.join("authorized_keys").display(),
            );
            let config_path = dir.join("sshd_config");
            std::fs::write(&config_path, config).map_err(|err| err.to_string())?;
            let mut child = std::process::Command::new("sudo")
                .args(["-n", "/usr/sbin/sshd", "-f", config_path.to_str().unwrap(), "-D", "-E", log_file.to_str().unwrap()])
                .spawn()
                .map_err(|err| err.to_string())?;
            let deadline = std::time::Instant::now() + std::time::Duration::from_secs(5);
            loop {
                if std::net::TcpStream::connect(("127.0.0.1", port)).is_ok() && pid_file.exists() {
                    break;
                }
                if let Some(status) = child.try_wait().map_err(|err| err.to_string())? {
                    return Err(format!("sshd 退出 {status}: {}", read_sshd_log(&log_file)));
                }
                if std::time::Instant::now() > deadline {
                    let _ = child.kill();
                    return Err(format!("sshd 没有开始监听: {}", read_sshd_log(&log_file)));
                }
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            Ok(Self {
                child,
                pid_file,
                work: work.to_string_lossy().into_owned(),
                key: client,
                port,
                dir,
            })
        }
    }

    #[cfg(unix)]
    fn tar_members(command: &str) -> String {
        let output = std::process::Command::new("sh")
            .arg("-c")
            .arg(format!("{command} | tar -tzvf -"))
            .output()
            .expect("tar");
        assert!(output.status.success(), "{}{}", String::from_utf8_lossy(&output.stderr), String::from_utf8_lossy(&output.stdout));
        String::from_utf8_lossy(&output.stdout).into_owned()
    }

    #[cfg(unix)]
    fn read_sshd_log(path: &std::path::Path) -> String {
        let output = std::process::Command::new("sudo").args(["-n", "cat", "--", path.to_str().unwrap_or("")]).output();
        match output {
            Ok(output) => String::from_utf8_lossy(&output.stdout).into_owned(),
            Err(err) => err.to_string(),
        }
    }

    #[cfg(unix)]
    fn connect_sftp(port: u16, key: &std::path::Path) -> Result<ssh2::Session, String> {
        let tcp = std::net::TcpStream::connect(("127.0.0.1", port)).map_err(|err| err.to_string())?;
        let mut sess = ssh2::Session::new().map_err(|err| err.to_string())?;
        sess.set_tcp_stream(tcp);
        sess.handshake().map_err(|err| err.to_string())?;
        let raw = std::fs::read_to_string(key).map_err(|err| err.to_string())?;
        let prepared = crate::keys::prepare_private_key(&raw, None)?;
        crate::ssh::authenticate_key(&sess, "tianshellsftp", &prepared).map_err(|err| err.to_string())?;
        if !sess.authenticated() {
            return Err("公钥登录没有完成".into());
        }
        sess.set_blocking(true);
        sess.set_timeout(8_000);
        Ok(sess)
    }

    #[cfg(unix)]
    fn sftp_bytes(sess: &ssh2::Session, path: &str) -> Result<Vec<u8>, String> {
        let sftp = sess.sftp().map_err(|err| err.to_string())?;
        let mut file = sftp.open(Path::new(path)).map_err(|err| err.to_string())?;
        let mut buf = Vec::new();
        std::io::Read::read_to_end(&mut file, &mut buf).map_err(|err| err.to_string())?;
        Ok(buf)
    }

    #[cfg(unix)]
    fn sftp_mode(sess: &ssh2::Session, path: &str) -> Result<u32, ssh2::Error> {
        let stat = sess.sftp()?.lstat(Path::new(path))?;
        Ok(stat.perm.unwrap_or(0))
    }

    #[cfg(unix)]
    fn uploading_names(sess: &ssh2::Session, dir: &str) -> Result<Vec<String>, ssh2::Error> {
        let entries = sess.sftp()?.readdir(Path::new(dir))?;
        Ok(entries
            .into_iter()
            .filter_map(|(path, _)| {
                let name = path.file_name()?.to_string_lossy().into_owned();
                name.contains("tianshell-uploading").then_some(name)
            })
            .collect())
    }

    #[cfg(unix)]
    fn uploading_mode(sess: &ssh2::Session, dir: &str) -> Result<u32, String> {
        let entries = sess.sftp().map_err(|err| err.to_string())?.readdir(Path::new(dir)).map_err(|err| err.to_string())?;
        for (path, stat) in entries {
            let name = path.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default();
            if name.contains("tianshell-uploading") {
                return Ok(stat.perm.unwrap_or(0));
            }
        }
        Err("写入过程中没有临时文件".into())
    }

    #[cfg(unix)]
    #[test]
    #[ignore = "仅供隔离 Linux CI，测试会创建临时 sshd 和系统用户"]
    fn symlink_permission_value_is_the_target_mode() {
        if !std::path::Path::new("/usr/sbin/sshd").is_file() {
            return;
        }
        if !std::process::Command::new("sudo").args(["-n", "true"]).status().map(|status| status.success()).unwrap_or(false) {
            return;
        }
        let server = LocalSshd::start().unwrap();
        let sess = connect_sftp(server.port, &server.key).unwrap();
        let dir = server.work.clone();
        let file = format!("{dir}/secret.txt");
        write_bytes(&sess, &file, b"secret", |_, _| true).unwrap();
        chmod(&sess, &file, 0o600).unwrap();
        std::os::unix::fs::symlink("secret.txt", std::path::Path::new(&dir).join("alias")).unwrap();
        let entries = list_dir(&sess, &dir).unwrap();
        let link = entries.iter().find(|entry| entry.name == "alias").unwrap();
        assert_eq!(link.kind, "symlink");
        assert!(link.permissions.starts_with('l'), "{}", link.permissions);
        assert_eq!(link.mode, 0o777, "listed mode {:o}", link.mode);
        // 列表展示链接本身，编辑时与工作台一致，单独读取目标权限。
        let original = stat_target_mode(&sess, &link.path).unwrap();
        assert_eq!(original, 0o600);
        chmod(&sess, &link.path, original).unwrap();
        assert_eq!(sftp_mode(&sess, &file).unwrap() & 0o777, 0o600);
        assert!(std::fs::symlink_metadata(format!("{dir}/alias")).unwrap().file_type().is_symlink());
        chmod(&sess, &format!("{dir}/alias"), 0o640).unwrap();
        assert_eq!(sftp_mode(&sess, &file).unwrap() & 0o777, 0o640);

        let folder = format!("{dir}/private-dir");
        sess.sftp().unwrap().mkdir(Path::new(&folder), 0o755).unwrap();
        chmod(&sess, &folder, 0o700).unwrap();
        std::os::unix::fs::symlink("private-dir", std::path::Path::new(&dir).join("dir-alias")).unwrap();
        let entries = list_dir(&sess, &dir).unwrap();
        let dir_link = entries.iter().find(|entry| entry.name == "dir-alias").unwrap();
        assert_eq!(dir_link.kind, "symlink");
        assert_eq!(dir_link.mode, 0o777, "dir listed mode {:o}", dir_link.mode);
        let original = stat_target_mode(&sess, &dir_link.path).unwrap();
        assert_eq!(original, 0o700);
        chmod(&sess, &dir_link.path, original).unwrap();
        assert_eq!(sftp_mode(&sess, &folder).unwrap() & 0o777, 0o700);

        std::os::unix::fs::symlink("missing-target", std::path::Path::new(&dir).join("dangling")).unwrap();
        let entries = list_dir(&sess, &dir).unwrap();
        let dangling = entries.iter().find(|entry| entry.name == "dangling").unwrap();
        assert_eq!(dangling.kind, "symlink");
        assert!(dangling.permissions.starts_with('l'), "{}", dangling.permissions);
        assert_eq!(dangling.mode, 0o777, "dangling listed mode {:o}", dangling.mode);
        assert!(stat_target_mode(&sess, &dangling.path).is_err());
        assert!(chmod(&sess, &format!("{dir}/dangling"), 0o777).is_err());
        assert!(!std::path::Path::new(&format!("{dir}/missing-target")).exists());
    }

    /// 管道和字符设备不是普通文件。打开后再读会堵住这条 SFTP，设备则没有结束。
    #[cfg(unix)]
    #[test]
    #[ignore = "仅供隔离 Linux CI，测试会创建临时 sshd 和系统用户"]
    fn fifo_and_device_are_refused_before_a_read() {
        if !std::path::Path::new("/usr/sbin/sshd").is_file() {
            return;
        }
        if !std::process::Command::new("sudo").args(["-n", "true"]).status().map(|status| status.success()).unwrap_or(false) {
            return;
        }
        let server = LocalSshd::start().unwrap();
        let sess = connect_sftp(server.port, &server.key).unwrap();
        sess.set_timeout(1_500);
        let dir = server.work.clone();
        let fifo = format!("{dir}/pipe");
        assert!(std::process::Command::new("mkfifo").arg(&fifo).status().unwrap().success());
        std::os::unix::fs::symlink("pipe", std::path::Path::new(&dir).join("pipe-link")).unwrap();
        let entries = list_dir(&sess, &dir).unwrap();
        let listed = entries.iter().find(|entry| entry.name == "pipe").unwrap();
        assert_eq!(listed.kind, "file");
        let started = std::time::Instant::now();
        let refused = read_text_limited(&sess, &fifo, 4096).unwrap_err();
        assert!(started.elapsed() < std::time::Duration::from_millis(800), "读管道花了 {:?}", started.elapsed());
        assert!(refused.to_string().contains("不是普通文件"), "{refused}");
        let link_refused = read_bytes_limited(&sess, &format!("{dir}/pipe-link"), Some(4096)).unwrap_err();
        assert!(link_refused.to_string().contains("不是普通文件"), "{link_refused}");
        let device = read_bytes_limited(&sess, "/dev/zero", Some(4096)).unwrap_err();
        assert!(device.to_string().contains("不是普通文件"), "{device}");
        let file = format!("{dir}/plain.txt");
        write_bytes(&sess, &file, b"plain", |_, _| true).unwrap();
        std::os::unix::fs::symlink("plain.txt", std::path::Path::new(&dir).join("plain-link")).unwrap();
        assert_eq!(read_bytes_limited(&sess, &file, Some(4096)).unwrap().0, b"plain");
        assert_eq!(read_bytes_limited(&sess, &format!("{dir}/plain-link"), Some(4096)).unwrap().0, b"plain");
    }

    /// 路径本身是指向目录的符号链接时，原来的 tar 命令只收链接。跟到目录后，包里才有文件。
    /// 目录内部的符号链接仍然只保存链接。
    #[cfg(unix)]
    #[test]
    #[ignore = "仅供隔离 Linux CI，测试会创建临时 sshd 和系统用户"]
    fn archive_of_a_directory_symlink_contains_the_target_files() {
        if !std::path::Path::new("/usr/sbin/sshd").is_file() || !std::path::Path::new("/usr/bin/tar").is_file() {
            return;
        }
        if !std::process::Command::new("sudo").args(["-n", "true"]).status().map(|status| status.success()).unwrap_or(false) {
            return;
        }
        let server = LocalSshd::start().unwrap();
        let sess = connect_sftp(server.port, &server.key).unwrap();
        let dir = server.work.clone();
        let real = std::path::Path::new(&dir).join("real");
        std::fs::create_dir_all(&real).unwrap();
        std::fs::write(real.join("a.txt"), b"secret-bytes\n").unwrap();
        std::os::unix::fs::symlink("/etc/hostname", real.join("host")).unwrap();
        std::os::unix::fs::symlink("real", std::path::Path::new(&dir).join("link")).unwrap();

        let resolved = archive_tree(&sess, &format!("{dir}/link")).unwrap();
        assert_eq!(resolved, format!("{dir}/real"));
        assert_eq!(archive_tree(&sess, &format!("{dir}/real")).unwrap(), format!("{dir}/real"));

        let fixed = crate::download_grant::archive_request(&resolved).unwrap();
        let listing = tar_members(&fixed.command);
        assert!(listing.contains("a.txt"), "{listing}");
        assert!(listing.contains("host") && listing.contains("->"), "{listing}");

        let old = crate::download_grant::archive_request(&format!("{dir}/link")).unwrap();
        let old_listing = tar_members(&old.command);
        assert!(!old_listing.contains("a.txt"), "{old_listing}");
        assert!(old_listing.contains("link ->"), "{old_listing}");
    }

    #[test]
    fn remote_text_refuses_bytes_that_cannot_be_written_back_unchanged() {
        let text = remote_text_preview("日志：保持原样\n".as_bytes(), 1024).unwrap();
        assert_eq!(text.content, "日志：保持原样\n");
        assert!(!text.truncated);

        let mut late_nul = vec![b'a'; 2048];
        late_nul[1500] = 0;
        late_nul.extend_from_slice(b"tail");
        let err = remote_text_preview(&late_nul, 4096).unwrap_err();
        assert!(err.to_string().contains("二进制"), "{err}");

        let binary = b"PDF\xff\xfebinary";
        let lossy = String::from_utf8_lossy(binary);
        assert!(lossy.contains('\u{FFFD}'));
        assert_ne!(lossy.as_bytes(), binary);
        let err = remote_text_preview(binary, 4096).unwrap_err();
        assert!(err.to_string().contains("UTF-8"), "{err}");
        assert!(!err.to_string().contains('\u{FFFD}'));

        let mut cut = "甲乙丙".as_bytes().to_vec();
        cut.extend_from_slice("丁".as_bytes());
        let limit = "甲乙丙".as_bytes().len() + 1;
        let preview = remote_text_preview(&cut, limit).unwrap();
        assert!(preview.truncated);
        assert_eq!(preview.content, "甲乙丙");
        assert!(std::str::from_utf8(preview.content.as_bytes()).is_ok());

        let key = b"-----BEGIN OPENSSH PRIVATE KEY-----\n";
        let err = remote_text_preview(key, 4096).unwrap_err();
        assert!(err.to_string().contains("私钥"), "{err}");
    }

    #[test]
    fn trim_leading_continuation_bytes_skips_partial_utf8_prefix() {
        let full = "中国智造，天壳终端".as_bytes();
        // '中' 占 3 字节: [0xE4, 0xB8, 0xAD]
        // 落在第 1 个延续字节 [0xB8, 0xAD, '国'...]
        let slice1 = &full[1..];
        let skip1 = trim_leading_continuation_bytes(slice1);
        assert_eq!(skip1, 2);
        assert_eq!(std::str::from_utf8(&slice1[skip1..]).unwrap(), "国智造，天壳终端");

        // 落在第 2 个延续字节 [0xAD, '国'...]
        let slice2 = &full[2..];
        let skip2 = trim_leading_continuation_bytes(slice2);
        assert_eq!(skip2, 1);
        assert_eq!(std::str::from_utf8(&slice2[skip2..]).unwrap(), "国智造，天壳终端");

        // 整字符边界起始，不跳过任何字节
        assert_eq!(trim_leading_continuation_bytes(full), 0);
        assert_eq!(trim_leading_continuation_bytes(&full[3..]), 0);
    }

    #[test]
    fn recursive_download_requires_real_directory() {
        let root = tempfile::tempdir().unwrap();
        let file = root.path().join("file");
        std::fs::write(&file, b"test").unwrap();
        assert!(check_download_directory(root.path()).is_ok());
        assert!(check_download_directory(&file).is_err());
    }

    #[cfg(windows)]
    #[test]
    fn recursive_transfer_rejects_windows_aliases() {
        for name in ["CON.txt", "file:stream", "alias.", "alias "] {
            assert!(!is_safe_entry_name(name), "{name}");
        }
        assert!(is_safe_entry_name("正常.txt"));
    }

    #[test]
    fn private_marker_after_comment_is_rejected() {
        let mut text = vec![b'#'; PRIVATE_KEY_PROBE_BYTES + 1];
        text.extend_from_slice(b"\n-----BEGIN OPENSSH PRIVATE KEY-----\n");
        assert!(remote_text_preview(&text, text.len()).is_err());
    }

    #[test]
    fn certificate_and_public_key_are_allowed_while_private_key_is_blocked() {
        let cert = b"-----BEGIN CERTIFICATE-----\nMIIBIjAN\n-----END CERTIFICATE-----\n";
        let preview = remote_text_preview(cert, 4096).expect("TLS certificate must be readable");
        assert!(preview.content.contains("BEGIN CERTIFICATE"));

        let pubkey = b"-----BEGIN PUBLIC KEY-----\nMFkwEwYH\n-----END PUBLIC KEY-----\n";
        let preview = remote_text_preview(pubkey, 4096).expect("public key must be readable");
        assert!(preview.content.contains("BEGIN PUBLIC KEY"));

        let rsa_key = b"-----BEGIN RSA PRIVATE KEY-----\nMIIEowIB\n-----END RSA PRIVATE KEY-----\n";
        assert!(remote_text_preview(rsa_key, 4096).is_err());
    }

    #[test]
    fn apply_text_patch_enforces_optimistic_lock_and_uniqueness() {
        let original = "DB_PASS=keep_real_secret\nPORT=8080\nMODE=dev\nMODE=dev\n";
        let sha = sha256_hex(original.as_bytes());

        // 乐观锁不匹配必须拒绝
        assert!(apply_text_patch(original, "PORT=8080", "PORT=9090", false, Some("deadbeef")).is_err());
        // 多命中且未开启 replace_all 必须拒绝
        assert!(apply_text_patch(original, "MODE=dev", "MODE=prod", false, Some(&sha)).is_err());
        // 唯一命中成功且保留其它行中的真实密钥
        let (updated, count) = apply_text_patch(original, "PORT=8080", "PORT=9090", false, Some(&sha)).unwrap();
        assert_eq!(count, 1);
        assert!(updated.contains("DB_PASS=keep_real_secret"));
        assert!(updated.contains("PORT=9090"));
        // replace_all 生效
        let (all_updated, all_count) = apply_text_patch(original, "MODE=dev", "MODE=prod", true, None).unwrap();
        assert_eq!(all_count, 2);
        assert!(!all_updated.contains("MODE=dev"));
    }

    #[test]
    fn transfer_path_resolution_and_guards_work_safely() {
        assert!(validate_remote_transfer_path("", false).is_err());
        assert!(validate_remote_transfer_path("/", false).is_err());
        assert!(validate_remote_transfer_path("/tmp/a\0b", false).is_err());
        assert_eq!(validate_remote_transfer_path("/var/www/", false).unwrap(), "/var/www");

        // 上传单文件到目录或以 / 结尾的目标自动拼接源文件名
        let local = std::path::Path::new("dist/app.tar.gz");
        assert_eq!(
            resolve_upload_dest_file(local, "/opt/deploy", true).unwrap(),
            "/opt/deploy/app.tar.gz"
        );
        assert_eq!(
            resolve_upload_dest_file(local, "/opt/deploy/", false).unwrap(),
            "/opt/deploy/app.tar.gz"
        );
        assert_eq!(
            resolve_upload_dest_file(local, "/opt/deploy/custom.tgz", false).unwrap(),
            "/opt/deploy/custom.tgz"
        );

        // 下载单文件到本地目录自动拼接远端文件名，拒绝非法 basename
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(
            resolve_download_dest_file(dir.path(), "/var/log/app.log", true).unwrap(),
            dir.path().join("app.log")
        );
        assert!(resolve_download_dest_file(dir.path(), "/var/log/..", true).is_err());
        assert!(resolve_upload_dest_file(local, "/opt/\0/", true).is_err());
        #[cfg(windows)]
        assert!(resolve_download_dest_file(dir.path(), "/tmp/C:evil", true).is_err());
    }

    #[test]
    fn copy_stream_checked_blocks_private_key_and_enforces_byte_budget() {
        // 跨分片拼接私钥头仍应被拦截
        struct SlowReader<'a> {
            data: &'a [u8],
            pos: usize,
        }
        impl<'a> Read for SlowReader<'a> {
            fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
                if self.pos >= self.data.len() {
                    return Ok(0);
                }
                let n = buf.len().min(7).min(self.data.len() - self.pos);
                buf[..n].copy_from_slice(&self.data[self.pos..self.pos + n]);
                self.pos += n;
                Ok(n)
            }
        }

        let secret = b"-----BEGIN OPENSSH PRIVATE KEY-----\nabcdef\n";
        let mut out = Vec::new();
        let err = copy_stream_checked(&mut SlowReader { data: secret, pos: 0 }, &mut out, Some(1024)).unwrap_err();
        assert!(err.to_string().contains("私钥"), "{err}");

        // 显式指定配额时超限必须拒绝；不传配额 (None) 时不限制大小
        let big = vec![b'x'; 200];
        let mut out2 = Vec::new();
        let err2 = copy_stream_checked(&mut &big[..], &mut out2, Some(100)).unwrap_err();
        assert!(err2.to_string().contains("上限"), "{err2}");

        let mut out_unlimited = Vec::new();
        let unlimited = copy_stream_checked(&mut &big[..], &mut out_unlimited, None).unwrap();
        assert_eq!(unlimited, 200);

        // 普通证书和二进制数据正常流式拷贝
        let cert = b"-----BEGIN CERTIFICATE-----\nMIIBIjAN\n-----END CERTIFICATE-----\n";
        let mut out3 = Vec::new();
        let written = copy_stream_checked(&mut &cert[..], &mut out3, None).unwrap();
        assert_eq!(written as usize, cert.len());
        assert_eq!(out3, cert);
    }

    #[test]
    fn write_local_atomic_respects_overwrite_and_cleans_staging_on_error() {
        let dir = tempfile::tempdir().unwrap();
        let target = dir.path().join("nested").join("artifact.bin");
        let payload = b"hello-stream-payload";
        let written = write_local_atomic(&target, &mut &payload[..], true, None).unwrap();
        assert_eq!(written, Some(payload.len() as u64));
        assert_eq!(std::fs::read(&target).unwrap(), payload);

        // overwrite=false 时跳过并保留原文件
        let newer = b"new-content";
        let skipped = write_local_atomic(&target, &mut &newer[..], false, None).unwrap();
        assert_eq!(skipped, None);
        assert_eq!(std::fs::read(&target).unwrap(), payload);

        // overwrite=true 时替换
        let replaced = write_local_atomic(&target, &mut &newer[..], true, None).unwrap();
        assert_eq!(replaced, Some(newer.len() as u64));
        assert_eq!(std::fs::read(&target).unwrap(), newer);

        // 遇到私钥失败时原文件不受损且无残留临时文件
        let secret = b"-----BEGIN RSA PRIVATE KEY-----\nsecret\n";
        assert!(write_local_atomic(&target, &mut &secret[..], true, None).is_err());
        assert_eq!(std::fs::read(&target).unwrap(), newer);
        let leftovers: Vec<_> = std::fs::read_dir(target.parent().unwrap())
            .unwrap()
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().contains(".tianshell-dl-"))
            .collect();
        assert!(leftovers.is_empty(), "staging files leaked: {leftovers:?}");
    }

    #[test]
    fn slice_text_lines_supports_range_tail_and_line_numbers() {
        let doc = "alpha\nbeta\ngamma\ndelta\nepsilon\n";
        let ranged = slice_text_lines(doc, Some(2), Some(4), None, true, true);
        assert_eq!(ranged.start_line, 2);
        assert_eq!(ranged.end_line, 4);
        assert_eq!(ranged.total_lines, 5);
        assert!(ranged.exact_line_numbers);
        assert_eq!(ranged.content, "     2 | beta\n     3 | gamma\n     4 | delta");

        let tailed = slice_text_lines(doc, None, None, Some(2), false, false);
        assert_eq!(tailed.start_line, 4);
        assert_eq!(tailed.end_line, 5);
        assert!(!tailed.exact_line_numbers);
        assert_eq!(tailed.content, "delta\nepsilon");

        let past_eof = slice_text_lines(doc, Some(99), Some(120), None, false, true);
        assert_eq!(past_eof.content, "");
        assert_eq!(past_eof.start_line, 0);
    }

    #[test]
    fn default_list_page_bounds_large_directories() {
        let entries: Vec<SftpEntry> = (0..MAX_LIST_PAGE_LIMIT + 1).map(|i| SftpEntry {
            name: i.to_string(), kind: "file".into(), path: i.to_string(), size: 1,
            mtime_ms: 0, mode: 0, permissions: String::new(),
        }).collect();
        let page = filter_list_entries("/", &entries, &ListQuery::default());
        assert!(page.has_more);
        assert_eq!(page.entries.len(), MAX_LIST_PAGE_LIMIT);
    }

    #[test]
    fn glob_match_and_filter_list_entries_handle_filtering_sorting_and_pagination() {
        assert!(glob_match("*.log", "app.log"));
        assert!(glob_match("web-?.conf", "web-1.conf"));
        assert!(!glob_match("web-?.conf", "web-12.conf"));
        assert!(glob_match("*err*", "2026-error.txt"));

        let mk = |name: &str, kind: &str, size: u64, mtime_ms: u64| SftpEntry {
            name: name.into(),
            path: format!("/var/log/{name}"),
            kind: kind.into(),
            size,
            mtime_ms,
            mode: 0o644,
            permissions: "-rw-r--r--".into(),
        };
        let rows = vec![
            mk("b.log", "file", 300, 1000),
            mk("a.log", "file", 100, 3000),
            mk("c.log", "file", 200, 2000),
            mk("archive", "dir", 4096, 4000),
            mk("readme.txt", "file", 50, 5000),
        ];
        let page = filter_list_entries(
            "/var/log",
            &rows,
            &ListQuery {
                glob: Some("*.log".into()),
                kind: Some("file".into()),
                sort_by: "size".into(),
                desc: true,
                offset: 1,
                limit: Some(1),
            },
        );
        assert_eq!(page.total, 3);
        assert_eq!(page.returned, 1);
        assert!(page.has_more);
        assert_eq!(page.entries[0].name, "c.log");
    }

    #[test]
    fn page_list_entries_keeps_directories_first_and_paginates() {
        let mk = |name: &str, kind: &str, size: u64| SftpEntry {
            name: name.into(),
            path: format!("/data/{name}"),
            kind: kind.into(),
            size,
            mtime_ms: 0,
            mode: 0o644,
            permissions: String::new(),
        };
        let rows = vec![
            mk(".hidden", "file", 1),
            mk("zeta.txt", "file", 10),
            mk("b-dir", "dir", 0),
            mk("Alpha.txt", "file", 30),
            mk("a-dir", "dir", 0),
        ];
        let first = page_list_entries(
            "/data",
            &rows,
            &WebListQuery { offset: 0, limit: 2, sort_by: "name".into(), desc: false, glob: None, show_hidden: false },
        );
        assert_eq!(first.total, 4);
        assert!(first.has_more);
        assert_eq!(first.entries.iter().map(|e| e.name.as_str()).collect::<Vec<_>>(), vec!["a-dir", "b-dir"]);
        let second = page_list_entries(
            "/data",
            &rows,
            &WebListQuery { offset: 2, limit: 10, sort_by: "size".into(), desc: true, glob: None, show_hidden: false },
        );
        assert_eq!(second.total, 4);
        assert!(!second.has_more);
        assert_eq!(second.entries.iter().map(|e| e.name.as_str()).collect::<Vec<_>>(), vec!["Alpha.txt", "zeta.txt"]);
        let dirs_first = page_list_entries(
            "/data",
            &rows,
            &WebListQuery { offset: 0, limit: 2, sort_by: "size".into(), desc: true, glob: None, show_hidden: false },
        );
        assert!(dirs_first.entries.iter().all(|e| e.kind == "dir"));

        let globbed = page_list_entries(
            "/data",
            &rows,
            &WebListQuery { offset: 0, limit: 10, sort_by: "name".into(), desc: false, glob: Some("*.txt".into()), show_hidden: true },
        );
        assert_eq!(globbed.total, 2);
    }

    #[test]
    fn dir_list_cache_hits_expires_and_invalidates_by_host() {
        let cache = DirListCache::with_ttl(Duration::from_millis(25));
        let mk = |name: &str| SftpEntry {
            name: name.into(), path: format!("/a/{name}"), kind: "file".into(),
            size: 1, mtime_ms: 0, mode: 0o644, permissions: String::new(),
        };
        cache.insert("host-a", "/a", "/a", vec![mk("one"), mk("two")]);
        let hit = cache.get("host-a", "/a").expect("fresh cache hit");
        assert_eq!(hit.resolved, "/a");
        assert_eq!(hit.entries.len(), 2);
        assert!(cache.get("host-b", "/a").is_none());
        cache.insert("host-b", "/a", "/a", vec![mk("other")]);
        cache.invalidate_host("host-a");
        assert!(cache.get("host-a", "/a").is_none());
        assert!(cache.get("host-b", "/a").is_some());
        cache.clear();
        assert!(cache.get("host-b", "/a").is_none());
    }

    #[test]
    fn snapshot_parse_find_printf_and_cached_json_are_consistent() {
        let raw = b"b.log\0f\0200\01700000000.500\0664\0dir\0d\04096\01700000001\0755\0link\0l\05\01700000002\0777\0";
        let entries = parse_find_printf(raw, "/data").expect("find output parses");
        assert_eq!(entries.len(), 3);
        let link = entries.iter().find(|entry| entry.name == "link").unwrap();
        assert_eq!(link.kind, "symlink");
        assert_eq!(link.mode, 0o777);
        assert_eq!(link.mtime_ms, 1_700_000_002_000);
        assert_eq!(link.permissions, "lrwxrwxrwx");
        let dir = entries.iter().find(|entry| entry.name == "dir").unwrap();
        assert_eq!(dir.kind, "dir");
        assert_eq!(dir.permissions, "drwxr-xr-x");
        assert!(parse_find_printf(b"partial\0f\0", "/data").is_none());

        let snapshot = DirSnapshot::new("/data".into(), entries);
        let page = snapshot.page(&WebListQuery { offset: 0, limit: 2, sort_by: "name".into(), desc: false, glob: None, show_hidden: true });
        assert_eq!(page.total, 3);
        assert_eq!(page.entries[0].name, "dir", "directories stay first");
        let filtered = snapshot.filter_page(&ListQuery { kind: Some("symlink".into()), ..ListQuery::default() });
        assert_eq!(filtered.total, 1);
        let body = snapshot.full_api_json();
        let parsed: serde_json::Value = serde_json::from_slice(&body).unwrap();
        assert_eq!(parsed["ok"], true);
        assert_eq!(parsed["data"].as_array().unwrap().len(), 3);
        let with_dir = snapshot.full_with_dir_api_json();
        let parsed: serde_json::Value = serde_json::from_slice(&with_dir).unwrap();
        assert_eq!(parsed["data"]["dir"], "/data");
        assert_eq!(parsed["data"]["entries"].as_array().unwrap().len(), 3);
    }

    #[test]
    fn copy_stream_with_progress_handles_empty_streaming_and_cancellation() {
        // 空文件应成功返回 0 字节且不报错
        let mut empty_out = Vec::new();
        let empty_written = copy_stream_with_progress(&mut &[][..], &mut empty_out, 0, &mut |_, _| true).unwrap();
        assert_eq!(empty_written, 0);
        assert!(empty_out.is_empty());

        // 模拟 libssh2 每次仅 ACK 30KB 的滑动窗口补水写，验证 700KB 多块流式写入字节完全一致且无重复/遗漏
        struct PartialAckWriter {
            out: Vec<u8>,
            max_per_write: usize,
        }
        impl Write for PartialAckWriter {
            fn write(&mut self, buf: &[u8]) -> std::io::Result<usize> {
                let take = buf.len().min(self.max_per_write);
                self.out.extend_from_slice(&buf[..take]);
                Ok(take)
            }
            fn flush(&mut self) -> std::io::Result<()> {
                Ok(())
            }
        }

        let big: Vec<u8> = (0..700_000usize).map(|i| (i % 251) as u8).collect();
        let mut ack_writer = PartialAckWriter {
            out: Vec::new(),
            max_per_write: 30_000,
        };
        let mut ticks = 0usize;
        let written = copy_stream_with_progress(&mut &big[..], &mut ack_writer, big.len() as u64, &mut |_, _| {
            ticks += 1;
            true
        })
        .unwrap();
        assert_eq!(written as usize, big.len());
        assert_eq!(ack_writer.out, big);
        assert!(ticks >= 20);

        // 取消回调返回 false 时必须中止并返回取消错误
        let mut cancelled_out = Vec::new();
        let err = copy_stream_with_progress(&mut &big[..], &mut cancelled_out, big.len() as u64, &mut |_, _| false).unwrap_err();
        assert!(err.to_string().contains("取消"), "{err}");

        // 即使 EOF 与取消竞态（数据块均成功，但提交前最终检查返回 false），也绝不能视为成功
        let small = b"edge-race";
        let mut race_out = Vec::new();
        let mut call_idx = 0usize;
        let race_err = copy_stream_with_progress(&mut &small[..], &mut race_out, small.len() as u64, &mut |_, _| {
            call_idx += 1;
            call_idx == 1
        })
        .unwrap_err();
        assert!(race_err.to_string().contains("取消"), "{race_err}");
    }

    #[test]
    fn parse_octal_mode_validates_bounds() {
        assert_eq!(parse_octal_mode("755").unwrap(), 0o755);
        assert_eq!(parse_octal_mode("0644").unwrap(), 0o644);
        assert_eq!(parse_octal_mode("0o1777").unwrap(), 0o1777);
        assert!(parse_octal_mode("888").is_err());
        assert!(parse_octal_mode("77777").is_err());
        assert!(parse_octal_mode("").is_err());
    }

    #[test]
    fn expand_tilde_dir_and_permission_error_format_clearly() {
        assert_eq!(expand_tilde_dir("~", Some("/home/deploy")), "/home/deploy");
        assert_eq!(expand_tilde_dir("", Some("/home/deploy/")), "/home/deploy");
        assert_eq!(expand_tilde_dir("~/app/logs", Some("/home/deploy")), "/home/deploy/app/logs");
        assert_eq!(expand_tilde_dir("~", None), "/");
        assert_eq!(expand_tilde_dir("/var/log", Some("/home/deploy")), "/var/log");

        let perm = format_sftp_write_error(
            ssh2::Error::new(ssh2::ErrorCode::SFTP(3), "permission denied"),
            "/home/test.tar",
        );
        let msg = perm.to_string();
        assert!(msg.contains("权限不足"));
        assert!(msg.contains("/home"));
        assert!(msg.contains("SFTP(3)"));

        let missing = format_sftp_write_error(
            ssh2::Error::new(ssh2::ErrorCode::SFTP(2), "no such file"),
            "/no/such/dir/a.txt",
        );
        assert!(missing.to_string().contains("/no/such/dir/a.txt"));
    }
}

#[test]
fn no_replace_commit_preserves_conflicting_file() {
    let dir = tempfile::tempdir().unwrap();
    let staged = dir.path().join("staged");
    let existing = dir.path().join("existing");
    std::fs::write(&staged, "new").unwrap();
    std::fs::write(&existing, "old").unwrap();
    assert!(commit_local_file(&staged, &existing, false).is_err());
    assert_eq!(std::fs::read(&existing).unwrap(), b"old");
}

#[test]
fn directory_anchors_are_rejected_before_connecting() {
    let session = Session::new().unwrap();
    for path in ["//", ".", "/..", "sub/..", "./"] {
        assert!(matches!(remove_path(&session, path), Err(SftpError::Rejected(_))));
    }
}
