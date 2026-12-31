use std::collections::HashMap;
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;
use axum::body::Body;
use axum::extract::{DefaultBodyLimit, FromRequestParts, Path as IdPath, Query, RawQuery, State};
use axum::http::request::Parts;
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post, put};
use axum::{Json, Router};
use bytes::Bytes;
use futures_util::{SinkExt, StreamExt};
use rand::RngCore;
use serde::Deserialize;
use serde_json::{json, Value};
use tokio_stream::wrappers::ReceiverStream;
use uuid::Uuid;
use crate::auth::{authorize, host_is_local, origin_ok, token_matches};
use crate::bindings::BindingStore;
use crate::download_grant::{
    archive_batch_request, archive_failure, archive_request_with_format, DownloadGrants,
    DownloadKind,
};
use crate::fonts::list_system_fonts_grouped;
use crate::mcp_config::{cursor_user_mcp_path, sync_detected_mcp_clients, write_cursor_mcp_file};
use crate::history::CommandHistory;
use crate::hub::SessionHub;
use crate::mcp::{tool_names, McpHandler, WorkbenchMcp};
use crate::mcp_http::{self, TokenQuery};
use crate::paths::resolve_data_dir;
use crate::runtime::{self, remove_runtime, write_runtime};
use crate::sftp::{
    self, abort_staged_upload, chmod, finalize_staged_upload, list_dir_resolved, mkdir,
    open_staged_upload, read_text_limited, remove_path, rename,
    write_staged_chunk, write_stream_with_options, WebListQuery,
};
use crate::ssh::resolve_targets;
use crate::state::{lock, AppState, SseHub};
use crate::shared_ssh::HubEvent;
use crate::store::{HostStore, SettingsStore, SnippetStore, TunnelStore};
use crate::transfer::{
    choose_worker_count, download_archive_to_disk, download_sftp_file_to_disk,
    is_allowed_local_open_path, parse_http_range, stream_sftp_download_parallel,
    stream_sftp_download_single, ChunkUploadRegistry, ChunkUploadSession, DiskDownloadResult,
    RangeParse, SpeedMeter, StreamDownloadResult, DEFAULT_PARALLEL_WORKERS,
    PARALLEL_THRESHOLD_BYTES, UPLOAD_CHUNK_BYTES,
};
use crate::types::{effective_download_dir, AppSettings};
use crate::tunnel::TunnelManager;
use crate::updater::{
    default_updates_dir, download_and_verify_installer, launch_detached_silent_installer,
    normalize_version, DownloadErr, UpdateManager,
};
use crate::util::{hex_encode, restrict_user_dir};
use crate::vault::load_or_create_master_key;

const JSON_API_BODY_LIMIT: usize = 16 * 1024 * 1024;
const PROGRESS_EMIT_INTERVAL: Duration = Duration::from_millis(100);
const UPLOAD_STREAM_BUFFER_CHUNKS: usize = 64;
const DOWNLOAD_STREAM_BUFFER_CHUNKS: usize = 32;
const ARCHIVE_READ_BUFFER_BYTES: usize = 256 * 1024;
const UPLOAD_CANCEL_POLL_INTERVAL: Duration = Duration::from_millis(200);

pub struct ServerOptions {
    pub data_dir: Option<PathBuf>,
    pub port: Option<u16>,
    pub open_browser: bool,
}

pub struct RunningServer {
    pub port: u16,
    pub desktop_grant: String,
    pub token: String,
    pub url: String,
    pub mcp_url: String,
    pub sse_url: String,
    pub data_dir: PathBuf,
    shutdown: Option<tokio::sync::oneshot::Sender<()>>,
    thread: Option<JoinHandle<()>>,
}

impl Drop for RunningServer {
    fn drop(&mut self) {
        if let Some(sender) = self.shutdown.take() {
            let _ = sender.send(());
        }
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

pub fn start_workbench(options: ServerOptions) -> Result<RunningServer, String> {
    // 随机端口用于隔离验证，不能将临时令牌同步给用户的 AI 客户端。
    let port_choice = chosen_port(options.port)?;
    let listen_port = port_choice.port;
    let allow_port_fallback = port_choice.allow_fallback;
    let sync_clients = listen_port != 0;
    let data_dir = options.data_dir.unwrap_or_else(resolve_data_dir);
    std::fs::create_dir_all(&data_dir).map_err(|err| err.to_string())?;
    restrict_user_dir(&data_dir);
    let key = load_or_create_master_key(&data_dir.join("vault.key")).map_err(|err| err.to_string())?;
    let hosts = Arc::new(std::sync::Mutex::new(
        HostStore::load(data_dir.join("hosts.json"), key).map_err(|err| err.to_string())?,
    ));
    let snippets_path = data_dir.join("snippets.json");
    let snippets_missing = !snippets_path.exists();
    let mut snippets = SnippetStore::load(&snippets_path).map_err(|err| err.to_string())?;
    if snippets_missing {
        for snippet in default_snippets() {
            snippets.save_draft(&snippet).map_err(|err| err.to_string())?;
        }
    }
    let settings = SettingsStore::load(data_dir.join("settings.json")).map_err(|err| err.to_string())?;
    let interval = settings.get().monitor_interval_ms;
    let token = load_token(&data_dir).map_err(|e| format!("无法读取工作台令牌，请检查数据目录权限。{e}"))?;
    let history = Arc::new(CommandHistory::open(data_dir.join("command-history.json")).map_err(|err| err.to_string())?);
    history.set_token(&token);
    let hub = SessionHub::new(interval);
    hub.set_history(history.clone());
    let snippets = Arc::new(std::sync::Mutex::new(snippets));
    let tunnel_rules = Arc::new(std::sync::Mutex::new(
        TunnelStore::load(data_dir.join("tunnels.json")).map_err(|err| err.to_string())?,
    ));
    let settings = Arc::new(std::sync::Mutex::new(settings));
    let tunnels = Arc::new(TunnelManager::new());
    let bindings = Arc::new(BindingStore::open(data_dir.join("bindings.json")).map_err(|err| err.to_string())?);
    let desktop_grant = uuid::Uuid::new_v4().to_string();
    let transfer_pool = hub.transfer_pool();
    let state = AppState {
        instance_id: uuid::Uuid::new_v4(),
        desktop_grant: desktop_grant.clone(),
        token: token.clone(),
        data_dir: data_dir.clone(),
        port: Arc::new(std::sync::atomic::AtomicU16::new(0)),
        hosts: hosts.clone(),
        snippets: snippets.clone(),
        tunnel_rules: tunnel_rules.clone(),
        settings: settings.clone(),
        hub: hub.clone(),
        history: history.clone(),
        tunnels: tunnels.clone(),
        mcp: Arc::new(McpHandler::for_workbench(WorkbenchMcp {
            hosts,
            snippets,
            tunnel_rules,
            tunnels,
            settings,
            bindings,
            hub,
            history: history.clone(),
            token: token.clone(),
        })),
        transfers: Arc::new(std::sync::Mutex::new(std::collections::HashMap::new())),
        transfer_pool,
        chunk_uploads: Arc::new(ChunkUploadRegistry::new()),
        downloaded_files: Arc::new(std::sync::Mutex::new(std::collections::HashSet::new())),
        download_grants: Arc::new(std::sync::Mutex::new(DownloadGrants::new())),
        sse: Arc::new(SseHub::default()),
        mcp_sessions: Arc::new(std::sync::Mutex::new(std::collections::VecDeque::new())),
        updater: Arc::new(UpdateManager::new(default_updates_dir())),
        stopping: Arc::new(std::sync::atomic::AtomicBool::new(false)),
    };
    spawn_catalog_watch(state.data_dir.clone(), state.hub.clone(), state.stopping.clone(), history.clone());
    let (ready_tx, ready_rx) = std::sync::mpsc::channel();
    let (shutdown_tx, shutdown_rx) = tokio::sync::oneshot::channel();
    let thread_state = state.clone();
    let thread = std::thread::Builder::new()
        .name("tianshell-http".into())
        .spawn(move || {
            let runtime = match tokio::runtime::Builder::new_multi_thread().enable_all().build() {
                Ok(runtime) => runtime,
                Err(err) => {
                    let _ = ready_tx.send(Err(err.to_string()));
                    return;
                }
            };
            runtime.block_on(async move {
                let listener = match bind_workbench_listener(listen_port, allow_port_fallback).await {
                    Ok(listener) => listener,
                    Err(err) => {
                        let _ = ready_tx.send(Err(err));
                        return;
                    }
                };
                let actual = match listener.local_addr() {
                    Ok(addr) => addr.port(),
                    Err(err) => {
                        let _ = ready_tx.send(Err(err.to_string()));
                        return;
                    }
                };
                thread_state.port.store(actual, Ordering::Relaxed);
                let mut info = runtime::describe(actual, &thread_state.token);
                info.instance_id = thread_state.instance_id;
                if let Err(err) = write_runtime(&thread_state.data_dir, &info) {
                    let _ = ready_tx.send(Err(format!("无法写入 runtime.json: {err}")));
                    return;
                }
                let app = router(thread_state.clone());
                let _ = ready_tx.send(Ok(actual));
                // 启动时在后台静默同步已检测到的 AI 客户端 (TianCode, Cursor)
                let sync_url = format!("http://127.0.0.1:{actual}/mcp");
                let sync_token = thread_state.token.clone();
                std::thread::Builder::new()
                    .name("mcp-client-sync".into())
                    .spawn(move || {
                        if sync_clients {
                            let _ = sync_detected_mcp_clients(&sync_url, &sync_token);
                        }
                    })
                    .ok();
                let data_dir = thread_state.data_dir.clone();
                let hub = thread_state.hub.clone();
                let tunnels = thread_state.tunnels.clone();
                let stopping = thread_state.stopping.clone();
                let history = thread_state.history.clone();
                let _ = axum::serve(listener, app)
                    .with_graceful_shutdown(async move {
                        let _ = shutdown_rx.await;
                    })
                    .await;
                stopping.store(true, Ordering::Relaxed);
                hub.close_all();
                tunnels.stop_all();
                if let Err(err) = history.flush() {
                    eprintln!("命令历史在退出前保存失败：{err}");
                }
                if let Err(err) = remove_runtime(&data_dir, info.instance_id) {
                    eprintln!("未能清理工作台运行记录，请检查数据目录权限。{err}");
                }
            });
        })
        .map_err(|err| err.to_string())?;
    let actual = match ready_rx.recv() {
        Ok(Ok(port)) => port,
        Ok(Err(err)) => {
            let _ = thread.join();
            return Err(err);
        }
        Err(_) => {
            let _ = thread.join();
            return Err("工作台线程已退出".into());
        }
    };
    let url = format!("http://127.0.0.1:{actual}/?token={token}");
    if options.open_browser {
        launch_browser(&url);
    }
    Ok(RunningServer {
        desktop_grant,
        port: actual,
        token,
        url,
        mcp_url: format!("http://127.0.0.1:{actual}/mcp"),
        sse_url: format!("http://127.0.0.1:{actual}/sse"),
        data_dir,
        shutdown: Some(shutdown_tx),
        thread: Some(thread),
    })
}

fn router(state: AppState) -> Router {
    Router::new()
        .route("/health", get(health))
        .route("/", get(index))
        .route("/index.html", get(index))
        .route("/favicon.ico", get(favicon_ico))
        .route("/favicon.svg", get(favicon_svg))
        .route("/renderer.js", get(script))
        .route("/renderer.css", get(style))
        .route("/ws", get(ws_upgrade))
        .route("/mcp", post(mcp_http::post_mcp).get(mcp_http::get_mcp).delete(mcp_http::delete_mcp).options(mcp_http::options_mcp))
        .route("/sse", get(mcp_http::get_sse))
        .route("/message", post(mcp_http::post_message))
        .route("/api/hosts", get(list_hosts).post(save_host))
        .route("/api/hosts/group", put(set_hosts_group))
        .route("/api/hosts/batch-delete", post(batch_delete_hosts))
        .route("/api/hosts/:id", delete(delete_host))
        .route("/api/hosts/:id/group", put(set_host_group))
        .route("/api/groups", post(save_group))
        .route("/api/groups/order", put(reorder_groups))
        .route("/api/groups/:id", delete(delete_group))
        .route("/api/history", get(list_history))
        .route("/api/snippets", get(list_snippets).post(save_snippet))
        .route("/api/snippets/:id", delete(delete_snippet))
        .route("/api/tunnels/start", post(start_tunnel))
        .route("/api/tunnels/stop", post(stop_tunnel))
        .route("/api/tunnels", get(list_tunnels).post(save_tunnel))
        .route("/api/tunnels/:id", delete(delete_tunnel))
        .route("/api/settings", get(get_settings).put(put_settings))
        .route("/api/fonts", get(list_fonts))
        .route("/api/sessions", post(open_session))
        .route("/api/sessions/:id", delete(close_session))
        .route("/api/sessions/:id/metrics", get(session_metrics))
        .route("/api/sessions/:id/sftp/list", get(sftp_list))
        .route("/api/sessions/:id/sftp/stat", get(sftp_stat))
        .route("/api/sessions/:id/sftp/text", get(sftp_read).put(sftp_write))
        .route("/api/sessions/:id/sftp/mkdir", post(sftp_mkdir))
        .route("/api/sessions/:id/sftp/rename", post(sftp_rename))
        .route("/api/sessions/:id/sftp/chmod", post(sftp_chmod))
        .route("/api/sessions/:id/sftp/delete", post(sftp_delete))
        .route("/api/sessions/:id/sftp/download", get(sftp_download))
        .route("/api/sessions/:id/sftp/archive-download", get(sftp_archive_download))
        .route("/api/sessions/:id/sftp/download-grant", post(issue_download_grant))
        .route("/api/sessions/:id/sftp/download-to-disk", post(sftp_download_to_disk))
        .route("/api/downloads/:id", get(redeem_download))
        .route("/api/local/pick-dir", post(pick_local_dir))
        .route("/api/local/open", post(open_local_path))
        .route("/api/local/open-download-dir", post(open_download_dir))
        .route("/api/update/status", get(get_update_status))
        .route("/api/update/check", post(check_update))
        .route("/api/update/ignore", post(ignore_update))
        .route("/api/update/install", post(install_update))
        .route("/api/update/cancel", post(cancel_update))
        .route("/api/mcp/cursor", post(write_cursor_mcp))
        .route("/api/mcp/sync-all", post(sync_all_mcp))
        // SFTP 上传走独立连接池 + O(1) 滑动窗口流式管道，单独禁用请求体体积上限，支持任意大小与并行分片续传。
        .route(
            "/api/sessions/:id/sftp/upload",
            post(sftp_upload).layer(DefaultBodyLimit::disable()),
        )
        .route("/api/sessions/:id/sftp/upload/init", post(sftp_upload_init))
        .route(
            "/api/sessions/:id/sftp/upload/:upload_id/chunk",
            put(sftp_upload_chunk).layer(DefaultBodyLimit::disable()),
        )
        .route("/api/sessions/:id/sftp/upload/:upload_id/complete", post(sftp_upload_complete))
        .route("/api/sessions/:id/sftp/upload/:upload_id", delete(sftp_upload_abort))
        .route("/api/transfers/:id/cancel", post(cancel_transfer))
        .route("/api/mcp", get(mcp_info))
        .fallback(fallback)
        .layer(DefaultBodyLimit::max(JSON_API_BODY_LIMIT))
        .with_state(state)
}

/// 将异步 HTTP 数据流桥接为阻塞 `std::io::Read`：首块阻塞等待，随后非阻塞攒批聚合已到达分片，
/// 高速网络下直接拼出 MB 级批次喂饱 libssh2 流水线，慢速网络下零额外等待。
struct ChannelReader {
    rx: tokio::sync::mpsc::Receiver<Result<Bytes, std::io::Error>>,
    current: Bytes,
    pos: usize,
    pending_err: Option<std::io::Error>,
}

impl ChannelReader {
    fn new(rx: tokio::sync::mpsc::Receiver<Result<Bytes, std::io::Error>>) -> Self {
        Self {
            rx,
            current: Bytes::new(),
            pos: 0,
            pending_err: None,
        }
    }

    fn copy_current_into(&mut self, dst: &mut [u8]) -> usize {
        let avail = &self.current[self.pos..];
        let n = avail.len().min(dst.len());
        dst[..n].copy_from_slice(&avail[..n]);
        self.pos += n;
        n
    }
}

impl Read for ChannelReader {
    fn read(&mut self, buf: &mut [u8]) -> std::io::Result<usize> {
        if let Some(err) = self.pending_err.take() {
            return Err(err);
        }
        if buf.is_empty() {
            return Ok(0);
        }
        while self.pos >= self.current.len() {
            match self.rx.blocking_recv() {
                Some(Ok(chunk)) if chunk.is_empty() => continue,
                Some(Ok(chunk)) => {
                    self.current = chunk;
                    self.pos = 0;
                }
                Some(Err(err)) => return Err(err),
                None => return Ok(0),
            }
        }
        let mut written = self.copy_current_into(buf);
        // 顺手非阻塞聚合通道里已就绪的后续分片，避免 hyper 16KB 小包把 SFTP 写入拆碎。
        while written < buf.len() && self.pos >= self.current.len() {
            match self.rx.try_recv() {
                Ok(Ok(chunk)) if chunk.is_empty() => continue,
                Ok(Ok(chunk)) => {
                    self.current = chunk;
                    self.pos = 0;
                    written += self.copy_current_into(&mut buf[written..]);
                }
                Ok(Err(err)) => {
                    self.pending_err = Some(err);
                    break;
                }
                Err(_) => break,
            }
        }
        Ok(written)
    }
}

struct Authed;

#[axum::async_trait]
impl FromRequestParts<AppState> for Authed {
    type Rejection = Response;
    async fn from_request_parts(parts: &mut Parts, state: &AppState) -> Result<Self, Self::Rejection> {
        authorize(&parts.headers, parts.uri.query(), state.token.as_str()).map(|_| Authed).map_err(|err| {
            json_err(
                StatusCode::from_u16(err.status_code()).unwrap_or(StatusCode::UNAUTHORIZED),
                err.message(),
            )
        })
    }
}

async fn health() -> Response {
    Json(json!({"ok": true, "service": "tianshell", "mcp": true})).into_response()
}

async fn index(State(state): State<AppState>, headers: HeaderMap, RawQuery(query): RawQuery) -> Response {
    if !host_is_local(&headers) {
        return json_err(StatusCode::FORBIDDEN, "仅允许本机访问");
    }
    if !origin_ok(&headers) {
        return json_err(StatusCode::FORBIDDEN, "拒绝跨站来源");
    }
    if !token_matches(&headers, query.as_deref(), &state.token) {
        return (
            StatusCode::UNAUTHORIZED,
            [
                ("content-type", "text/html; charset=utf-8"),
                ("cache-control", "no-store"),
                ("content-security-policy", "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'"),
            ],
            render_unlock_page(),
        )
            .into_response();
    }
    (
        [("content-type", "text/html; charset=utf-8"), ("cache-control", "no-store")],
        render_index(&state.token),
    )
        .into_response()
}

async fn script(headers: HeaderMap) -> Response {
    ui_asset_response(&headers, "renderer.js", "application/javascript; charset=utf-8")
}

async fn style(headers: HeaderMap) -> Response {
    ui_asset_response(&headers, "renderer.css", "text/css; charset=utf-8")
}

async fn favicon_ico(headers: HeaderMap) -> Response {
    ui_asset_response(&headers, "favicon.ico", "image/x-icon")
}

async fn favicon_svg(headers: HeaderMap) -> Response {
    ui_asset_response(&headers, "favicon.svg", "image/svg+xml")
}

fn ui_etag_matches(headers: &HeaderMap, etag: &str) -> bool {
    headers
        .get(axum::http::header::IF_NONE_MATCH)
        .and_then(|value| value.to_str().ok())
        .is_some_and(|value| {
            value.split(',').any(|item| {
                let item = item.trim();
                item == "*" || item.trim_start_matches("W/") == etag
            })
        })
}

fn ui_not_modified(etag: String, vary: bool, cache_control: &'static str) -> Response {
    let mut builder = Response::builder()
        .status(StatusCode::NOT_MODIFIED)
        .header(axum::http::header::ETAG, etag)
        .header(axum::http::header::CACHE_CONTROL, cache_control);
    if vary {
        builder = builder.header(axum::http::header::VARY, "Accept-Encoding");
    }
    builder.body(Body::empty()).unwrap()
}

/// 解析 Accept-Encoding，支持 q 权重与 `*` 通配；q=0 视为拒绝。
fn accepts_encoding(headers: &HeaderMap, wanted: &str) -> bool {
    let Some(value) = headers
        .get(axum::http::header::ACCEPT_ENCODING)
        .and_then(|v| v.to_str().ok())
    else {
        return false;
    };
    let mut wildcard: Option<bool> = None;
    for part in value.split(',') {
        let mut segments = part.split(';');
        let name = segments.next().unwrap_or("").trim().to_ascii_lowercase();
        let mut quality = 1.0f32;
        for param in segments {
            let param = param.trim();
            if let Some(raw) = param.strip_prefix("q=").or_else(|| param.strip_prefix("Q=")) {
                quality = raw.trim().parse::<f32>().unwrap_or(0.0);
            }
        }
        if name == wanted {
            return quality > 0.0;
        }
        if name == "*" {
            wildcard = Some(quality > 0.0);
        }
    }
    wildcard.unwrap_or(false)
}

/// 构建期由 build.rs 预压缩好的静态资源（开发覆盖目录模式下不启用，便于即时调试）。
fn ui_compressed(name: &str, encoding: &str) -> Option<&'static [u8]> {
    if ui_override().is_some() {
        return None;
    }
    match (name, encoding) {
        ("renderer.js", "br") => Some(include_bytes!(concat!(env!("OUT_DIR"), "/renderer.js.br"))),
        ("renderer.js", "gzip") => Some(include_bytes!(concat!(env!("OUT_DIR"), "/renderer.js.gz"))),
        ("renderer.css", "br") => Some(include_bytes!(concat!(env!("OUT_DIR"), "/renderer.css.br"))),
        ("renderer.css", "gzip") => Some(include_bytes!(concat!(env!("OUT_DIR"), "/renderer.css.gz"))),
        ("favicon.svg", "br") => Some(include_bytes!(concat!(env!("OUT_DIR"), "/favicon.svg.br"))),
        ("favicon.svg", "gzip") => Some(include_bytes!(concat!(env!("OUT_DIR"), "/favicon.svg.gz"))),
        _ => None,
    }
}

/// 静态资源支持 brotli/gzip 预压缩、按编码区分 ETag、ETag 304，以及带内容哈希版本号的长期缓存。
fn ui_asset_response(headers: &HeaderMap, name: &str, content_type: &'static str) -> Response {
    let compressible = matches!(name, "renderer.js" | "renderer.css" | "favicon.svg");
    let immutable = matches!(name, "renderer.js" | "renderer.css");
    let cache_control = if immutable {
        "public, max-age=31536000, immutable"
    } else {
        "no-cache"
    };
    if name.ends_with(".ico") {
        let body = read_ui_bytes(name);
        let etag = ui_etag(name, &body);
        if ui_etag_matches(headers, &etag) {
            return ui_not_modified(etag, false, cache_control);
        }
        return (
            [
                (axum::http::header::CONTENT_TYPE, content_type.to_string()),
                (axum::http::header::CACHE_CONTROL, cache_control.to_string()),
                (axum::http::header::ETAG, etag),
            ],
            body,
        )
            .into_response();
    }

    let text = read_ui(name);
    let base_etag = ui_etag(name, text.as_bytes());
    let encoding = if compressible && ui_override().is_none() {
        if accepts_encoding(headers, "br") {
            Some("br")
        } else if accepts_encoding(headers, "gzip") {
            Some("gzip")
        } else {
            None
        }
    } else {
        None
    };
    let etag = match encoding {
        Some(enc) if ui_compressed(name, enc).is_some() => {
            format!("{}-{enc}\"", base_etag.trim_end_matches('"'))
        }
        _ => base_etag,
    };
    if ui_etag_matches(headers, &etag) {
        return ui_not_modified(etag, compressible, cache_control);
    }
    let mut builder = Response::builder()
        .status(StatusCode::OK)
        .header(axum::http::header::CONTENT_TYPE, content_type)
        .header(axum::http::header::CACHE_CONTROL, cache_control)
        .header(axum::http::header::ETAG, etag);
    if compressible {
        builder = builder.header(axum::http::header::VARY, "Accept-Encoding");
    }
    if let Some(enc) = encoding {
        if let Some(bytes) = ui_compressed(name, enc) {
            builder = builder.header(axum::http::header::CONTENT_ENCODING, enc);
            return builder
                .body(Body::from(Bytes::from_static(bytes)))
                .expect("static asset response");
        }
    }
    let body = match name {
        "favicon.ico" => Bytes::new(),
        _ => Bytes::from(text.into_owned()),
    };
    builder.body(Body::from(body)).expect("static asset response")
}

async fn fallback(State(state): State<AppState>, request: axum::extract::Request) -> Response {
    if request.uri().path().starts_with("/api/") {
        if authorize(request.headers(), request.uri().query(), &state.token).is_err() {
            return json_err(StatusCode::UNAUTHORIZED, "未授权的本地访问令牌");
        }
        return json_err(StatusCode::NOT_FOUND, "未知接口路径");
    }
    json_err(StatusCode::NOT_FOUND, "Not found")
}

async fn ws_upgrade(State(state): State<AppState>, headers: HeaderMap, Query(query): Query<TokenQuery>, ws: axum::extract::ws::WebSocketUpgrade) -> Response {
    let synthetic = query.token.as_ref().map(|token| format!("token={token}"));
    if authorize(&headers, synthetic.as_deref(), &state.token).is_err() {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    ws.on_upgrade(move |socket| async move { ws_loop(socket, state).await })
}

/// 单个终端二进制帧：`[1][idLen u8][sessionId][payloadLen u32be][payload]`。
fn append_term_frame(buf: &mut Vec<u8>, session_id: &str, data: &[u8]) {
    let id = session_id.as_bytes();
    let id_len = id.len().min(255);
    let data_len = data.len().min(u32::MAX as usize);
    buf.push(1);
    buf.push(id_len as u8);
    buf.extend_from_slice(&id[..id_len]);
    buf.extend_from_slice(&(data_len as u32).to_be_bytes());
    buf.extend_from_slice(&data[..data_len]);
}

/// 给一个连接发送完整的会话状态：声明活跃会话、终止旧画面并按会话重放有界原始输出。
async fn send_replay_bundle<S>(
    writer: &mut S,
    hub: &SessionHub,
    floor: &mut HashMap<String, u64>,
) -> bool
where
    S: futures_util::Sink<axum::extract::ws::Message> + Unpin,
{
    use axum::extract::ws::Message;
    let sessions = hub.list_sessions();
    for info in &sessions {
        let text = json!({"type": "session:opened", "session": info}).to_string();
        if writer.send(Message::Text(text)).await.is_err() {
            return false;
        }
    }
    let session_ids: Vec<String> = sessions.iter().map(|item| item.session_id.clone()).collect();
    floor.retain(|id, _| session_ids.contains(id));
    let mut replays = Vec::new();
    for id in &session_ids {
        if let Some(snapshot) = hub.replay_session(id) {
            floor.insert(id.clone(), snapshot.last_seq);
            replays.push((id.clone(), snapshot));
        } else {
            floor.remove(id);
        }
    }
    let sync = json!({"type": "term:sync", "activeSessionIds": session_ids}).to_string();
    if writer.send(Message::Text(sync)).await.is_err() {
        return false;
    }
    for (id, snapshot) in replays {
        let reset = json!({"type": "term:reset", "sessionId": id, "truncated": snapshot.truncated}).to_string();
        if writer.send(Message::Text(reset)).await.is_err() {
            return false;
        }
        for chunk in snapshot.bytes.chunks(64 * 1024) {
            let mut buf = Vec::with_capacity(2 + id.len() + 4 + chunk.len());
            append_term_frame(&mut buf, &id, chunk);
            if writer.send(Message::Binary(buf)).await.is_err() {
                return false;
            }
        }
    }
    true
}

async fn ws_loop(socket: axum::extract::ws::WebSocket, state: AppState) {
    use axum::extract::ws::Message;
    use tokio::sync::broadcast::error::RecvError;
    const FLUSH_INTERVAL: Duration = Duration::from_millis(8);
    const MAX_BATCH_BYTES: usize = 256 * 1024;

    async fn flush_pending<S>(writer: &mut S, pending: &mut Vec<u8>) -> bool
    where
        S: futures_util::Sink<Message> + Unpin,
    {
        if pending.is_empty() {
            return true;
        }
        let frame = std::mem::take(pending);
        writer.send(Message::Binary(frame)).await.is_ok()
    }

    let connection_id = Uuid::new_v4().to_string();
    let mut events = state.hub.subscribe();
    let (mut writer, mut reader) = socket.split();
    let mut replay_floor: HashMap<String, u64> = HashMap::new();
    if !send_replay_bundle(&mut writer, &state.hub, &mut replay_floor).await {
        return;
    }
    let outbound_hub = state.hub.clone();
    let outbound = tokio::spawn(async move {
        // 同一连接内把终端块合并为二进制帧；deadline 从首块开始计时，持续输出时也不会无限延后发送。
        let mut pending: Vec<u8> = Vec::with_capacity(16 * 1024);
        let mut deadline: Option<tokio::time::Instant> = None;
        loop {
            let next = if pending.is_empty() {
                deadline = None;
                events.recv().await
            } else {
                let at = deadline.unwrap_or_else(|| tokio::time::Instant::now() + FLUSH_INTERVAL);
                deadline = Some(at);
                match tokio::time::timeout_at(at, events.recv()).await {
                    Ok(event) => event,
                    Err(_) => {
                        if !flush_pending(&mut writer, &mut pending).await {
                            break;
                        }
                        deadline = None;
                        continue;
                    }
                }
            };
            match next {
                Ok(HubEvent::Text(text)) => {
                    if !flush_pending(&mut writer, &mut pending).await {
                        break;
                    }
                    deadline = None;
                    if writer.send(Message::Text(text)).await.is_err() {
                        break;
                    }
                }
                Ok(HubEvent::Term { seq, session_id, data }) => {
                    if replay_floor.get(session_id.as_ref()).is_some_and(|&floor| seq <= floor) {
                        continue;
                    }
                    if pending.is_empty() {
                        deadline = Some(tokio::time::Instant::now() + FLUSH_INTERVAL);
                    }
                    append_term_frame(&mut pending, &session_id, &data);
                    if pending.len() >= MAX_BATCH_BYTES && !flush_pending(&mut writer, &mut pending).await {
                        break;
                    }
                }
                Err(RecvError::Lagged(skipped)) => {
                    // 积压后不丢状态：发送重置事件 + 有界原始输出回放，再把回放水位写入 floor 去重。
                    if !flush_pending(&mut writer, &mut pending).await {
                        break;
                    }
                    deadline = None;
                    let notice = json!({"type": "term:lagged", "dropped": skipped, "resynced": true}).to_string();
                    if writer.send(Message::Text(notice)).await.is_err() {
                        break;
                    }
                    if !send_replay_bundle(&mut writer, &outbound_hub, &mut replay_floor).await {
                        break;
                    }
                }
                Err(RecvError::Closed) => break,
            }
        }
    });
    // 输入按连接顺序交给阻塞线程池处理；断开后由该线程自行清理监控订阅，不阻塞网络任务退出。
    let (input_tx, input_rx) = std::sync::mpsc::sync_channel::<String>(256);
    let input_hub = state.hub.clone();
    let input_connection = connection_id.clone();
    tokio::task::spawn_blocking(move || {
        while let Ok(text) = input_rx.recv() {
            input_hub.dispatch_connection(&input_connection, &text);
        }
        input_hub.clear_metrics_watch(&input_connection);
    });
    while let Some(Ok(message)) = reader.next().await {
        match message {
            Message::Text(text) => {
                if input_tx.send(text.to_string()).is_err() {
                    break;
                }
            }
            Message::Close(_) => break,
            _ => {}
        }
    }
    drop(input_tx);
    outbound.abort();
}

async fn list_hosts(_auth: Authed, State(state): State<AppState>) -> Response {
    let hosts = lock(&state.hosts);
    json_ok(json!({
        "hosts": hosts.list_public(),
        "groups": hosts.list_groups_sorted(),
        "dataDir": state.data_dir
    }))
}

/// 已授权主机也禁止通过共享令牌改写，避免替换目标或登录身份。
fn needs_desktop(body: &Value, existing_grant: bool) -> bool {
    existing_grant || body["allowCredentialRead"] == true
}

/// 同一把锁内检查旧记录并保存，避免授权状态在两步之间变化。
async fn save_host(_auth: Authed, State(state): State<AppState>, headers: HeaderMap, Json(body): Json<Value>) -> Response {
    let mut hosts = lock(&state.hosts);
    let id = body["id"].as_str().map(str::trim);
    let granted = hosts.list().iter().any(|h| Some(h.id.as_str()) == id && h.sudo.allow_credential_read);
    if needs_desktop(&body, granted) && !token_matches(&headers, None, &state.desktop_grant) {
        return json_err(StatusCode::FORBIDDEN, "明文授权只能在 TianShell 桌面窗口管理，请在桌面端编辑这台主机。");
    }
    let result = hosts.save_draft(&body);
    drop(hosts);
    match result {
        Ok(host) => {
            notify_catalog(&state, "hosts");
            json_ok(json!(host))
        }
        Err(err) => json_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

async fn delete_host(_auth: Authed, State(state): State<AppState>, IdPath(id): IdPath<String>) -> Response {
    match lock(&state.hosts).delete(&id) {
        Ok(true) => {
            state.hub.dir_cache().invalidate_host(&id);
            notify_catalog(&state, "hosts");
            json_ok(json!(true))
        }
        Ok(false) => json_err(StatusCode::BAD_REQUEST, "找不到这台主机"),
        Err(err) => json_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

fn parse_group_id_field(body: &Value) -> Result<Option<String>, &'static str> {
    match body.get("groupId") {
        Some(Value::Null) => Ok(None),
        Some(Value::String(s)) => {
            let trimmed = s.trim();
            if trimmed.is_empty() { Ok(None) } else { Ok(Some(trimmed.to_string())) }
        }
        _ => Err("请提供有效的 groupId（分组 ID 或 null）"),
    }
}

async fn set_host_group(
    _auth: Authed,
    State(state): State<AppState>,
    IdPath(id): IdPath<String>,
    Json(body): Json<Value>,
) -> Response {
    let group_id = match parse_group_id_field(&body) {
        Ok(v) => v,
        Err(msg) => return json_err(StatusCode::BAD_REQUEST, msg),
    };
    match lock(&state.hosts).set_host_group(&id, group_id.as_deref()) {
        Ok(host) => {
            notify_catalog(&state, "hosts");
            json_ok(json!(host))
        }
        Err(err) => json_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

async fn set_hosts_group(
    _auth: Authed,
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Response {
    let group_id = match parse_group_id_field(&body) {
        Ok(v) => v,
        Err(msg) => return json_err(StatusCode::BAD_REQUEST, msg),
    };
    let ids: Vec<String> = match body.get("ids").and_then(|v| v.as_array()) {
        Some(arr) => {
            let mut parsed = Vec::with_capacity(arr.len());
            for item in arr {
                let Some(id) = item.as_str() else {
                    return json_err(StatusCode::BAD_REQUEST, "ids 必须为字符串数组");
                };
                parsed.push(id.to_string());
            }
            parsed
        }
        None => return json_err(StatusCode::BAD_REQUEST, "请提供有效的 ids 数组"),
    };
    match lock(&state.hosts).set_hosts_group(&ids, group_id.as_deref()) {
        Ok(hosts) => {
            notify_catalog(&state, "hosts");
            json_ok(json!(hosts))
        }
        Err(err) => json_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

async fn batch_delete_hosts(
    _auth: Authed,
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Response {
    let ids: Vec<String> = match body.get("ids").and_then(|v| v.as_array()) {
        Some(arr) => {
            let mut parsed = Vec::with_capacity(arr.len());
            for item in arr {
                let Some(id) = item.as_str() else {
                    return json_err(StatusCode::BAD_REQUEST, "ids 必须为字符串数组");
                };
                parsed.push(id.to_string());
            }
            parsed
        }
        None => return json_err(StatusCode::BAD_REQUEST, "请提供有效的 ids 数组"),
    };
    match lock(&state.hosts).delete_hosts(&ids) {
        Ok(deleted) => {
            let cache = state.hub.dir_cache();
            for id in &ids {
                cache.invalidate_host(id);
            }
            notify_catalog(&state, "hosts");
            json_ok(json!({ "deleted": deleted }))
        }
        Err(err) => json_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

async fn reorder_groups(
    _auth: Authed,
    State(state): State<AppState>,
    Json(body): Json<Value>,
) -> Response {
    let ids: Vec<String> = match body.get("ids").and_then(|v| v.as_array()) {
        Some(arr) => {
            let mut parsed = Vec::with_capacity(arr.len());
            for item in arr {
                let Some(id) = item.as_str() else {
                    return json_err(StatusCode::BAD_REQUEST, "ids 必须为字符串数组");
                };
                parsed.push(id.to_string());
            }
            parsed
        }
        None => return json_err(StatusCode::BAD_REQUEST, "请提供有效的 ids 数组"),
    };
    let moved_id = match body.get("movedId") {
        None => None,
        Some(Value::String(id)) if !id.trim().is_empty() => Some(id.trim()),
        _ => return json_err(StatusCode::BAD_REQUEST, "移动的分组 ID 无效，请刷新列表后重试。"),
    };
    let new_parent = match body.get("parentId") {
        None => None,
        Some(Value::Null) => Some(None),
        Some(Value::String(s)) => {
            let trimmed = s.trim();
            if trimmed.is_empty() { Some(None) } else { Some(Some(trimmed)) }
        }
        Some(_) => return json_err(StatusCode::BAD_REQUEST, "parentId 格式无效"),
    };
    match lock(&state.hosts).reorder_groups(&ids, moved_id, new_parent) {
        Ok(groups) => {
            notify_catalog(&state, "hosts");
            json_ok(json!(groups))
        }
        Err(err) => json_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

async fn save_group(_auth: Authed, State(state): State<AppState>, Json(body): Json<Value>) -> Response {
    match lock(&state.hosts).save_group_draft(&body) {
        Ok(group) => {
            notify_catalog(&state, "hosts");
            json_ok(json!(group))
        }
        Err(err) => json_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

async fn delete_group(_auth: Authed, State(state): State<AppState>, IdPath(id): IdPath<String>) -> Response {
    match lock(&state.hosts).delete_group(&id) {
        Ok(()) => {
            notify_catalog(&state, "hosts");
            json_ok(json!(true))
        }
        Err(err) => json_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

#[derive(Debug, Deserialize, Default)]
struct HistoryQuery {
    q: Option<String>,
    host: Option<String>,
    limit: Option<usize>,
}

async fn list_history(_auth: Authed, State(state): State<AppState>, Query(query): Query<HistoryQuery>) -> Response {
    let rows = state.history.search(query.q.as_deref(), query.host.as_deref(), query.limit.unwrap_or(80));
    json_ok(json!(rows))
}

async fn list_snippets(_auth: Authed, State(state): State<AppState>) -> Response {
    json_ok(json!(lock(&state.snippets).list()))
}

async fn save_snippet(_auth: Authed, State(state): State<AppState>, Json(body): Json<Value>) -> Response {
    match lock(&state.snippets).save_draft(&body) {
        Ok(snippet) => {
            notify_catalog(&state, "snippets");
            json_ok(json!(snippet))
        }
        Err(err) => json_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

async fn delete_snippet(_auth: Authed, State(state): State<AppState>, IdPath(id): IdPath<String>) -> Response {
    match lock(&state.snippets).delete(&id) {
        Ok(()) => {
            notify_catalog(&state, "snippets");
            json_ok(json!(true))
        }
        Err(err) => json_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

fn format_ephemeral_tunnel(eph: &crate::tunnel::EphemeralTunnelInfo) -> Value {
    json!({
        "id": eph.id,
        "name": format!("AI 临时 · {}", eph.alias),
        "hostId": eph.host_id,
        "mode": "local",
        "localHost": eph.local_host,
        "localPort": eph.local_port,
        "remoteHost": eph.remote_host,
        "remotePort": eph.remote_port,
        "active": eph.active,
        "connections": eph.connections,
        "ephemeral": true
    })
}

async fn list_tunnels(_auth: Authed, State(state): State<AppState>) -> Response {
    let rules = lock(&state.tunnel_rules).list().to_vec();
    let mut rows = state.tunnels.runtimes(&rules);
    for eph in state.tunnels.list_ephemeral() {
        rows.push(format_ephemeral_tunnel(&eph));
    }
    json_ok(json!(rows))
}

async fn save_tunnel(_auth: Authed, State(state): State<AppState>, Json(body): Json<Value>) -> Response {
    match lock(&state.tunnel_rules).save_draft(&body) {
        Ok(rule) => {
            notify_catalog(&state, "tunnels");
            json_ok(json!(rule))
        }
        Err(err) => json_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

async fn delete_tunnel(_auth: Authed, State(state): State<AppState>, IdPath(id): IdPath<String>) -> Response {
    state.tunnels.stop(&id);
    match lock(&state.tunnel_rules).delete(&id) {
        Ok(()) => {
            notify_catalog(&state, "tunnels");
            json_ok(json!(true))
        }
        Err(err) => json_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

async fn start_tunnel(_auth: Authed, State(state): State<AppState>, Json(body): Json<Value>) -> Response {
    let Some(id) = body.get("id").and_then(|v| v.as_str()).map(str::to_string) else {
        return json_err(StatusCode::BAD_REQUEST, "找不到隧道规则");
    };
    let rule = {
        let rules = lock(&state.tunnel_rules);
        rules.list().iter().find(|rule| rule.id == id).cloned()
    };
    let Some(rule) = rule else {
        return json_err(StatusCode::BAD_REQUEST, "找不到隧道规则");
    };
    let hosts = state.hosts.clone();
    let tunnels = state.tunnels.clone();
    match block(move || {
        let chain = {
            let guard = lock(&hosts);
            resolve_targets(&guard, &rule.host_id)?
        };
        tunnels.start(&rule, &chain)
    })
    .await
    {
        Ok(port) => {
            notify_catalog(&state, "tunnels");
            json_ok(json!({"port": port}))
        }
        Err(err) => json_err(StatusCode::BAD_REQUEST, err),
    }
}

async fn stop_tunnel(_auth: Authed, State(state): State<AppState>, Json(body): Json<Value>) -> Response {
    let Some(id) = body.get("id").and_then(|v| v.as_str()) else {
        return json_err(StatusCode::BAD_REQUEST, "未指定隧道，请选择要停止的隧道。");
    };
    let stopped = if id.starts_with("eph-") {
        state.tunnels.stop_ephemeral(id).is_ok()
    } else {
        state.tunnels.stop(id)
    };
    if !stopped {
        return json_err(StatusCode::NOT_FOUND, "隧道没有运行，请刷新隧道列表。");
    }
    notify_catalog(&state, "tunnels");
    json_ok(json!(true))
}

fn settings_payload(settings: &AppSettings) -> Value {
    let mut val = serde_json::to_value(settings).unwrap_or_else(|_| json!({}));
    if let Some(obj) = val.as_object_mut() {
        obj.insert(
            "effectiveDownloadDir".into(),
            json!(effective_download_dir(&settings.download_dir).to_string_lossy().to_string()),
        );
    }
    val
}

async fn list_fonts(_auth: Authed) -> Response {
    let (fonts, mono_fonts) = tokio::task::spawn_blocking(list_system_fonts_grouped)
        .await
        .unwrap_or_default();
    json_ok(json!({ "fonts": fonts, "monoFonts": mono_fonts }))
}

async fn get_settings(_auth: Authed, State(state): State<AppState>) -> Response {
    let settings = lock(&state.settings).get().clone();
    json_ok(settings_payload(&settings))
}

async fn put_settings(_auth: Authed, State(state): State<AppState>, Json(body): Json<Value>) -> Response {
    match lock(&state.settings).apply_patch(&body) {
        Ok(settings) => {
            state.hub.set_interval(settings.monitor_interval_ms);
            notify_catalog(&state, "settings");
            json_ok(settings_payload(&settings))
        }
        Err(err) => json_err(StatusCode::BAD_REQUEST, err.to_string()),
    }
}

async fn open_session(_auth: Authed, State(state): State<AppState>, Json(body): Json<Value>) -> Response {
    let kind = body.get("kind").and_then(|v| v.as_str()).unwrap_or("ssh");
    let (cols, rows) = match crate::hub::terminal_size(&body, (80, 24)) {
        Ok(size) => size,
        Err(err) => return json_err(StatusCode::BAD_REQUEST, err),
    };
    if kind == "local" {
        return match state.hub.open_local(cols, rows) {
            Ok(info) => json_ok(json!(info)),
            Err(err) => json_err(StatusCode::BAD_REQUEST, err),
        };
    }
    let host_id = body.get("hostId").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let hub = state.hub.clone();
    let hosts = state.hosts.clone();
    match block(move || hub.open_ssh(&hosts, &host_id, cols, rows)).await {
        Ok(info) => json_ok(json!(info)),
        Err(err) => json_err(StatusCode::BAD_REQUEST, err),
    }
}

async fn close_session(_auth: Authed, State(state): State<AppState>, IdPath(id): IdPath<String>) -> Response {
    if !state.hub.close_session(&id) {
        return json_err(StatusCode::NOT_FOUND, "终端已关闭或不存在，请刷新终端列表。");
    }
    json_ok(json!(true))
}

async fn session_metrics(_auth: Authed, State(state): State<AppState>, IdPath(id): IdPath<String>) -> Response {
    let hub = state.hub.clone();
    match block(move || hub.sample_metrics(&id)).await {
        Ok(metrics) => json_ok(json!(metrics)),
        Err(err) => json_err(StatusCode::BAD_REQUEST, err),
    }
}

async fn sftp_list(_auth: Authed, State(state): State<AppState>, IdPath(id): IdPath<String>, Query(query): Query<PathQuery>) -> Response {
    let path = query.path.clone().unwrap_or_else(|| "/".into());
    let include_dir = query.include_dir.unwrap_or(false);
    let paged = query.paged == Some(true)
        || query.limit.is_some()
        || query.offset.is_some()
        || query.sort.is_some()
        || query.order.is_some()
        || query.glob.is_some()
        || query.show_hidden.is_some();
    let page_query = WebListQuery {
        offset: query.offset.unwrap_or(0),
        limit: query.limit.unwrap_or(200),
        sort_by: query.sort.clone().unwrap_or_else(|| "name".into()),
        desc: query.order.as_deref().is_some_and(|order| order.eq_ignore_ascii_case("desc")),
        glob: query.glob.clone(),
        show_hidden: query.show_hidden.unwrap_or(true),
    };
    let host_id = match resolve_ssh_host_id(&state, &id) {
        Ok(host_id) => host_id,
        Err(err) => return json_err(StatusCode::BAD_REQUEST, err),
    };
    let cache = state.hub.dir_cache();
    let cached = if query.refresh.unwrap_or(false) {
        None
    } else {
        cache.get(&host_id, &path)
    };
    let listed = match cached {
        Some(hit) => Ok(hit),
        None => {
            let state_task = state.clone();
            let id_task = id.clone();
            let path_task = path.clone();
            let host_task = host_id.clone();
            let cache_task = cache.clone();
            block(move || {
                let list_path = path_task.clone();
                let (resolved, entries) = with_ssh(&state_task, &id_task, move |session| {
                    list_dir_resolved(session, &list_path).map_err(|err| err.to_string())
                })?;
                let shared = cache_task.insert(&host_task, &path_task, &resolved, entries);
                Ok(shared)
            })
            .await
        }
    };
    match listed {
        Ok(snapshot) => {
            if paged {
                let page = snapshot.page(&page_query);
                json_ok(json!({
                    "dir": snapshot.resolved.as_str(),
                    "path": page.path,
                    "total": page.total,
                    "returned": page.returned,
                    "offset": page.offset,
                    "hasMore": page.has_more,
                    "entries": page.entries,
                }))
            } else if include_dir {
                json_bytes_ok(snapshot.full_with_dir_api_json())
            } else {
                json_bytes_ok(snapshot.full_api_json())
            }
        }
        Err(err) => json_err(StatusCode::BAD_REQUEST, err),
    }
}

async fn sftp_stat(_auth: Authed, State(state): State<AppState>, IdPath(id): IdPath<String>, Query(query): Query<PathQuery>) -> Response {
    let path = query.path.unwrap_or_default();
    match block(move || with_ssh(&state, &id, move |session| sftp::stat_target_mode(session, &path).map_err(|err| err.to_string()))).await {
        Ok(mode) => json_ok(json!({"mode": mode})),
        Err(err) => json_err(StatusCode::BAD_REQUEST, err),
    }
}

async fn sftp_read(_auth: Authed, State(state): State<AppState>, IdPath(id): IdPath<String>, Query(query): Query<PathQuery>) -> Response {
    let path = query.path.unwrap_or_default();
    match block(move || {
        with_ssh(&state, &id, move |session| {
            let text = read_text_limited(session, &path, 256 * 1024).map_err(|err| err.to_string())?;
            Ok(json!({"content": text.content, "truncated": text.truncated}))
        })
    })
    .await
    {
        Ok(payload) => json_ok(payload),
        Err(err) => json_err(StatusCode::BAD_REQUEST, err),
    }
}

async fn sftp_write(_auth: Authed, State(state): State<AppState>, IdPath(id): IdPath<String>, Json(body): Json<Value>) -> Response {
    let path = body.get("path").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let Some(content) = body.get("content").and_then(Value::as_str).map(str::to_owned) else {
        return json_err(StatusCode::BAD_REQUEST, "请提供文本字段 content，清空文件时请明确传入空字符串。");
    };
    let host_id = resolve_ssh_host_id(&state, &id).ok();
    let cache = state.hub.dir_cache();
    match block(move || {
        with_ssh(&state, &id, move |session| {
            sftp::write_text(session, &path, &content).map_err(|err| err.to_string())
        })
    })
    .await
    {
        Ok(()) => {
            if let Some(host_id) = host_id {
                cache.invalidate_host(&host_id);
            }
            json_ok(json!(true))
        }
        Err(err) => json_err(StatusCode::BAD_REQUEST, err),
    }
}

async fn sftp_mkdir(_auth: Authed, State(state): State<AppState>, IdPath(id): IdPath<String>, Json(body): Json<Value>) -> Response {
    let path = body.get("path").and_then(|v| v.as_str()).unwrap_or("").to_string();
    simple_sftp(state, id, move |session| mkdir(session, &path).map_err(|err| err.to_string())).await
}

async fn sftp_rename(_auth: Authed, State(state): State<AppState>, IdPath(id): IdPath<String>, Json(body): Json<Value>) -> Response {
    let old_path = body.get("oldPath").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let new_path = body.get("newPath").and_then(|v| v.as_str()).unwrap_or("").to_string();
    simple_sftp(state, id, move |session| rename(session, &old_path, &new_path).map_err(|err| err.to_string())).await
}

async fn sftp_chmod(_auth: Authed, State(state): State<AppState>, IdPath(id): IdPath<String>, Json(body): Json<Value>) -> Response {
    let path = body.get("path").and_then(|v| v.as_str()).unwrap_or("").to_string();
    let Some(mode) = body.get("mode").and_then(Value::as_u64).filter(|m| *m <= 0o7777) else {
        return json_err(StatusCode::BAD_REQUEST, "请提供有效的文件权限 mode。");
    };
    let mode = mode as u32;
    simple_sftp(state, id, move |session| chmod(session, &path, mode).map_err(|err| err.to_string())).await
}

async fn sftp_delete(_auth: Authed, State(state): State<AppState>, IdPath(id): IdPath<String>, Json(body): Json<Value>) -> Response {
    let path = body.get("path").and_then(|v| v.as_str()).unwrap_or("").to_string();
    simple_sftp(state, id, move |session| remove_path(session, &path).map_err(|err| err.to_string())).await
}

async fn simple_sftp(state: AppState, id: String, op: impl FnOnce(&ssh2::Session) -> Result<(), String> + Send + 'static) -> Response {
    let host_id = resolve_ssh_host_id(&state, &id).ok();
    let cache = state.hub.dir_cache();
    match block(move || with_ssh(&state, &id, op)).await {
        Ok(()) => {
            if let Some(host_id) = host_id {
                cache.invalidate_host(&host_id);
            }
            json_ok(json!(true))
        }
        Err(err) => json_err(StatusCode::BAD_REQUEST, err),
    }
}

async fn sftp_download(
    _auth: Authed,
    State(state): State<AppState>,
    IdPath(id): IdPath<String>,
    Query(query): Query<PathQuery>,
    headers: HeaderMap,
) -> Response {
    if let Some(response) = reject_download_token(&query) {
        return with_private_download(response);
    }
    let range_hdr = headers
        .get(axum::http::header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    with_private_download(stream_file_download(state, id, query.path.unwrap_or_default(), range_hdr).await)
}

struct DownloadReady {
    total_size: u64,
    start: u64,
    end: u64,
    is_partial: bool,
    etag: String,
}

enum DownloadInitErr {
    BadRequest(String),
    RangeNotSatisfiable(u64),
}

type DownloadReadySlot = Arc<std::sync::Mutex<Option<tokio::sync::oneshot::Sender<Result<DownloadReady, DownloadInitErr>>>>>;
type ArchiveReadySlot = Arc<std::sync::Mutex<Option<tokio::sync::oneshot::Sender<Result<(), String>>>>>;

fn resolve_ssh_host_id(state: &AppState, session_id: &str) -> Result<String, String> {
    match state.hub.host_id(session_id) {
        Ok(Some(host_id)) => Ok(host_id),
        Ok(None) => Err("会话未连接到 SSH 主机".into()),
        Err(err) => Err(err),
    }
}

/// 从独立 `TransferPool` 获取一条健康 SSH 连接；若复用的连接在探活时已失效，自动重拨一次新连接。
fn acquire_healthy_transfer_conn(
    state: &AppState,
    host_id: &str,
) -> Result<(ssh2::Session, String, Vec<crate::ssh::SshTarget>), String> {
    let (sess, key, chain, reused) = state.transfer_pool.acquire(&state.hosts, host_id)?;
    if reused && sess.sftp().is_err() {
        let (fresh, _) = state.transfer_pool.acquire_from_chain(&state.hosts, &chain, "")?;
        return Ok((fresh, key, chain));
    }
    Ok((sess, key, chain))
}

async fn stream_file_download(
    state: AppState,
    id: String,
    remote: String,
    range_header: Option<String>,
) -> Response {
    if remote.is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "缺少 path 参数");
    }
    let host_id = match resolve_ssh_host_id(&state, &id) {
        Ok(hid) => hid,
        Err(err) => return json_err(StatusCode::BAD_REQUEST, err),
    };
    let filename = base_name(&remote);
    let tid = Uuid::new_v4().to_string();
    let cancel = Arc::new(AtomicBool::new(false));
    lock(&state.transfers).insert(tid.clone(), cancel.clone());
    let (ready_tx, ready_rx) = tokio::sync::oneshot::channel::<Result<DownloadReady, DownloadInitErr>>();
    let ready_slot = Arc::new(std::sync::Mutex::new(Some(ready_tx)));
    let (chunk_tx, chunk_rx) =
        tokio::sync::mpsc::channel::<Result<Bytes, std::io::Error>>(DOWNLOAD_STREAM_BUFFER_CHUNKS);
    let state_task = state.clone();
    let session_id = id.clone();
    let remote_path = remote.clone();
    let fname = filename.clone();
    let tid_task = tid.clone();
    let slot = ready_slot.clone();

    tokio::task::spawn_blocking(move || {
        run_file_download_task(
            &state_task,
            &host_id,
            &session_id,
            &remote_path,
            &fname,
            &tid_task,
            range_header.as_deref(),
            &cancel,
            &slot,
            &chunk_tx,
        );
        lock(&state_task.transfers).remove(&tid_task);
    });

    match ready_rx.await {
        Ok(Ok(meta)) => build_download_response(meta, &filename, chunk_rx),
        Ok(Err(DownloadInitErr::RangeNotSatisfiable(total))) => Response::builder()
            .status(StatusCode::RANGE_NOT_SATISFIABLE)
            .header("content-range", format!("bytes */{total}"))
            .body(Body::empty())
            .unwrap_or_else(|_| json_err(StatusCode::RANGE_NOT_SATISFIABLE, "请求范围越界")),
        Ok(Err(DownloadInitErr::BadRequest(err))) => json_err(StatusCode::BAD_REQUEST, err),
        Err(_) => json_err(StatusCode::BAD_REQUEST, "下载没有开始"),
    }
}

fn build_download_response(
    meta: DownloadReady,
    filename: &str,
    chunk_rx: tokio::sync::mpsc::Receiver<Result<Bytes, std::io::Error>>,
) -> Response {
    let body = Body::from_stream(ReceiverStream::new(chunk_rx));
    let content_len = if meta.total_size == 0 {
        0
    } else {
        meta.end.saturating_sub(meta.start).saturating_add(1)
    };
    let status = if meta.is_partial { StatusCode::PARTIAL_CONTENT } else { StatusCode::OK };
    let mut builder = Response::builder()
        .status(status)
        .header("content-type", "application/octet-stream")
        .header("accept-ranges", "bytes")
        .header("etag", &meta.etag)
        .header("content-length", content_len.to_string())
        .header(
            "content-disposition",
            format!("attachment; filename*=UTF-8''{}", encode_filename(filename)),
        );
    if meta.is_partial {
        builder = builder.header(
            "content-range",
            format!("bytes {}-{}/{}", meta.start, meta.end, meta.total_size),
        );
    }
    builder
        .body(body)
        .unwrap_or_else(|_| json_err(StatusCode::INTERNAL_SERVER_ERROR, "无法开始下载"))
}

#[allow(clippy::too_many_arguments)]
fn run_file_download_task(
    state: &AppState,
    host_id: &str,
    session_id: &str,
    remote_path: &str,
    filename: &str,
    tid: &str,
    range_header: Option<&str>,
    cancel: &AtomicBool,
    slot: &DownloadReadySlot,
    chunk_tx: &tokio::sync::mpsc::Sender<Result<Bytes, std::io::Error>>,
) {
    let (primary, pool_key, chain) = match acquire_healthy_transfer_conn(state, host_id) {
        Ok(tuple) => tuple,
        Err(err) => {
            send_download_init_err(slot, DownloadInitErr::BadRequest(err.clone()));
            emit_transfer_event(&state.hub, TransferEvent::error(tid, session_id, "download", filename, remote_path, 0, 0, err));
            return;
        }
    };
    let stat = match primary.sftp().and_then(|s| s.stat(Path::new(remote_path))) {
        Ok(st) => st,
        Err(err) => {
            let msg = err.to_string();
            send_download_init_err(slot, DownloadInitErr::BadRequest(msg.clone()));
            emit_transfer_event(&state.hub, TransferEvent::error(tid, session_id, "download", filename, remote_path, 0, 0, msg));
            return;
        }
    };
    if let Some(msg) = crate::download_grant::file_download_rejected(DownloadKind::File, crate::sftp::read_node(stat.perm)) {
        state.transfer_pool.checkin(pool_key, primary);
        send_download_init_err(slot, DownloadInitErr::BadRequest(msg.to_string()));
        return;
    }
    let total_size = stat.size.unwrap_or(0);
    let etag = format!("\"ts-{}-{}\"", total_size, stat.mtime.unwrap_or(0));
    let (start, end, is_partial) = match range_header.map(|h| parse_http_range(h, total_size)) {
        Some(RangeParse::Unsatisfiable) => {
            state.transfer_pool.checkin(pool_key, primary);
            send_download_init_err(slot, DownloadInitErr::RangeNotSatisfiable(total_size));
            return;
        }
        Some(RangeParse::Single(r)) => (r.start, r.end, true),
        None | Some(RangeParse::Ignored) => (0, total_size.saturating_sub(1), false),
    };
    let read_len = if total_size == 0 { 0 } else { end.saturating_sub(start).saturating_add(1) };
    if let Some(sender) = lock(slot).take() {
        let _ = sender.send(Ok(DownloadReady { total_size, start, end, is_partial, etag }));
    }

    let mut sessions = vec![primary];
    let target_workers = choose_worker_count(read_len, DEFAULT_PARALLEL_WORKERS);
    if read_len >= PARALLEL_THRESHOLD_BYTES && target_workers > 1 {
        for _ in 1..target_workers {
            if let Ok((extra, _)) = state.transfer_pool.acquire_from_chain(&state.hosts, &chain, &pool_key) {
                sessions.push(extra);
            } else {
                break;
            }
        }
    }
    let parallel = sessions.len();
    let mut speed = SpeedMeter::new(Instant::now());
    let mut last_emit = Instant::now() - PROGRESS_EMIT_INTERVAL;
    let outcome = if parallel > 1 {
        stream_sftp_download_parallel(&sessions, remote_path, start, read_len, cancel, chunk_tx, |sent| {
            if last_emit.elapsed() >= PROGRESS_EMIT_INTERVAL {
                let bps = speed.sample(sent, Instant::now());
                emit_transfer_event(&state.hub, TransferEvent::running(tid, session_id, "download", filename, remote_path, sent, read_len, bps, parallel));
                last_emit = Instant::now();
            }
        })
    } else {
        stream_sftp_download_single(&sessions[0], remote_path, start, read_len, cancel, chunk_tx, |sent| {
            if last_emit.elapsed() >= PROGRESS_EMIT_INTERVAL {
                let bps = speed.sample(sent, Instant::now());
                emit_transfer_event(&state.hub, TransferEvent::running(tid, session_id, "download", filename, remote_path, sent, read_len, bps, 1));
                last_emit = Instant::now();
            }
        })
    };

    match outcome {
        StreamDownloadResult::Completed(sent) => {
            for sess in sessions {
                state.transfer_pool.checkin(pool_key.clone(), sess);
            }
            emit_transfer_event(&state.hub, TransferEvent::done(tid, session_id, "download", filename, remote_path, sent, read_len.max(sent), parallel));
        }
        StreamDownloadResult::Cancelled(sent) => {
            abort_download_stream(chunk_tx, "用户已取消下载");
            emit_transfer_event(&state.hub, TransferEvent::cancelled(tid, session_id, "download", filename, remote_path, sent, read_len.max(sent)));
        }
        StreamDownloadResult::Failed(sent, err) => {
            abort_download_stream(chunk_tx, &err);
            emit_transfer_event(&state.hub, TransferEvent::error(tid, session_id, "download", filename, remote_path, sent, read_len.max(sent), err));
        }
    }
}

fn send_download_init_err(slot: &DownloadReadySlot, err: DownloadInitErr) {
    if let Some(sender) = lock(slot).take() {
        let _ = sender.send(Err(err));
    }
}

async fn sftp_archive_download(
    _auth: Authed,
    State(state): State<AppState>,
    IdPath(id): IdPath<String>,
    Query(query): Query<PathQuery>,
) -> Response {
    if let Some(response) = reject_download_token(&query) {
        return with_private_download(response);
    }
    let compress = query.compress.unwrap_or(true);
    with_private_download(stream_archive_download(state, id, query.path.unwrap_or_default(), compress, None).await)
}

async fn stream_archive_download(
    state: AppState,
    id: String,
    remote: String,
    compress: bool,
    items: Option<Vec<String>>,
) -> Response {
    let packed = match &items {
        Some(list) => archive_batch_request(&remote, list, compress),
        None => archive_request_with_format(&remote, compress),
    };
    let packed = match packed {
        Ok(packed) => packed,
        Err(message) => return json_err(StatusCode::BAD_REQUEST, message),
    };
    let host_id = match resolve_ssh_host_id(&state, &id) {
        Ok(hid) => hid,
        Err(err) => return json_err(StatusCode::BAD_REQUEST, err),
    };
    let filename = packed.filename.clone();
    let tid = Uuid::new_v4().to_string();
    let cancel = Arc::new(AtomicBool::new(false));
    lock(&state.transfers).insert(tid.clone(), cancel.clone());
    let (ready_tx, ready_rx) = tokio::sync::oneshot::channel();
    let ready_slot = Arc::new(std::sync::Mutex::new(Some(ready_tx)));
    let (chunk_tx, chunk_rx) =
        tokio::sync::mpsc::channel::<Result<Bytes, std::io::Error>>(DOWNLOAD_STREAM_BUFFER_CHUNKS);
    let state_task = state.clone();
    let session_id = id.clone();
    let remote_path = remote.clone();
    let fname = filename.clone();
    let tid_task = tid.clone();
    let slot = ready_slot.clone();

    tokio::task::spawn_blocking(move || {
        run_archive_download_task(
            &state_task,
            &host_id,
            &session_id,
            &remote_path,
            &fname,
            &tid_task,
            compress,
            items.as_deref(),
            &cancel,
            &slot,
            &chunk_tx,
        );
        lock(&state_task.transfers).remove(&tid_task);
    });

    match ready_rx.await {
        Ok(Ok(())) => {
            let body = Body::from_stream(ReceiverStream::new(chunk_rx));
            let content_type = if compress { "application/gzip" } else { "application/x-tar" };
            Response::builder()
                .status(StatusCode::OK)
                .header("content-type", content_type)
                .header(
                    "content-disposition",
                    format!("attachment; filename*=UTF-8''{}", encode_filename(&filename)),
                )
                .body(body)
                .unwrap_or_else(|_| json_err(StatusCode::INTERNAL_SERVER_ERROR, "无法开始归档下载"))
        }
        Ok(Err(err)) => json_err(StatusCode::BAD_REQUEST, err),
        Err(_) => json_err(StatusCode::BAD_REQUEST, "归档下载没有开始"),
    }
}

#[allow(clippy::too_many_arguments)]
fn run_archive_download_task(
    state: &AppState,
    host_id: &str,
    session_id: &str,
    remote_path: &str,
    filename: &str,
    tid: &str,
    compress: bool,
    items: Option<&[String]>,
    cancel: &AtomicBool,
    slot: &ArchiveReadySlot,
    chunk_tx: &tokio::sync::mpsc::Sender<Result<Bytes, std::io::Error>>,
) {
    let (session, pool_key, _) = match acquire_healthy_transfer_conn(state, host_id) {
        Ok(tuple) => tuple,
        Err(err) => {
            if let Some(sender) = lock(slot).take() {
                let _ = sender.send(Err(err.clone()));
            }
            emit_transfer_event(&state.hub, TransferEvent::error(tid, session_id, "download", filename, remote_path, 0, 0, err));
            return;
        }
    };
    let mut sent = 0u64;
    let mut started = false;
    let outcome: Result<bool, String> = (|| {
        let command = match items {
            Some(list) => archive_batch_request(remote_path, list, compress)
                .map_err(|m| m.to_string())?
                .command,
            None => {
                let source = crate::sftp::archive_tree(&session, remote_path).map_err(|err| err.to_string())?;
                archive_request_with_format(&source, compress)
                    .map_err(|m| m.to_string())?
                    .command
            }
        };
        session.set_blocking(true);
        let mut channel = session.channel_session().map_err(|err| err.to_string())?;
        channel.exec(&command).map_err(|err| format!("执行远端打包失败: {err}"))?;
        session.set_blocking(false);
        let mut buf = vec![0u8; ARCHIVE_READ_BUFFER_BYTES];
        let mut err_buf = [0u8; 1024];
        let mut stderr = String::new();
        let mut speed = SpeedMeter::new(Instant::now());
        let mut last_emit = Instant::now() - PROGRESS_EMIT_INTERVAL;
        loop {
            if cancel.load(Ordering::Relaxed) {
                session.set_blocking(true);
                if started {
                    abort_download_stream(chunk_tx, "用户已取消打包下载");
                }
                emit_transfer_event(&state.hub, TransferEvent::cancelled(tid, session_id, "download", filename, remote_path, sent, sent));
                return Ok(false);
            }
            let mut idle = true;
            match channel.read(&mut buf) {
                Ok(0) => {}
                Ok(n) => {
                    idle = false;
                    if !started {
                        started = true;
                        if let Some(sender) = lock(slot).take() {
                            let _ = sender.send(Ok(()));
                        }
                    }
                    sent = sent.saturating_add(n as u64);
                    if chunk_tx.blocking_send(Ok(Bytes::copy_from_slice(&buf[..n]))).is_err() {
                        session.set_blocking(true);
                        cancel.store(true, Ordering::Relaxed);
                        emit_transfer_event(&state.hub, TransferEvent::cancelled(tid, session_id, "download", filename, remote_path, sent, sent));
                        return Ok(false);
                    }
                    if last_emit.elapsed() >= PROGRESS_EMIT_INTERVAL {
                        let bps = speed.sample(sent, Instant::now());
                        emit_transfer_event(&state.hub, TransferEvent::running(tid, session_id, "download", filename, remote_path, sent, 0, bps, 1));
                        last_emit = Instant::now();
                    }
                }
                Err(err) if err.kind() == ErrorKind::WouldBlock => {}
                Err(err) => {
                    session.set_blocking(true);
                    return Err(err.to_string());
                }
            }
            {
                let mut stderr_stream = channel.stderr();
                match stderr_stream.read(&mut err_buf) {
                    Ok(0) => {}
                    Ok(n) => {
                        idle = false;
                        if stderr.len() < 1024 {
                            let take = n.min(1024 - stderr.len());
                            stderr.push_str(&String::from_utf8_lossy(&err_buf[..take]));
                        }
                    }
                    Err(err) if err.kind() == ErrorKind::WouldBlock => {}
                    Err(err) => {
                        session.set_blocking(true);
                        return Err(err.to_string());
                    }
                }
            }
            if channel.eof() && idle {
                break;
            }
            if idle {
                std::thread::sleep(Duration::from_millis(10));
            }
        }
        session.set_blocking(true);
        channel.wait_close().ok();
        let exit_code = channel.exit_status().unwrap_or(-1);
        if let Some(message) = archive_failure(exit_code, &stderr) {
            return Err(message);
        }
        if !started {
            if let Some(sender) = lock(slot).take() {
                let _ = sender.send(Ok(()));
            }
        }
        emit_transfer_event(&state.hub, TransferEvent::done(tid, session_id, "download", filename, remote_path, sent, sent.max(1), 1));
        Ok(true)
    })();

    match outcome {
        Ok(true) => state.transfer_pool.checkin(pool_key, session),
        Ok(false) => {}
        Err(err) => {
            if let Some(sender) = lock(slot).take() {
                let _ = sender.send(Err(err.clone()));
            } else {
                abort_download_stream(chunk_tx, &err);
            }
            emit_transfer_event(&state.hub, TransferEvent::error(tid, session_id, "download", filename, remote_path, sent, sent, err));
        }
    }
}

/// 将 HTTP 上传体异步拉取并泵入有界通道，取消时显式注入错误防止下游误判为正常 EOF。
fn spawn_upload_feeder(body: Body, cancel: Arc<AtomicBool>) -> (tokio::task::JoinHandle<()>, ChannelReader) {
    let (chunk_tx, chunk_rx) = tokio::sync::mpsc::channel::<Result<Bytes, std::io::Error>>(UPLOAD_STREAM_BUFFER_CHUNKS);
    let handle = tokio::spawn(async move {
        let mut stream = body.into_data_stream();
        loop {
            if cancel.load(Ordering::Relaxed) {
                let _ = chunk_tx
                    .send(Err(std::io::Error::new(ErrorKind::Interrupted, "上传已取消")))
                    .await;
                break;
            }
            match tokio::time::timeout(UPLOAD_CANCEL_POLL_INTERVAL, stream.next()).await {
                Err(_) => continue,
                Ok(None) => break,
                Ok(Some(item)) => {
                    let mapped = item.map_err(|err| std::io::Error::new(ErrorKind::BrokenPipe, err.to_string()));
                    if chunk_tx.send(mapped).await.is_err() {
                        break;
                    }
                }
            }
        }
    });
    (handle, ChannelReader::new(chunk_rx))
}

struct UploadTaskMeta {
    session_id: String,
    host_id: String,
    remote_path: String,
    filename: String,
    tid: String,
    total_hint: u64,
    ensure_parent: bool,
}

fn execute_sftp_upload(
    state: AppState,
    meta: UploadTaskMeta,
    mut reader: ChannelReader,
    cancel: Arc<AtomicBool>,
) -> Result<(String, u64), String> {
    let hub = state.hub.clone();
    emit_transfer_event(&hub, TransferEvent::running(&meta.tid, &meta.session_id, "upload", &meta.filename, &meta.remote_path, 0, meta.total_hint, 0, 1));
    let mut last_sent = 0u64;
    let outcome: Result<u64, String> = (|| {
        let (session, pool_key, _) = acquire_healthy_transfer_conn(&state, &meta.host_id)?;
        let mut speed = SpeedMeter::new(Instant::now());
        let mut last_emit = Instant::now() - PROGRESS_EMIT_INTERVAL;
        let written = write_stream_with_options(
            &session,
            &meta.remote_path,
            &mut reader,
            meta.total_hint,
            meta.ensure_parent,
            |sent, total| {
                last_sent = sent;
                if cancel.load(Ordering::Relaxed) {
                    return false;
                }
                if last_emit.elapsed() >= PROGRESS_EMIT_INTERVAL {
                    let bps = speed.sample(sent, Instant::now());
                    emit_transfer_event(&hub, TransferEvent::running(&meta.tid, &meta.session_id, "upload", &meta.filename, &meta.remote_path, sent, total, bps, 1));
                    last_emit = Instant::now();
                }
                true
            },
        )
        .map_err(|err| err.to_string())?;
        state.transfer_pool.checkin(pool_key, session);
        Ok(written)
    })();
    match &outcome {
        Ok(written) => {
            let done_total = meta.total_hint.max(*written);
            emit_transfer_event(&hub, TransferEvent::done(&meta.tid, &meta.session_id, "upload", &meta.filename, &meta.remote_path, *written, done_total, 1));
        }
        Err(err) => {
            if err.contains("取消") {
                emit_transfer_event(&hub, TransferEvent::cancelled(&meta.tid, &meta.session_id, "upload", &meta.filename, &meta.remote_path, last_sent, meta.total_hint));
            } else {
                emit_transfer_event(&hub, TransferEvent::error(&meta.tid, &meta.session_id, "upload", &meta.filename, &meta.remote_path, last_sent, meta.total_hint, err.clone()));
            }
        }
    }
    lock(&state.transfers).remove(&meta.tid);
    outcome.map(|written| (meta.tid, written))
}

async fn sftp_upload(
    _auth: Authed,
    State(state): State<AppState>,
    IdPath(id): IdPath<String>,
    Query(query): Query<PathQuery>,
    headers: HeaderMap,
    body: Body,
) -> Response {
    let remote = query.path.unwrap_or_default();
    if remote.is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "缺少 path 参数");
    }
    let host_id = match resolve_ssh_host_id(&state, &id) {
        Ok(hid) => hid,
        Err(err) => return json_err(StatusCode::BAD_REQUEST, err),
    };
    let total_hint = headers
        .get(axum::http::header::CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.trim().parse::<u64>().ok())
        .or(query.total)
        .unwrap_or(0);
    let tid = Uuid::new_v4().to_string();
    let cancel = Arc::new(AtomicBool::new(false));
    lock(&state.transfers).insert(tid.clone(), cancel.clone());
    let (feeder, reader) = spawn_upload_feeder(body, cancel.clone());
    let meta = UploadTaskMeta {
        session_id: id,
        host_id,
        filename: base_name(&remote),
        remote_path: remote,
        tid,
        total_hint,
        ensure_parent: query.ensure_parent.unwrap_or(false),
    };
    let cancel_worker = cancel.clone();
    let result = block(move || execute_sftp_upload(state, meta, reader, cancel_worker)).await;
    cancel.store(true, Ordering::Relaxed);
    feeder.abort();
    match result {
        Ok((tid, written)) => json_ok(json!({"tid": tid, "bytes": written})),
        Err(err) => json_err(StatusCode::BAD_REQUEST, err),
    }
}

mod chunks;
use chunks::{sftp_upload_init, sftp_upload_chunk, sftp_upload_complete, sftp_upload_abort};

async fn cancel_transfer(_auth: Authed, State(state): State<AppState>, IdPath(id): IdPath<String>) -> Response {
    let Some(flag) = lock(&state.transfers).get(&id).cloned() else {
        return json_err(StatusCode::NOT_FOUND, "传输已结束或不存在，请刷新传输列表。");
    };
    flag.store(true, Ordering::Relaxed);
    json_ok(json!(true))
}

async fn mcp_info(_auth: Authed, State(state): State<AppState>) -> Response {
    let port = state.port.load(Ordering::Relaxed);
    json_ok(json!({
        "transport": "streamable-http",
        "protocolVersion": runtime::MCP_PROTOCOL,
        "url": format!("http://127.0.0.1:{port}/mcp"),
        "sseUrl": format!("http://127.0.0.1:{port}/sse"),
        "messageUrl": format!("http://127.0.0.1:{port}/message"),
        "authorization": "Bearer",
        "tools": tool_names()
    }))
}

fn with_ssh<T: Send + 'static>(
    state: &AppState,
    session_id: &str,
    op: impl FnOnce(&ssh2::Session) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    state.hub.with_ssh(session_id, op)
}

/// 向正在输出的 HTTP 下载流注入 IO 中断错误，防止浏览器把取消或断流后的残缺字节当作完整文件保存。
fn abort_download_stream(chunk_tx: &tokio::sync::mpsc::Sender<Result<Bytes, std::io::Error>>, reason: &str) {
    let err = std::io::Error::new(ErrorKind::Interrupted, reason.to_string());
    if tokio::runtime::Handle::try_current().is_ok() {
        let _ = chunk_tx.try_send(Err(err));
    } else {
        let _ = chunk_tx.blocking_send(Err(err));
    }
}

async fn block<T: Send + 'static>(op: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    match tokio::task::spawn_blocking(op).await {
        Ok(result) => result,
        Err(err) => Err(format!("后台任务失败: {err}")),
    }
}

fn notify_catalog(state: &AppState, kind: &str) {
    state.hub.broadcast(json!({"type": "catalog:changed", "kind": kind}));
}

fn spawn_catalog_watch(
    data_dir: PathBuf,
    hub: Arc<SessionHub>,
    stopping: Arc<AtomicBool>,
    history: Arc<CommandHistory>,
) {
    const FILES: [(&str, &str); 6] = [
        ("hosts.json", "hosts"),
        ("snippets.json", "snippets"),
        ("tunnels.json", "tunnels"),
        ("settings.json", "settings"),
        ("bindings.json", "bindings"),
        ("command-history.json", "history"),
    ];
    std::thread::spawn(move || {
        let mut seen = catalog_stamp(&data_dir, &FILES);
        let mut last_history_error: Option<String> = None;
        while !stopping.load(Ordering::Relaxed) {
            std::thread::sleep(std::time::Duration::from_millis(400));
            if stopping.load(Ordering::Relaxed) {
                break;
            }
            let now = catalog_stamp(&data_dir, &FILES);
            for (index, (_, kind)) in FILES.iter().enumerate() {
                if now[index] != seen[index] && !hub.catalog_event_recent(kind, Duration::from_millis(1200)) {
                    hub.broadcast(json!({"type": "catalog:changed", "kind": kind}));
                }
            }
            seen = now;
            let current_error = history.persistence_error();
            if current_error != last_history_error {
                if let Some(message) = &current_error {
                    hub.broadcast(json!({"type": "history:error", "message": message}));
                }
                last_history_error = current_error;
            }
        }
    });
}

/// 历史文件既可能由本进程写入，也可能由独立 MCP 进程写入；本进程事件回声由 hub.catalog_event_recent 抑制。
fn catalog_stamp(dir: &Path, files: &[(&str, &str)]) -> Vec<String> {
    files
        .iter()
        .map(|(name, _)| {
            let meta = std::fs::metadata(dir.join(name)).ok();
            let mtime = meta
                .as_ref()
                .and_then(|item| item.modified().ok())
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|dur| dur.as_millis())
                .unwrap_or(0);
            let len = meta.map(|item| item.len()).unwrap_or(0);
            format!("{name}:{mtime}:{len}")
        })
        .collect()
}

fn json_ok(data: Value) -> Response {
    Json(json!({"ok": true, "data": data})).into_response()
}

fn json_bytes_ok(body: bytes::Bytes) -> Response {
    Response::builder()
        .status(StatusCode::OK)
        .header(axum::http::header::CONTENT_TYPE, "application/json")
        .body(Body::from(body))
        .unwrap_or_else(|_| StatusCode::INTERNAL_SERVER_ERROR.into_response())
}

fn json_err(status: StatusCode, message: impl Into<String>) -> Response {
    (status, Json(json!({"ok": false, "error": message.into()}))).into_response()
}

struct TransferEvent<'a> {
    id: &'a str,
    session_id: &'a str,
    direction: &'a str,
    filename: &'a str,
    remote_path: &'a str,
    local_path: Option<String>,
    transferred: u64,
    total: u64,
    status: &'a str,
    speed_bps: u64,
    parallel: usize,
    error: Option<String>,
}

impl<'a> TransferEvent<'a> {
    #[allow(clippy::too_many_arguments)]
    fn running(id: &'a str, session_id: &'a str, direction: &'a str, filename: &'a str, remote_path: &'a str, transferred: u64, total: u64, speed_bps: u64, parallel: usize) -> Self {
        Self { id, session_id, direction, filename, remote_path, local_path: None, transferred, total, status: "running", speed_bps, parallel, error: None }
    }

    #[allow(clippy::too_many_arguments)]
    fn done(id: &'a str, session_id: &'a str, direction: &'a str, filename: &'a str, remote_path: &'a str, transferred: u64, total: u64, parallel: usize) -> Self {
        Self { id, session_id, direction, filename, remote_path, local_path: None, transferred, total, status: "done", speed_bps: 0, parallel, error: None }
    }

    fn with_local_path(mut self, local_path: String) -> Self {
        self.local_path = Some(local_path);
        self
    }

    fn cancelled(id: &'a str, session_id: &'a str, direction: &'a str, filename: &'a str, remote_path: &'a str, transferred: u64, total: u64) -> Self {
        Self { id, session_id, direction, filename, remote_path, local_path: None, transferred, total, status: "cancelled", speed_bps: 0, parallel: 1, error: None }
    }

    #[allow(clippy::too_many_arguments)]
    fn error(id: &'a str, session_id: &'a str, direction: &'a str, filename: &'a str, remote_path: &'a str, transferred: u64, total: u64, error: String) -> Self {
        Self { id, session_id, direction, filename, remote_path, local_path: None, transferred, total, status: "error", speed_bps: 0, parallel: 1, error: Some(error) }
    }
}

fn emit_transfer_event(hub: &SessionHub, ev: TransferEvent<'_>) {
    let mut task = json!({
        "id": ev.id,
        "sessionId": ev.session_id,
        "direction": ev.direction,
        "filename": ev.filename,
        "remotePath": ev.remote_path,
        "transferred": ev.transferred,
        "total": ev.total,
        "status": ev.status,
        "error": ev.error,
        "speedBps": ev.speed_bps,
        "parallel": ev.parallel,
    });
    if let Some(obj) = task.as_object_mut() {
        if let Some(lp) = ev.local_path {
            obj.insert("localPath".into(), json!(lp));
        }
        if ev.status != "running" {
            obj.remove("speedBps");
        }
    }
    hub.broadcast(json!({ "type": "transfer:progress", "task": task }));
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct PathQuery {
    path: Option<String>,
    /// 只用来拒绝把长期令牌放进下载地址。不要记录、不要写回响应。
    token: Option<String>,
    /// 前端流式上传时可选声明的文件总大小（用于进度条展示，不作上限拦截）。
    total: Option<u64>,
    /// 文件夹上传时自动递归创建缺失父目录。
    ensure_parent: Option<bool>,
    /// 归档下载是否启用 gzip 压缩（默认 true；false 表示无压缩 `.tar` 极速直出）。
    compress: Option<bool>,
    /// 为 true 时在 `sftp_list` 返回对象中附带解析后的真实目录路径 `dir`（用于展开 `~` 家目录）。
    include_dir: Option<bool>,
    /// 以下为可选分页参数；任一出现时 `sftp_list` 返回分页对象而不是完整数组。
    limit: Option<usize>,
    offset: Option<usize>,
    sort: Option<String>,
    order: Option<String>,
    glob: Option<String>,
    show_hidden: Option<bool>,
    paged: Option<bool>,
    /// 为 true 时跳过目录快照缓存，强制重新向远端列目录并更新快照（手动刷新/上传完成后使用）。
    refresh: Option<bool>,
}

#[derive(Debug, Deserialize)]
struct GrantBody {
    path: Option<String>,
    kind: Option<String>,
    compress: Option<bool>,
    items: Option<Vec<String>>,
}

#[derive(Debug, Deserialize)]
struct CursorWriteBody {
    confirm: Option<bool>,
}

fn reject_download_token(query: &PathQuery) -> Option<Response> {
    let carries = query.token.as_deref().is_some_and(|value| !value.trim().is_empty());
    if carries {
        Some(json_err(StatusCode::BAD_REQUEST, "下载地址不能携带访问令牌，请使用一次性下载票"))
    } else {
        None
    }
}

fn with_private_download(mut response: Response) -> Response {
    let headers = response.headers_mut();
    if let Ok(value) = HeaderValue::from_str("no-store") {
        headers.insert("cache-control", value);
    }
    if let Ok(value) = HeaderValue::from_str("no-referrer") {
        headers.insert("referrer-policy", value);
    }
    response
}

async fn issue_download_grant(
    _auth: Authed,
    State(state): State<AppState>,
    IdPath(id): IdPath<String>,
    Json(body): Json<GrantBody>,
) -> Response {
    let remote = body.path.unwrap_or_default();
    if remote.is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "缺少 path 参数");
    }
    let kind = match body.kind.as_deref() {
        Some("archive") => DownloadKind::Archive,
        Some("file") | None => DownloadKind::File,
        Some(_) => return json_err(StatusCode::BAD_REQUEST, "kind 只能是 file 或 archive"),
    };
    let compress = body.compress.unwrap_or(true);
    let items = body.items.filter(|list| !list.is_empty());
    if kind == DownloadKind::Archive {
        let valid = match &items {
            Some(list) => archive_batch_request(&remote, list, compress).map(|_| ()),
            None => archive_request_with_format(&remote, compress).map(|_| ()),
        };
        if let Err(message) = valid {
            return json_err(StatusCode::BAD_REQUEST, message);
        }
    }
    let host_id = match resolve_ssh_host_id(&state, &id) {
        Ok(hid) => hid,
        Err(err) => return json_err(StatusCode::BAD_REQUEST, err),
    };
    let remote_check = remote.clone();
    let state_check = state.clone();
    if let Err(err) = block(move || {
        // 签发下载票走独立 TransferPool，防止其它并发传输阻塞下载前置校验。
        let (session, key, _) = acquire_healthy_transfer_conn(&state_check, &host_id)?;
        let sftp = session.sftp().map_err(|err| err.to_string())?;
        let stat = sftp
            .stat(std::path::Path::new(&remote_check))
            .map_err(|err| format!("远端路径不可用：{err}"))?;
        if let Some(message) = crate::download_grant::file_download_rejected(kind, crate::sftp::read_node(stat.perm)) {
            state_check.transfer_pool.checkin(key, session);
            return Err(message.to_string());
        }
        state_check.transfer_pool.checkin(key, session);
        Ok(())
    })
    .await
    {
        return json_err(StatusCode::BAD_REQUEST, err);
    }
    let grant_id = {
        let mut grants = lock(&state.download_grants);
        match grants.issue_with_options(&id, &remote, kind, compress, items, Instant::now()) {
            Ok(grant_id) => grant_id,
            Err(message) => return json_err(StatusCode::TOO_MANY_REQUESTS, message),
        }
    };
    json_ok(json!({ "href": format!("/api/downloads/{grant_id}") }))
}

async fn redeem_download(State(state): State<AppState>, headers: HeaderMap, IdPath(id): IdPath<String>) -> Response {
    if !host_is_local(&headers) {
        return json_err(StatusCode::FORBIDDEN, "仅允许本机访问");
    }
    if !origin_ok(&headers) {
        return json_err(StatusCode::FORBIDDEN, "拒绝跨站来源");
    }
    let range_hdr = headers
        .get(axum::http::header::RANGE)
        .and_then(|v| v.to_str().ok())
        .map(str::to_string);
    let is_range = range_hdr.as_deref().is_some_and(|v| !v.trim().is_empty());
    let grant = {
        let mut grants = lock(&state.download_grants);
        match grants.redeem_for_http(&id, is_range, Instant::now()) {
            Ok(grant) => grant,
            Err(message) => return json_err(StatusCode::UNAUTHORIZED, message),
        }
    };
    let response = match grant.kind {
        DownloadKind::File => stream_file_download(state, grant.session_id, grant.path, range_hdr).await,
        DownloadKind::Archive => {
            stream_archive_download(state, grant.session_id, grant.path, grant.compress, grant.items).await
        }
    };
    with_private_download(response)
}

/// 直写到本地下载目录（绕过浏览器/WebView2 白色原生下载弹窗，自动按大文件启用 4 路并发并实时上报进度与本地落盘路径）。
async fn sftp_download_to_disk(
    _auth: Authed,
    State(state): State<AppState>,
    IdPath(id): IdPath<String>,
    Json(body): Json<GrantBody>,
) -> Response {
    let remote = body.path.unwrap_or_default();
    if remote.is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "缺少 path 参数");
    }
    let kind = match body.kind.as_deref() {
        Some("archive") => DownloadKind::Archive,
        Some("file") | None => DownloadKind::File,
        Some(_) => return json_err(StatusCode::BAD_REQUEST, "kind 只能是 file 或 archive"),
    };
    let compress = body.compress.unwrap_or(true);
    let items = body.items.filter(|list| !list.is_empty());
    let filename = if kind == DownloadKind::Archive {
        let req = match &items {
            Some(list) => archive_batch_request(&remote, list, compress),
            None => archive_request_with_format(&remote, compress),
        };
        match req {
            Ok(packed) => packed.filename,
            Err(message) => return json_err(StatusCode::BAD_REQUEST, message),
        }
    } else {
        base_name(&remote)
    };
    let host_id = match resolve_ssh_host_id(&state, &id) {
        Ok(hid) => hid,
        Err(err) => return json_err(StatusCode::BAD_REQUEST, err),
    };
    let dest_dir = effective_download_dir(&lock(&state.settings).get().download_dir);
    if let Err(err) = std::fs::create_dir_all(&dest_dir) {
        return json_err(StatusCode::BAD_REQUEST, format!("无法创建下载目录 {}: {err}", dest_dir.display()));
    }
    let tid = Uuid::new_v4().to_string();
    let cancel = Arc::new(AtomicBool::new(false));
    lock(&state.transfers).insert(tid.clone(), cancel.clone());
    emit_transfer_event(&state.hub, TransferEvent::running(&tid, &id, "download", &filename, &remote, 0, 0, 0, 1));

    let state_task = state.clone();
    let session_id = id.clone();
    let remote_task = remote.clone();
    let fname_task = filename.clone();
    let tid_task = tid.clone();
    let dest_task = dest_dir.clone();
    tokio::task::spawn_blocking(move || {
        if kind == DownloadKind::File {
            run_disk_file_download(&state_task, &host_id, &session_id, &remote_task, &fname_task, &dest_task, &tid_task, &cancel);
        } else {
            run_disk_archive_download(&state_task, &host_id, &session_id, &remote_task, &fname_task, &dest_task, compress, items.as_deref(), &tid_task, &cancel);
        }
        lock(&state_task.transfers).remove(&tid_task);
    });

    json_ok(json!({
        "tid": tid,
        "filename": filename,
        "downloadDir": dest_dir.to_string_lossy().to_string(),
    }))
}

#[allow(clippy::too_many_arguments)]
fn run_disk_file_download(
    state: &AppState,
    host_id: &str,
    session_id: &str,
    remote_path: &str,
    filename: &str,
    dest_dir: &Path,
    tid: &str,
    cancel: &AtomicBool,
) {
    let (primary, pool_key, chain) = match acquire_healthy_transfer_conn(state, host_id) {
        Ok(tuple) => tuple,
        Err(err) => {
            emit_transfer_event(&state.hub, TransferEvent::error(tid, session_id, "download", filename, remote_path, 0, 0, err));
            return;
        }
    };
    let stat = match primary.sftp().and_then(|s| s.stat(Path::new(remote_path))) {
        Ok(st) => st,
        Err(err) => {
            emit_transfer_event(&state.hub, TransferEvent::error(tid, session_id, "download", filename, remote_path, 0, 0, err.to_string()));
            return;
        }
    };
    if let Some(msg) = crate::download_grant::file_download_rejected(DownloadKind::File, crate::sftp::read_node(stat.perm)) {
        state.transfer_pool.checkin(pool_key, primary);
        emit_transfer_event(&state.hub, TransferEvent::error(tid, session_id, "download", filename, remote_path, 0, 0, msg.to_string()));
        return;
    }
    let total_size = stat.size.unwrap_or(0);
    let mut sessions = vec![primary];
    let target_workers = choose_worker_count(total_size, DEFAULT_PARALLEL_WORKERS);
    if total_size >= PARALLEL_THRESHOLD_BYTES && target_workers > 1 {
        for _ in 1..target_workers {
            if let Ok((extra, _)) = state.transfer_pool.acquire_from_chain(&state.hosts, &chain, &pool_key) {
                sessions.push(extra);
            } else {
                break;
            }
        }
    }
    let parallel = sessions.len();
    let mut speed = SpeedMeter::new(Instant::now());
    let mut last_emit = Instant::now() - PROGRESS_EMIT_INTERVAL;
    let outcome = download_sftp_file_to_disk(&sessions, remote_path, dest_dir, filename, total_size, cancel, |sent| {
        if last_emit.elapsed() >= PROGRESS_EMIT_INTERVAL {
            let bps = speed.sample(sent, Instant::now());
            emit_transfer_event(&state.hub, TransferEvent::running(tid, session_id, "download", filename, remote_path, sent, total_size, bps, parallel));
            last_emit = Instant::now();
        }
    });
    match outcome {
        DiskDownloadResult::Completed { local_path, bytes } => {
            for sess in sessions {
                state.transfer_pool.checkin(pool_key.clone(), sess);
            }
            record_downloaded_file(state, &local_path);
            let display_name = local_path.file_name().and_then(|n| n.to_str()).unwrap_or(filename);
            emit_transfer_event(
                &state.hub,
                TransferEvent::done(tid, session_id, "download", display_name, remote_path, bytes, total_size.max(bytes), parallel)
                    .with_local_path(strip_windows_verbatim(&local_path)),
            );
        }
        DiskDownloadResult::Cancelled(sent) => {
            emit_transfer_event(&state.hub, TransferEvent::cancelled(tid, session_id, "download", filename, remote_path, sent, total_size.max(sent)));
        }
        DiskDownloadResult::Failed(sent, err) => {
            emit_transfer_event(&state.hub, TransferEvent::error(tid, session_id, "download", filename, remote_path, sent, total_size.max(sent), err));
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn run_disk_archive_download(
    state: &AppState,
    host_id: &str,
    session_id: &str,
    remote_path: &str,
    filename: &str,
    dest_dir: &Path,
    compress: bool,
    items: Option<&[String]>,
    tid: &str,
    cancel: &AtomicBool,
) {
    let (session, pool_key, _) = match acquire_healthy_transfer_conn(state, host_id) {
        Ok(tuple) => tuple,
        Err(err) => {
            emit_transfer_event(&state.hub, TransferEvent::error(tid, session_id, "download", filename, remote_path, 0, 0, err));
            return;
        }
    };
    let command = match items {
        Some(list) => match archive_batch_request(remote_path, list, compress) {
            Ok(req) => req.command,
            Err(msg) => {
                state.transfer_pool.checkin(pool_key, session);
                emit_transfer_event(&state.hub, TransferEvent::error(tid, session_id, "download", filename, remote_path, 0, 0, msg.to_string()));
                return;
            }
        },
        None => match crate::sftp::archive_tree(&session, remote_path)
            .map_err(|e| e.to_string())
            .and_then(|src| archive_request_with_format(&src, compress).map(|r| r.command).map_err(|m| m.to_string()))
        {
            Ok(cmd) => cmd,
            Err(err) => {
                state.transfer_pool.checkin(pool_key, session);
                emit_transfer_event(&state.hub, TransferEvent::error(tid, session_id, "download", filename, remote_path, 0, 0, err));
                return;
            }
        },
    };
    let mut speed = SpeedMeter::new(Instant::now());
    let mut last_emit = Instant::now() - PROGRESS_EMIT_INTERVAL;
    let outcome = download_archive_to_disk(&session, &command, dest_dir, filename, cancel, |sent| {
        if last_emit.elapsed() >= PROGRESS_EMIT_INTERVAL {
            let bps = speed.sample(sent, Instant::now());
            emit_transfer_event(&state.hub, TransferEvent::running(tid, session_id, "download", filename, remote_path, sent, 0, bps, 1));
            last_emit = Instant::now();
        }
    });
    match outcome {
        DiskDownloadResult::Completed { local_path, bytes } => {
            state.transfer_pool.checkin(pool_key, session);
            record_downloaded_file(state, &local_path);
            let display_name = local_path.file_name().and_then(|n| n.to_str()).unwrap_or(filename);
            emit_transfer_event(
                &state.hub,
                TransferEvent::done(tid, session_id, "download", display_name, remote_path, bytes, bytes.max(1), 1)
                    .with_local_path(strip_windows_verbatim(&local_path)),
            );
        }
        DiskDownloadResult::Cancelled(sent) => {
            emit_transfer_event(&state.hub, TransferEvent::cancelled(tid, session_id, "download", filename, remote_path, sent, sent));
        }
        DiskDownloadResult::Failed(sent, err) => {
            emit_transfer_event(&state.hub, TransferEvent::error(tid, session_id, "download", filename, remote_path, sent, sent, err));
        }
    }
}

fn record_downloaded_file(state: &AppState, path: &Path) {
    if let Ok(canon) = std::fs::canonicalize(path) {
        let mut guard = lock(&state.downloaded_files);
        if guard.len() > 500 {
            guard.clear();
        }
        guard.insert(canon);
    }
}

fn strip_windows_verbatim(path: &Path) -> String {
    let text = path.to_string_lossy().to_string();
    #[cfg(target_os = "windows")]
    if let Some(stripped) = text.strip_prefix(r"\\?\") {
        return stripped.to_string();
    }
    text
}

#[derive(Debug, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct PickDirBody {
    initial_dir: Option<String>,
}

/// 唤起系统原生目录选择框供用户设置下载存放目录。
async fn pick_local_dir(
    _auth: Authed,
    State(state): State<AppState>,
    body: Option<Json<PickDirBody>>,
) -> Response {
    let fallback = effective_download_dir(&lock(&state.settings).get().download_dir);
    let initial = body
        .and_then(|b| b.0.initial_dir)
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| fallback.to_string_lossy().to_string());
    match block(move || run_native_folder_picker(&initial)).await {
        Ok(Some(picked)) => json_ok(json!({ "path": picked, "cancelled": false })),
        Ok(None) => json_ok(json!({ "path": Value::Null, "cancelled": true })),
        Err(err) => json_err(StatusCode::BAD_REQUEST, err),
    }
}

fn run_native_folder_picker(initial_dir: &str) -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let script = r#"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$dlg = New-Object System.Windows.Forms.FolderBrowserDialog
$dlg.Description = '选择 TianShell 下载存放目录'
$dlg.ShowNewFolderButton = $true
$dlg.AutoUpgradeEnabled = $true
if ($env:TIANSHELL_PICK_INITIAL -and (Test-Path -LiteralPath $env:TIANSHELL_PICK_INITIAL)) {
  $dlg.SelectedPath = $env:TIANSHELL_PICK_INITIAL
}
if ($dlg.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
  Write-Output $dlg.SelectedPath
}
$owner.Dispose()
"#;
        let output = std::process::Command::new("powershell.exe")
            .args(["-NoProfile", "-STA", "-WindowStyle", "Hidden", "-Command", script])
            .env("TIANSHELL_PICK_INITIAL", initial_dir)
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|err| format!("无法打开系统目录选择框: {err}"))?;
        if !output.status.success() {
            return Err("系统目录选择框异常退出".into());
        }
        let picked = String::from_utf8_lossy(&output.stdout).trim().to_string();
        Ok(if picked.is_empty() { None } else { Some(picked) })
    }
    #[cfg(target_os = "macos")]
    {
        let output = std::process::Command::new("osascript")
            .args(["-e", "POSIX path of (choose folder with prompt \"选择 TianShell 下载存放目录\")"])
            .output()
            .map_err(|err| format!("无法打开目录选择框: {err}"))?;
        let picked = String::from_utf8_lossy(&output.stdout).trim().to_string();
        Ok(if picked.is_empty() { None } else { Some(picked) })
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let output = std::process::Command::new("zenity")
            .args(["--file-selection", "--directory", "--title=选择 TianShell 下载存放目录", &format!("--filename={initial_dir}/")])
            .output()
            .map_err(|err| format!("无法打开目录选择框（请手动输入路径）: {err}"))?;
        let picked = String::from_utf8_lossy(&output.stdout).trim().to_string();
        Ok(if picked.is_empty() { None } else { Some(picked) })
    }
}

#[derive(Debug, Deserialize)]
struct OpenLocalBody {
    path: Option<String>,
    reveal: Option<bool>,
}

/// 打开或定位已下载的本地文件（严格校验路径属于当前下载目录或本次下载记录，杜绝越权打开任意系统文件）。
async fn open_local_path(
    _auth: Authed,
    State(state): State<AppState>,
    Json(body): Json<OpenLocalBody>,
) -> Response {
    let raw = body.path.unwrap_or_default();
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return json_err(StatusCode::BAD_REQUEST, "缺少有效的本地文件路径");
    }
    let target = PathBuf::from(trimmed);
    let canon = match std::fs::canonicalize(&target) {
        Ok(p) => p,
        Err(_) => return json_err(StatusCode::NOT_FOUND, "本地文件不存在或已被移动"),
    };
    let dl_dir = effective_download_dir(&lock(&state.settings).get().download_dir);
    let allowed = {
        let recorded = lock(&state.downloaded_files);
        is_allowed_local_open_path(&canon, &dl_dir, &recorded)
    };
    if !allowed {
        return json_err(StatusCode::FORBIDDEN, "仅允许打开或定位下载目录中的已下载文件");
    }
    let reveal = body.reveal.unwrap_or(false);
    match open_path_in_os(&canon, reveal) {
        Ok(()) => json_ok(json!(true)),
        Err(err) => json_err(StatusCode::BAD_REQUEST, err),
    }
}

/// 打开当前配置的下载存放目录。
async fn open_download_dir(_auth: Authed, State(state): State<AppState>) -> Response {
    let dl_dir = effective_download_dir(&lock(&state.settings).get().download_dir);
    if let Err(err) = std::fs::create_dir_all(&dl_dir) {
        return json_err(StatusCode::BAD_REQUEST, format!("无法访问下载目录: {err}"));
    }
    let canon = std::fs::canonicalize(&dl_dir).unwrap_or(dl_dir);
    match open_path_in_os(&canon, false) {
        Ok(()) => json_ok(json!(true)),
        Err(err) => json_err(StatusCode::BAD_REQUEST, err),
    }
}

fn open_path_in_os(path: &Path, reveal: bool) -> Result<(), String> {
    let clean = strip_windows_verbatim(path);
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        if clean.contains('"') {
            return Err("本地路径包含非法引号字符".into());
        }
        let mut cmd = std::process::Command::new("explorer.exe");
        if reveal {
            // Windows explorer.exe 要求引号位于 /select, 之后，使用 raw_arg 避免含空格路径定位失败
            cmd.raw_arg(format!("/select,\"{clean}\""));
        } else {
            cmd.arg(&clean);
        }
        cmd.spawn().map_err(|err| format!("无法调用系统资源管理器: {err}"))?;
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        let mut cmd = std::process::Command::new("open");
        if reveal {
            cmd.arg("-R");
        }
        cmd.arg(&clean);
        cmd.spawn().map_err(|err| format!("无法打开本地路径: {err}"))?;
        Ok(())
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let target_arg = if reveal {
            path.parent().map(|p| p.to_string_lossy().to_string()).unwrap_or(clean)
        } else {
            clean
        };
        std::process::Command::new("xdg-open")
            .arg(target_arg)
            .spawn()
            .map_err(|err| format!("无法打开本地路径: {err}"))?;
        Ok(())
    }
}

async fn write_cursor_mcp(_auth: Authed, State(state): State<AppState>, Json(body): Json<CursorWriteBody>) -> Response {
    if body.confirm != Some(true) {
        return json_err(StatusCode::BAD_REQUEST, "需要确认后才会写入 MCP 配置");
    }
    let port = state.port.load(Ordering::Relaxed);
    let url = format!("http://127.0.0.1:{port}/mcp");
    let synced = sync_detected_mcp_clients(&url, &state.token);
    let path = match cursor_user_mcp_path() {
        Ok(path) => path,
        Err(message) => return json_err(StatusCode::BAD_REQUEST, message),
    };
    match write_cursor_mcp_file(&path, &url, &state.token) {
        Ok(action) => json_ok(json!({
            "action": action.as_str(),
            "path": path.display().to_string(),
            "synced": synced
        })),
        Err(message) => json_err(StatusCode::BAD_REQUEST, message),
    }
}

async fn sync_all_mcp(_auth: Authed, State(state): State<AppState>) -> Response {
    let port = state.port.load(Ordering::Relaxed);
    let url = format!("http://127.0.0.1:{port}/mcp");
    let synced = sync_detected_mcp_clients(&url, &state.token);
    json_ok(json!({ "synced": synced }))
}

/// 获取当前应用版本与最近一次自动更新检查/下载状态。
async fn get_update_status(_auth: Authed, State(state): State<AppState>) -> Response {
    let ignored = lock(&state.settings).get().ignored_update_version.clone();
    json_ok(json!(state.updater.snapshot(&ignored)))
}

/// 主动向 GitHub Releases 检查是否存在新版本，并将结果同步至内存快照。
async fn check_update(_auth: Authed, State(state): State<AppState>) -> Response {
    let ignored = lock(&state.settings).get().ignored_update_version.clone();
    let updater = state.updater.clone();
    match block(move || updater.check_latest(&ignored)).await {
        Ok(snapshot) => {
            state.hub.broadcast(json!({ "type": "update:state", "state": snapshot }));
            json_ok(json!(snapshot))
        }
        Err(err) => json_err(StatusCode::BAD_GATEWAY, err),
    }
}

#[derive(Debug, Deserialize)]
struct IgnoreUpdateBody {
    version: Option<String>,
}

/// 忽略指定更新版本（持久化到 settings.json，继续使用当前版本直至更高版本发布）。
async fn ignore_update(
    _auth: Authed,
    State(state): State<AppState>,
    Json(body): Json<IgnoreUpdateBody>,
) -> Response {
    let raw = body.version.unwrap_or_default();
    let clean = normalize_version(&raw);
    if clean.is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "请提供要忽略的版本号");
    }
    let patch = json!({ "ignoredUpdateVersion": clean });
    if let Err(err) = lock(&state.settings).apply_patch(&patch) {
        return json_err(StatusCode::BAD_REQUEST, err.to_string());
    }
    let snapshot = state.updater.mark_ignored(&clean);
    state.hub.broadcast(json!({ "type": "update:state", "state": snapshot }));
    json_ok(json!(snapshot))
}

/// 启动后台安装包下载、完整性校验与 Windows 脱离进程树静默安装重启。
async fn install_update(_auth: Authed, State(state): State<AppState>) -> Response {
    let job = match state.updater.begin_install() {
        Ok(job) => job,
        Err(err) => return json_err(StatusCode::BAD_REQUEST, err),
    };
    let initial = job.snapshot.clone();
    state.hub.broadcast(json!({ "type": "update:state", "state": initial }));
    let bg_state = state.clone();
    if let Err(err) = std::thread::Builder::new()
        .name("tianshell-updater".into())
        .spawn(move || run_update_install_worker(bg_state, job))
    {
        let msg = format!("无法启动更新下载线程: {err}");
        let snap = state.updater.transition("error", Some(msg.clone()), true);
        state.hub.broadcast(json!({ "type": "update:state", "state": snap }));
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, msg);
    }
    json_ok(json!(initial))
}

fn run_update_install_worker(state: AppState, job: crate::updater::InstallJob) {
    let outcome = download_and_verify_installer(
        &job,
        |downloaded, speed_bps| {
            let snap = state.updater.update_progress(downloaded, speed_bps);
            state.hub.broadcast(json!({ "type": "update:state", "state": snap }));
        },
        || {
            let snap = state.updater.transition("verifying", None, false);
            state.hub.broadcast(json!({ "type": "update:state", "state": snap }));
        },
    );
    match outcome {
        Ok(installer_path) => {
            if let Err(err) = launch_detached_silent_installer(&installer_path) {
                let snap = state.updater.transition("error", Some(err), true);
                state.hub.broadcast(json!({ "type": "update:state", "state": snap }));
                return;
            }
            let snap = state.updater.transition("installing", None, true);
            state.hub.broadcast(json!({ "type": "update:state", "state": snap }));
            // 留出时间让 WebSocket 将「正在安装并重启」状态送达前端，再优雅释放端口与会话退出
            std::thread::sleep(Duration::from_millis(450));
            state.stopping.store(true, Ordering::Relaxed);
            state.hub.close_all();
            state.tunnels.stop_all();
            if let Err(err) = remove_runtime(&state.data_dir, state.instance_id) {
                eprintln!("更新前未能清理运行记录，请检查数据目录权限。{err}");
            }
            std::process::exit(0);
        }
        Err(DownloadErr::Cancelled) => {
            let snap = state.updater.transition("available", None, true);
            state.hub.broadcast(json!({ "type": "update:state", "state": snap }));
        }
        Err(DownloadErr::Failed(err)) => {
            let snap = state.updater.transition("error", Some(err), true);
            state.hub.broadcast(json!({ "type": "update:state", "state": snap }));
        }
    }
}

/// 取消正在进行的更新包下载。
async fn cancel_update(_auth: Authed, State(state): State<AppState>) -> Response {
    let cancelled = state.updater.cancel_install();
    json_ok(json!({ "cancelled": cancelled }))
}

fn render_index(token: &str) -> String {
    let raw = read_ui("index.html");
    let css_version = ui_etag("renderer.css", read_ui("renderer.css").as_bytes());
    let js_version = ui_etag("renderer.js", read_ui("renderer.js").as_bytes());
    let versioned = raw
        .replace(
            "href=\"./renderer.css\"",
            &format!("href=\"./renderer.css?v={}\"", css_version.trim_matches('"')),
        )
        .replace(
            "src=\"./renderer.js\"",
            &format!("src=\"./renderer.js?v={}\"", js_version.trim_matches('"')),
        );
    let inject = format!(
        "<script>window.__TIANSHELL_TOKEN__={};</script>",
        serde_json::to_string(token).unwrap_or_else(|_| "\"\"".into())
    );
    match versioned.rfind("</head>") {
        Some(pos) => format!("{}{}{}", &versioned[..pos], inject, &versioned[pos..]),
        None => versioned,
    }
}

/// 未携带有效本地令牌访问首页时返回的极简本地解锁页（绝不含任何敏感令牌信息）。
fn render_unlock_page() -> &'static str {
    r#"<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>TianShell · 本地访问验证</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0f1117;color:#e5e7eb;font-family:system-ui,-apple-system,"Segoe UI",sans-serif}
  .card{width:min(420px,90vw);padding:28px;border-radius:14px;background:#171a23;border:1px solid rgba(255,255,255,.08);box-shadow:0 20px 50px rgba(0,0,0,.45)}
  h1{margin:0 0 8px;font-size:18px;font-weight:600}
  p{margin:0 0 18px;font-size:13px;line-height:1.6;color:#9ca3af}
  form{display:flex;gap:8px}
  input{flex:1;padding:10px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.14);background:#0f1117;color:#f3f4f6;font-size:13px;outline:none}
  input:focus{border-color:#3b82f6}
  button{padding:10px 16px;border:0;border-radius:8px;background:#3b82f6;color:#fff;font-size:13px;font-weight:500;cursor:pointer}
  button:hover{background:#2563eb}
  .tip{margin-top:14px;font-size:12px;color:#6b7280}
</style>
</head>
<body>
  <main class="card">
    <h1>TianShell 本地访问验证</h1>
    <p>为防止跨站与本地未授权访问，请粘贴本机访问令牌（可在数据目录 <code>runtime.json</code> 查看），或直接通过桌面托盘菜单「在浏览器中打开」免输进入。</p>
    <form method="GET" action="/">
      <input type="password" name="token" placeholder="粘贴本地访问令牌..." autocomplete="off" required />
      <button type="submit">解锁进入</button>
    </form>
    <div class="tip">HTTP 401 · 仅允许本机回环地址访问</div>
  </main>
</body>
</html>"#
}

/// 仅在显式配置 `TIANSHELL_UI` 时才从磁盘覆盖前端静态资源，避免在含 `dist/` 的业务目录启动时被劫持。
fn ui_override_dir(env_value: Option<&str>) -> Option<PathBuf> {
    env_value
        .map(str::trim)
        .filter(|dir| !dir.is_empty())
        .map(PathBuf::from)
}

fn ui_override() -> &'static Option<PathBuf> {
    static OVERRIDE: std::sync::OnceLock<Option<PathBuf>> = std::sync::OnceLock::new();
    OVERRIDE.get_or_init(|| ui_override_dir(std::env::var("TIANSHELL_UI").ok().as_deref()))
}

fn ui_etag(name: &str, body: &[u8]) -> String {
    static SCRIPT: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    static STYLE: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    static ICON: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    static SVG: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    let hash = || {
        // FNV-1a：对内容做稳定短摘要，不需要额外依赖，也不会随进程重启变化。
        let mut value: u64 = 0xcbf29ce484222325;
        for &byte in body {
            value ^= u64::from(byte);
            value = value.wrapping_mul(0x100000001b3);
        }
        format!("\"{value:016x}\"")
    };
    if ui_override().is_some() {
        return hash();
    }
    match name {
        "renderer.js" => SCRIPT.get_or_init(hash).clone(),
        "renderer.css" => STYLE.get_or_init(hash).clone(),
        "favicon.ico" => ICON.get_or_init(hash).clone(),
        "favicon.svg" => SVG.get_or_init(hash).clone(),
        _ => hash(),
    }
}

fn read_ui(name: &str) -> std::borrow::Cow<'static, str> {
    if let Some(dir) = ui_override() {
        if let Ok(text) = std::fs::read_to_string(dir.join(name)) {
            if !text.is_empty() {
                return text.into();
            }
        }
    }
    match name {
        "index.html" => include_str!("../../ui/index.html").into(),
        "renderer.js" => include_str!("../../ui/renderer.js").into(),
        "renderer.css" => include_str!("../../ui/renderer.css").into(),
        "favicon.svg" => include_str!("../../ui/favicon.svg").into(),
        _ => "".into(),
    }
}

fn read_ui_bytes(name: &str) -> Bytes {
    if let Some(dir) = ui_override() {
        if let Ok(bytes) = std::fs::read(dir.join(name)) {
            if !bytes.is_empty() {
                return bytes.into();
            }
        }
    }
    match name {
        "favicon.ico" => Bytes::from_static(include_bytes!("../../ui/favicon.ico")),
        _ => Bytes::new(),
    }
}

fn base_name(path: &str) -> String {
    path.rsplit('/').next().filter(|item| !item.is_empty()).unwrap_or("download.bin").to_string()
}

fn encode_filename(name: &str) -> String {
    let mut out = String::new();
    for byte in name.as_bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'.' | b'-' | b'_') {
            out.push(*byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

struct PortChoice {
    port: u16,
    /// 仅未显式指定端口/环境变量时允许在默认端口不可用时改用系统分配的可用端口。
    allow_fallback: bool,
}

/// 只有未指定端口时才使用默认值，错误配置不能静默启动在另一端口。
fn chosen_port(explicit: Option<u16>) -> Result<PortChoice, String> {
    if let Some(port) = explicit {
        return Ok(PortChoice { port, allow_fallback: false });
    }
    const DEFAULT_PORT: u16 = 53921;
    match std::env::var("TIANSHELL_PORT") {
        Err(std::env::VarError::NotPresent) => Ok(PortChoice { port: DEFAULT_PORT, allow_fallback: true }),
        value => value.ok().and_then(|v| v.trim().parse().ok())
            .map(|port| PortChoice { port, allow_fallback: false })
            .ok_or_else(|| "TIANSHELL_PORT 无效，请填写 0 到 65535 的数字或移除该配置。".into()),
    }
}

/// 绑定工作台监听端口。Windows 上 Hyper-V/WSL 等会动态保留大段端口，默认端口落入保留区间时
/// bind 会返回 WSAEACCES（PermissionDenied）而非 AddrInUse；此时为默认端口自动改用系统分配的
/// 可用端口，避免用户什么都没做却启动失败。AddrInUse 说明已有进程占用，仍应报错而不是静默
/// 启动第二实例；显式 --port / TIANSHELL_PORT 也始终严格报错。
fn should_fallback_port(err: &std::io::Error, allow_fallback: bool) -> bool {
    allow_fallback && err.kind() == std::io::ErrorKind::PermissionDenied
}

async fn bind_workbench_listener(port: u16, allow_fallback: bool) -> Result<tokio::net::TcpListener, String> {
    match tokio::net::TcpListener::bind(("127.0.0.1", port)).await {
        Ok(listener) => Ok(listener),
        Err(err) if should_fallback_port(&err, allow_fallback) => {
            match tokio::net::TcpListener::bind(("127.0.0.1", 0)).await {
                Ok(listener) => {
                    let fallback_port = listener.local_addr().map(|addr| addr.port()).unwrap_or(0);
                    eprintln!(
                        "[tianshell] 默认端口 127.0.0.1:{port} 不可用（{err}），已自动改用 127.0.0.1:{fallback_port}"
                    );
                    Ok(listener)
                }
                Err(fallback_err) => Err(format!(
                    "无法在 127.0.0.1:{port} 启动工作台: {err}；自动改用可用端口也失败: {fallback_err}。如果已经有一个 TianShell 在运行，打开数据目录里的 runtime.json。"
                )),
            }
        }
        Err(err) => Err(format!(
            "无法在 127.0.0.1:{port} 启动工作台: {err}。如果已经有一个 TianShell 在运行，打开数据目录里的 runtime.json。"
        )),
    }
}

fn load_token(dir: &Path) -> std::io::Result<String> {
    if let Ok(value) = std::env::var("TIANSHELL_TOKEN") {
        let token = value.trim();
        if !token.is_empty() {
            return Ok(token.to_string());
        }
    }
    let path = dir.join("mcp.token");
    let _guard = crate::snapshot::exclusive(&path)?;
    if path.try_exists()? {
        let existing = std::fs::read_to_string(&path)?;
        let token = existing.trim();
        if !token.is_empty() {
            return Ok(token.to_string());
        }
    }
    let mut bytes = [0u8; 24];
    rand::thread_rng().fill_bytes(&mut bytes);
    let token = hex_encode(&bytes);
    crate::util::write_private_atomic(&path, token.as_bytes())?;
    Ok(token)
}

fn default_snippets() -> Vec<Value> {
    vec![
        json!({"name": "系统负载与运行时间", "category": "诊断", "command": "uptime && free -h"}),
        json!({"name": "监听端口检查", "category": "网络", "command": "ss -tulnp"}),
        json!({"name": "磁盘空间占用", "category": "磁盘", "command": "df -hT"}),
        json!({"name": "内存占用 Top10", "category": "进程", "command": "ps aux --sort=-%mem | head -n 11"}),
    ]
}

fn launch_browser(url: &str) {
    #[cfg(target_os = "windows")]
    let _ = std::process::Command::new("cmd").args(["/c", "start", "", url]).spawn();
    #[cfg(target_os = "macos")]
    let _ = std::process::Command::new("open").arg(url).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let _ = std::process::Command::new("xdg-open").arg(url).spawn();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_permission_denied_errors_trigger_default_port_fallback() {
        let denied = std::io::Error::from(std::io::ErrorKind::PermissionDenied);
        let in_use = std::io::Error::from(std::io::ErrorKind::AddrInUse);
        assert!(should_fallback_port(&denied, true));
        assert!(!should_fallback_port(&in_use, true));
        assert!(!should_fallback_port(&denied, false));
    }

    #[tokio::test]
    async fn occupied_port_fails_instead_of_starting_second_instance() {
        let occupied = tokio::net::TcpListener::bind(("127.0.0.1", 0)).await.unwrap();
        let busy_port = occupied.local_addr().unwrap().port();

        let err = bind_workbench_listener(busy_port, true)
            .await
            .expect_err("occupied port must not silently fall back and start a second instance");
        assert!(err.contains(&format!("127.0.0.1:{busy_port}")), "unexpected error: {err}");
    }

    #[tokio::test]
    async fn channel_reader_streams_multi_chunks_and_propagates_errors() {
        let (tx, rx) = tokio::sync::mpsc::channel::<Result<Bytes, std::io::Error>>(4);
        tx.send(Ok(Bytes::from_static(b"hello-"))).await.unwrap();
        tx.send(Ok(Bytes::new())).await.unwrap();
        tx.send(Ok(Bytes::from_static(b"streaming-world"))).await.unwrap();
        drop(tx);

        let collected = tokio::task::spawn_blocking(move || {
            let mut reader = ChannelReader::new(rx);
            let mut buf = [0u8; 4];
            let mut out = Vec::new();
            loop {
                let n = reader.read(&mut buf).unwrap();
                if n == 0 {
                    break;
                }
                out.extend_from_slice(&buf[..n]);
            }
            out
        })
        .await
        .unwrap();
        assert_eq!(collected, b"hello-streaming-world");

        let (err_tx, err_rx) = tokio::sync::mpsc::channel::<Result<Bytes, std::io::Error>>(4);
        err_tx.send(Ok(Bytes::from_static(b"part1-"))).await.unwrap();
        err_tx.send(Ok(Bytes::from_static(b"part2"))).await.unwrap();
        err_tx
            .send(Err(std::io::Error::new(ErrorKind::BrokenPipe, "client aborted")))
            .await
            .unwrap();
        drop(err_tx);
        let (first_batch, second_err) = tokio::task::spawn_blocking(move || {
            let mut reader = ChannelReader::new(err_rx);
            let mut buf = [0u8; 64];
            let n = reader.read(&mut buf).unwrap();
            let first = buf[..n].to_vec();
            let err = reader.read(&mut buf).unwrap_err();
            (first, err)
        })
        .await
        .unwrap();
        // 已入队的多个小分片应在单次 read 中聚合返回，同时尾随错误在下次 read 中完整上报
        assert_eq!(first_batch, b"part1-part2");
        assert_eq!(second_err.kind(), ErrorKind::BrokenPipe);
    }

    #[test]
    fn embedded_assets_do_not_allocate_per_request() {
        let a = read_ui("renderer.js");
        let b = read_ui("renderer.js");
        assert_eq!(a.as_ptr(), b.as_ptr());
    }

    #[test]
    fn terminal_binary_frame_encodes_session_and_length() {
        let mut buf = Vec::new();
        append_term_frame(&mut buf, "abc", b"hi");
        assert_eq!(buf, [1, 3, b'a', b'b', b'c', 0, 0, 0, 2, b'h', b'i']);
        append_term_frame(&mut buf, "abc", b"!");
        assert_eq!(buf.len(), 11 + 2 + 3 + 4 + 1);
    }

    #[test]
    fn static_etag_changes_with_content() {
        let first = ui_etag("test", b"alpha");
        assert_eq!(first, ui_etag("test", b"alpha"));
        assert_ne!(first, ui_etag("test", b"beta"));
        assert!(first.starts_with('"') && first.ends_with('"'));
        let mut headers = HeaderMap::new();
        headers.insert(axum::http::header::IF_NONE_MATCH, first.parse().unwrap());
        assert!(ui_etag_matches(&headers, &first));
        headers.insert(axum::http::header::IF_NONE_MATCH, format!("W/{first}").parse().unwrap());
        assert!(ui_etag_matches(&headers, &first));
        headers.insert(axum::http::header::IF_NONE_MATCH, "\"other\"".parse().unwrap());
        assert!(!ui_etag_matches(&headers, &first));
        headers.insert(axum::http::header::IF_NONE_MATCH, "*".parse().unwrap());
        assert!(ui_etag_matches(&headers, &first));
    }

    #[test]
    fn accept_encoding_parses_q_values_and_wildcard() {
        let mut headers = HeaderMap::new();
        headers.insert(axum::http::header::ACCEPT_ENCODING, "gzip, br;q=0.8".parse().unwrap());
        assert!(accepts_encoding(&headers, "br"));
        assert!(accepts_encoding(&headers, "gzip"));
        assert!(!accepts_encoding(&headers, "deflate"));
        headers.insert(axum::http::header::ACCEPT_ENCODING, "br;q=0, gzip;q=0.5".parse().unwrap());
        assert!(!accepts_encoding(&headers, "br"));
        assert!(accepts_encoding(&headers, "gzip"));
        headers.insert(axum::http::header::ACCEPT_ENCODING, "*;q=0.5".parse().unwrap());
        assert!(accepts_encoding(&headers, "gzip"));
    }

    #[tokio::test]
    async fn compressed_ui_assets_are_negotiated_and_revalidated() {
        let raw_js = read_ui("renderer.js").len();
        let raw_css = read_ui("renderer.css").len();
        assert!(ui_compressed("renderer.js", "br").is_some_and(|b| b.len() < raw_js / 2));
        assert!(ui_compressed("renderer.css", "gzip").is_some_and(|b| b.len() < raw_css / 2));

        let mut headers = HeaderMap::new();
        headers.insert(axum::http::header::ACCEPT_ENCODING, "gzip, br;q=0.8".parse().unwrap());
        let resp = ui_asset_response(&headers, "renderer.js", "application/javascript; charset=utf-8");
        assert_eq!(resp.headers().get(axum::http::header::CONTENT_ENCODING).unwrap(), "br");
        assert_eq!(resp.headers().get(axum::http::header::VARY).unwrap(), "Accept-Encoding");
        assert!(resp.headers().get(axum::http::header::CACHE_CONTROL).unwrap().to_str().unwrap().contains("immutable"));
        let etag = resp.headers().get(axum::http::header::ETAG).unwrap().to_str().unwrap().to_string();
        let body = axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        assert!(body.len() < raw_js / 2);

        let mut gzip_headers = HeaderMap::new();
        gzip_headers.insert(axum::http::header::ACCEPT_ENCODING, "gzip".parse().unwrap());
        let gzip_resp = ui_asset_response(&gzip_headers, "renderer.js", "application/javascript; charset=utf-8");
        assert_eq!(gzip_resp.headers().get(axum::http::header::CONTENT_ENCODING).unwrap(), "gzip");
        assert_ne!(gzip_resp.headers().get(axum::http::header::ETAG).unwrap().to_str().unwrap(), etag);

        let mut cached_headers = HeaderMap::new();
        cached_headers.insert(axum::http::header::ACCEPT_ENCODING, "br".parse().unwrap());
        cached_headers.insert(axum::http::header::IF_NONE_MATCH, etag.parse().unwrap());
        let cached = ui_asset_response(&cached_headers, "renderer.js", "application/javascript; charset=utf-8");
        assert_eq!(cached.status(), StatusCode::NOT_MODIFIED);
        assert_eq!(cached.headers().get(axum::http::header::VARY).unwrap(), "Accept-Encoding");

        let identity = ui_asset_response(&HeaderMap::new(), "renderer.js", "application/javascript; charset=utf-8");
        assert!(identity.headers().get(axum::http::header::CONTENT_ENCODING).is_none());
    }

    #[test]
    fn index_versions_renderer_asset_urls() {
        let html = render_index("token-value");
        assert!(html.contains("renderer.js?v="));
        assert!(html.contains("renderer.css?v="));
        assert!(html.contains("window.__TIANSHELL_TOKEN__"));
    }

    #[test]
    fn ui_override_dir_only_uses_explicit_env() {
        assert!(ui_override_dir(None).is_none());
        assert!(ui_override_dir(Some("   ")).is_none());
        assert_eq!(
            ui_override_dir(Some(" /tmp/custom-ui ")),
            Some(PathBuf::from("/tmp/custom-ui"))
        );
    }

    #[tokio::test]
    async fn abort_download_stream_emits_interrupted_error() {
        let (tx, mut rx) = tokio::sync::mpsc::channel::<Result<Bytes, std::io::Error>>(2);
        abort_download_stream(&tx, "用户已取消下载");
        let item = rx.recv().await.expect("must emit an error chunk rather than silent EOF");
        let err = item.expect_err("cancelled download must yield Err");
        assert_eq!(err.kind(), ErrorKind::Interrupted);
    }

    #[test]
    fn shared_token_cannot_enable_or_modify_granted_hosts() {
        assert!(needs_desktop(&json!({"allowCredentialRead":true}), false));
        assert!(needs_desktop(&json!({}), true));
        assert!(!needs_desktop(&json!({"allowCredentialRead":false}), false));
        let mut headers = HeaderMap::new();
        headers.insert("x-tianshell-token", "shared".parse().unwrap());
        assert!(!token_matches(&headers, None, "desktop"));
        headers.insert("authorization", "Bearer desktop".parse().unwrap());
        assert!(token_matches(&headers, None, "desktop"));
        assert!(token_matches(&headers, None, "shared"));
    }

    #[test]
    fn unlock_page_contains_token_form_without_leaking_secret() {
        let html = render_unlock_page();
        assert!(html.contains("<form"));
        assert!(html.contains("name=\"token\""));
        assert!(!html.contains("__TIANSHELL_TOKEN__"));
    }

    #[test]
    fn format_ephemeral_tunnel_marks_ephemeral_and_local_mode() {
        let info = crate::tunnel::EphemeralTunnelInfo {
            id: "eph-123".into(),
            host_id: "h1".into(),
            alias: "prod-db".into(),
            local_host: "127.0.0.1".into(),
            local_port: 54321,
            remote_host: "127.0.0.1".into(),
            remote_port: 5432,
            active: true,
            connections: 2,
            created_at: "2026-12-07T00:00:00Z".into(),
        };
        let row = format_ephemeral_tunnel(&info);
        assert_eq!(row["id"], "eph-123");
        assert_eq!(row["ephemeral"], true);
        assert_eq!(row["mode"], "local");
        assert_eq!(row["localPort"], 54321);
        assert_eq!(row["connections"], 2);
    }
}
