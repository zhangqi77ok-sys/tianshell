use std::collections::HashMap;
use std::io::{BufRead, Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::time::Duration;
use axum::body::Bytes;
use axum::extract::{Query, State};
use axum::http::{HeaderMap, HeaderValue, StatusCode};
use axum::response::sse::{Event, KeepAlive, Sse};
use axum::response::{IntoResponse, Response};
use axum::Json;
use futures_util::stream;
use serde::Deserialize;
use serde_json::Value;
use tokio::sync::mpsc;
use tokio_stream::wrappers::ReceiverStream;
use uuid::Uuid;
use crate::auth::{authorize, origin_ok, AuthError};
use crate::mcp::JsonRpcRequest;
use crate::paths::resolve_data_dir;
use crate::runtime::read_runtime;
use crate::state::{lock, AppState};

#[derive(Debug, Deserialize, Default)]
pub struct TokenQuery {
    pub token: Option<String>,
    #[serde(rename = "sessionId")]
    pub session_id: Option<String>,
}

const MAX_MCP_SESSIONS: usize = 256;
const STDIO_READ_TIMEOUT_SECS: u64 = 180;

enum DispatchOutcome {
    Reply(Value, Option<String>),
    Accepted(Option<String>),
    SessionNotFound(Value),
}

async fn handle_mcp_batch(state: &AppState, items: &[Value], mut session_id: Option<String>) -> Response {
    let mut responses = Vec::new();
    for item in items {
        match dispatch_one(state, item.clone(), session_id.clone()).await {
            DispatchOutcome::SessionNotFound(err_body) => {
                return (StatusCode::NOT_FOUND, Json(err_body)).into_response();
            }
            DispatchOutcome::Reply(resp, next_session) => {
                if next_session.is_some() {
                    session_id = next_session;
                }
                responses.push(resp);
            }
            DispatchOutcome::Accepted(next_session) => {
                if next_session.is_some() {
                    session_id = next_session;
                }
            }
        }
    }
    if responses.is_empty() {
        return with_session(StatusCode::ACCEPTED.into_response(), session_id.as_deref());
    }
    with_session(Json(Value::Array(responses)).into_response(), session_id.as_deref())
}

pub async fn post_mcp(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<TokenQuery>,
    body: Bytes,
) -> Response {
    if let Err(err) = gate(&state, &headers, query.token.as_deref()) {
        return err;
    }
    let parsed: Value = match serde_json::from_slice(&body) {
        Ok(value) => value,
        Err(err) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(serde_json::json!({
                    "jsonrpc": "2.0",
                    "id": null,
                    "error": {"code": -32700, "message": format!("无法解析 JSON-RPC: {err}")}
                })),
            )
                .into_response();
        }
    };
    if let Some(items) = parsed.as_array() {
        return handle_mcp_batch(&state, items, session_header(&headers)).await;
    }
    match dispatch_one(&state, parsed, session_header(&headers)).await {
        DispatchOutcome::SessionNotFound(err_body) => (StatusCode::NOT_FOUND, Json(err_body)).into_response(),
        DispatchOutcome::Reply(body, session_id) => with_session(Json(body).into_response(), session_id.as_deref()),
        DispatchOutcome::Accepted(session_id) => with_session(StatusCode::ACCEPTED.into_response(), session_id.as_deref()),
    }
}

pub async fn get_mcp(State(state): State<AppState>, headers: HeaderMap, Query(query): Query<TokenQuery>) -> Response {
    if let Err(err) = gate(&state, &headers, query.token.as_deref()) {
        return err;
    }
    let events = stream::unfold(0u32, |count| async move {
        if count > 0 {
            tokio::time::sleep(Duration::from_secs(15)).await;
        }
        Some((Ok::<_, std::convert::Infallible>(Event::default().comment("tianshell")), count + 1))
    });
    Sse::new(events).keep_alive(KeepAlive::default()).into_response()
}

pub async fn delete_mcp(State(state): State<AppState>, headers: HeaderMap, Query(query): Query<TokenQuery>) -> Response {
    if let Err(err) = gate(&state, &headers, query.token.as_deref()) {
        return err;
    }
    if let Some(session_id) = session_header(&headers) {
        lock(&state.mcp_sessions).retain(|id| id != &session_id);
    }
    StatusCode::NO_CONTENT.into_response()
}

pub async fn options_mcp(headers: HeaderMap) -> Response {
    let mut response = StatusCode::NO_CONTENT.into_response();
    let header = response.headers_mut();
    header.insert("access-control-allow-methods", HeaderValue::from_static("GET, POST, DELETE, OPTIONS"));
    header.insert(
        "access-control-allow-headers",
        HeaderValue::from_static("authorization, content-type, accept, mcp-session-id, mcp-protocol-version, x-tianshell-token"),
    );
    if origin_ok(&headers) {
        if let Some(origin) = headers.get(axum::http::header::ORIGIN) {
            if let Ok(value) = HeaderValue::from_bytes(origin.as_bytes()) {
                header.insert("access-control-allow-origin", value);
            }
        }
    }
    response
}

pub async fn get_sse(State(state): State<AppState>, headers: HeaderMap, Query(query): Query<TokenQuery>) -> Response {
    if let Err(err) = gate(&state, &headers, query.token.as_deref()) {
        return err;
    }
    let id = Uuid::new_v4().to_string();
    const MAX_PENDING_RESPONSES: usize = 32;
    let (inbound, mut inbound_rx) = mpsc::channel(MAX_PENDING_RESPONSES);
    state.sse.insert(id.clone(), inbound);
    let (outbound, outbound_rx) = mpsc::channel::<Result<Event, std::convert::Infallible>>(32);
    let endpoint = format!("/message?sessionId={id}");
    let sse = state.sse.clone();
    let remove_id = id.clone();
    tokio::spawn(async move {
        let hello = Event::default().event("endpoint").data(endpoint);
        if outbound.send(Ok(hello)).await.is_err() {
            sse.remove(&remove_id);
            return;
        }
        loop {
            let message = tokio::select! {
                _ = outbound.closed() => break,
                Some(message) = inbound_rx.recv() => message,
                else => break,
            };
            let event = Event::default().event("message").data(message);
            if outbound.send(Ok(event)).await.is_err() {
                break;
            }
        }
        sse.remove(&remove_id);
    });
    Sse::new(ReceiverStream::new(outbound_rx)).keep_alive(KeepAlive::default()).into_response()
}

pub async fn post_message(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(query): Query<TokenQuery>,
    body: Bytes,
) -> Response {
    if let Err(err) = gate(&state, &headers, query.token.as_deref()) {
        return err;
    }
    let Some(session_id) = query.session_id else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let Ok(request) = serde_json::from_slice::<JsonRpcRequest>(&body) else {
        return StatusCode::BAD_REQUEST.into_response();
    };
    let mcp = state.mcp.clone();
    // 先预留响应位置再执行，断开的旧客户端不能留下无人接收的任务。
    let Some(sender) = state.sse.sender(&session_id) else {
        return (StatusCode::NOT_FOUND, "事件流已关闭，请重新连接后再提交。").into_response();
    };
    let Ok(permit) = sender.try_reserve_owned() else {
        return (StatusCode::TOO_MANY_REQUESTS, "待接收的响应过多，请先读取已有响应再提交。").into_response();
    };
    // 旧版 SSE 规范要求 POST /message 立即返 202 Accepted，在后台完成工具调用后推入 SSE 通道。
    tokio::spawn(async move {
        let id = request.id.clone();
        match tokio::task::spawn_blocking(move || mcp.handle_request(request)).await {
            Ok(Some(response)) => { permit.send(response.to_string()); }
            Ok(None) => {}
            Err(err) => {
                eprintln!("工作台请求中断，请检查任务状态。{err}");
                permit.send(serde_json::json!({"jsonrpc":"2.0", "id":id,
                    "error":{"code":-32603,"message":"处理请求时发生异常，请核对执行状态。"}}).to_string());
            }
        }
    });
    StatusCode::ACCEPTED.into_response()
}

fn jsonrpc_bridge_error(line: &str, code: i32, message: &str) -> String {
    let id = serde_json::from_str::<Value>(line)
        .ok()
        .and_then(|v| v.get("id").cloned())
        .unwrap_or(Value::Null);
    serde_json::json!({
        "jsonrpc": "2.0",
        "id": id,
        "error": {"code": code, "message": message}
    })
    .to_string()
}

fn post_with_hot_reload(
    data_dir: &std::path::Path,
    info: &mut crate::runtime::RuntimeInfo,
    mcp_session: &mut Option<String>,
    payload: &str,
) -> Result<(u16, HashMap<String, String>, String), String> {
    match http_post(&info.mcp_url, &info.token, mcp_session.as_deref(), payload) {
        // 只有工作台明确表示会话失效，才能确认请求尚未分派。
        Ok((404, _, ref body)) if mcp_session.is_some()
            && serde_json::from_str::<Value>(body).ok().and_then(|v| v["error"]["code"].as_i64()) == Some(-32001) => {
            if let Some(fresh) = read_runtime(data_dir) {
                *info = fresh;
            }
            *mcp_session = None;
            http_post(&info.mcp_url, &info.token, None, payload)
        }
        Err(err) => {
            // 只为后续新请求刷新地址，不能重放执行结果未知的请求。
            if let Some(fresh) = read_runtime(data_dir) {
                *info = fresh;
                *mcp_session = None;
            }
            Err(format!("工作台连接中断，执行结果未确认，请先核对状态再决定是否重试。{err}"))
        }
        other => other,
    }
}

pub fn run_stdio_attach() -> Result<(), Box<dyn std::error::Error>> {
    let data_dir = resolve_data_dir();
    let mut info = read_runtime(&data_dir).ok_or(
        "TianShell 工作台没有在运行。请先启动 TianShell 桌面端或执行 `tianshell serve`，MCP 会随工作台自动启动。",
    )?;
    let stdin = std::io::stdin();
    let mut stdout = std::io::stdout();
    let mut mcp_session = None;
    for line in stdin.lock().lines() {
        let line = line?;
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let outcome = post_with_hot_reload(&data_dir, &mut info, &mut mcp_session, trimmed);
        match outcome {
            Ok((status, headers, body)) => {
                if let Some(session_id) = headers.get("mcp-session-id") {
                    mcp_session = Some(session_id.clone());
                }
                if status == 202 || body.trim().is_empty() {
                    continue;
                }
                if (200..300).contains(&status) || body.trim_start().starts_with('{') {
                    writeln!(stdout, "{}", body.trim())?;
                } else {
                    writeln!(stdout, "{}", jsonrpc_bridge_error(trimmed, -32000, &format!("工作台返回 HTTP {status}: {}", body.trim())))?;
                }
                stdout.flush()?;
            }
            Err(err) => {
                writeln!(stdout, "{}", jsonrpc_bridge_error(trimmed, -32000, &format!("连接 TianShell 工作台失败: {err}")))?;
                stdout.flush()?;
            }
        }
    }
    Ok(())
}

async fn dispatch_one(state: &AppState, value: Value, session_header: Option<String>) -> DispatchOutcome {
    let Ok(request) = serde_json::from_value::<JsonRpcRequest>(value) else {
        return DispatchOutcome::Reply(
            serde_json::json!({
                "jsonrpc": "2.0",
                "id": null,
                "error": {"code": -32600, "message": "无效的 JSON-RPC 请求"}
            }),
            session_header,
        );
    };
    let is_initialize = request.method == "initialize";
    if let Some(session_id) = &session_header {
        if !is_initialize && !lock(&state.mcp_sessions).contains(session_id) {
            return DispatchOutcome::SessionNotFound(serde_json::json!({
                "jsonrpc": "2.0",
                "id": request.id,
                "error": {"code": -32001, "message": "MCP 会话不存在或已结束，请重新 initialize"}
            }));
        }
    }
    if request.id.is_none() {
        let mcp = state.mcp.clone();
        let _ = tokio::task::spawn_blocking(move || mcp.handle_notification(&request)).await;
        return DispatchOutcome::Accepted(session_header);
    }
    let mcp = state.mcp.clone();
    let response = match tokio::task::spawn_blocking(move || mcp.handle_request(request)).await {
        Ok(response) => response,
        Err(err) => Some(serde_json::json!({
            "jsonrpc": "2.0",
            "id": null,
            "error": {"code": -32603, "message": format!("后台任务失败: {err}")}
        })),
    };
    if is_initialize {
        let session_id = Uuid::new_v4().to_string();
        let mut sessions = lock(&state.mcp_sessions);
        if sessions.len() >= MAX_MCP_SESSIONS {
            sessions.pop_front();
        }
        sessions.push_back(session_id.clone());
        return match response {
            Some(body) => DispatchOutcome::Reply(body, Some(session_id)),
            None => DispatchOutcome::Accepted(Some(session_id)),
        };
    }
    match response {
        Some(body) => DispatchOutcome::Reply(body, session_header),
        None => DispatchOutcome::Accepted(session_header),
    }
}

fn with_session(mut response: Response, session_id: Option<&str>) -> Response {
    if let Some(session_id) = session_id {
        if let Ok(value) = HeaderValue::from_str(session_id) {
            response.headers_mut().insert("mcp-session-id", value);
        }
    }
    response
}

fn session_header(headers: &HeaderMap) -> Option<String> {
    headers.get("mcp-session-id").and_then(|value| value.to_str().ok()).map(str::trim).filter(|s| !s.is_empty()).map(str::to_string)
}

fn gate(state: &AppState, headers: &HeaderMap, query_token: Option<&str>) -> Result<(), Response> {
    let synthetic = query_token.map(|value| format!("token={value}"));
    authorize(headers, synthetic.as_deref(), &state.token).map_err(auth_response)
}

fn auth_response(err: AuthError) -> Response {
    let status = StatusCode::from_u16(err.status_code()).unwrap_or(StatusCode::UNAUTHORIZED);
    (status, Json(serde_json::json!({"ok": false, "error": err.message()}))).into_response()
}

fn http_post(url: &str, token: &str, session: Option<&str>, body: &str) -> Result<(u16, HashMap<String, String>, String), String> {
    let (host, port, path) = parse_local_http(url)?;
    let addr = (host.as_str(), port)
        .to_socket_addrs()
        .map_err(|err| err.to_string())?
        .next()
        .ok_or_else(|| "无法解析本机 MCP 地址".to_string())?;
    let mut stream = TcpStream::connect_timeout(&addr, Duration::from_secs(10)).map_err(|err| err.to_string())?;
    stream.set_read_timeout(Some(Duration::from_secs(STDIO_READ_TIMEOUT_SECS))).ok();
    let mut request = format!(
        "POST {path} HTTP/1.1\r\nHost: {host}:{port}\r\nContent-Type: application/json\r\nAccept: application/json, text/event-stream\r\nAuthorization: Bearer {token}\r\nContent-Length: {}\r\nConnection: close\r\n",
        body.len()
    );
    if let Some(session) = session {
        request.push_str(&format!("Mcp-Session-Id: {session}\r\n"));
    }
    request.push_str("\r\n");
    request.push_str(body);
    stream.write_all(request.as_bytes()).map_err(|err| err.to_string())?;
    let mut raw = Vec::new();
    stream.read_to_end(&mut raw).map_err(|err| err.to_string())?;
    parse_http_response(&raw)
}

fn parse_local_http(url: &str) -> Result<(String, u16, String), String> {
    let rest = url.strip_prefix("http://").ok_or_else(|| "只支持 http://127.0.0.1 的 MCP 地址".to_string())?;
    let (authority, path) = match rest.split_once('/') {
        Some((authority, path)) => (authority, format!("/{path}")),
        None => (rest, "/".to_string()),
    };
    let (host, port) = match authority.rsplit_once(':') {
        Some((host, port)) => (host.to_string(), port.parse::<u16>().map_err(|_| "端口无效".to_string())?),
        None => (authority.to_string(), 80),
    };
    if host != "127.0.0.1" && !host.eq_ignore_ascii_case("localhost") && host != "[::1]" {
        return Err("MCP 附着只连接本机回环地址".into());
    }
    Ok((host, port, path))
}

fn parse_http_response(raw: &[u8]) -> Result<(u16, HashMap<String, String>, String), String> {
    let split = raw.windows(4).position(|window| window == b"\r\n\r\n").ok_or_else(|| "HTTP 响应不完整".to_string())?;
    let head = std::str::from_utf8(&raw[..split]).map_err(|_| "HTTP 头不是 UTF-8".to_string())?;
    let mut lines = head.split("\r\n");
    let status_line = lines.next().unwrap_or("");
    let status = status_line.split_whitespace().nth(1).and_then(|item| item.parse().ok()).unwrap_or(0);
    let mut headers = HashMap::new();
    for line in lines {
        if let Some((name, value)) = line.split_once(':') {
            headers.insert(name.trim().to_ascii_lowercase(), value.trim().to_string());
        }
    }
    let raw_body = &raw[split + 4..];
    let is_chunked = headers
        .get("transfer-encoding")
        .is_some_and(|v| v.to_ascii_lowercase().contains("chunked"));
    if is_chunked {
        let decoded = decode_chunked(raw_body)?;
        return Ok((status, headers, String::from_utf8_lossy(&decoded).trim().to_string()));
    }
    let mut body = raw_body;
    if let Some(len) = headers.get("content-length").and_then(|value| value.parse::<usize>().ok()) {
        if body.len() > len {
            body = &body[..len];
        }
    }
    Ok((status, headers, String::from_utf8_lossy(body).trim().to_string()))
}

fn decode_chunked(raw: &[u8]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let mut pos = 0;
    while pos < raw.len() {
        let Some(rel) = raw[pos..].windows(2).position(|w| w == b"\r\n") else {
            break;
        };
        let size_line = std::str::from_utf8(&raw[pos..pos + rel])
            .map_err(|_| "chunked 长度不是 UTF-8".to_string())?;
        let hex = size_line.split(';').next().unwrap_or("").trim();
        let size = usize::from_str_radix(hex, 16).map_err(|_| "chunked 长度非法".to_string())?;
        pos += rel + 2;
        if size == 0 {
            break;
        }
        if pos + size > raw.len() {
            return Err("chunked 响应体被截断".to_string());
        }
        out.extend_from_slice(&raw[pos..pos + size]);
        pos += size;
        if raw.get(pos..pos + 2) == Some(b"\r\n") {
            pos += 2;
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_http_response_decodes_chunked_transfer_encoding() {
        let raw = b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n8\r\n{\"ok\":tr\r\n5\r\nue}\r\n\r\n0\r\n\r\n";
        let (status, _, body) = parse_http_response(raw).expect("chunked response must parse");
        assert_eq!(status, 200);
        assert_eq!(body, "{\"ok\":true}");
    }

    #[test]
    fn jsonrpc_bridge_error_preserves_request_id() {
        let line = r#"{"jsonrpc":"2.0","id":42,"method":"tools/list"}"#;
        let out: Value = serde_json::from_str(&jsonrpc_bridge_error(line, -32000, "down")).unwrap();
        assert_eq!(out["id"], 42);
        assert_eq!(out["error"]["code"], -32000);
        assert_eq!(out["error"]["message"], "down");
    }
}

#[test]
fn disconnected_bridge_does_not_repeat_call() {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let port = listener.local_addr().unwrap().port();
    let mut info = crate::runtime::RuntimeInfo {
        instance_id: uuid::Uuid::new_v4(), pid: 1, port, workbench_url: String::new(), mcp_url: format!("http://127.0.0.1:{port}/mcp"),
        sse_url: String::new(), token: String::new(), protocol_version: String::new(), started_at: String::new(),
    };
    let dir = tempfile::tempdir().unwrap();
    let serve = std::thread::spawn(move || {
        let mut stream = listener.accept().unwrap().0;
        let mut data = [0; 4096];
        assert!(stream.read(&mut data).unwrap() > 0);
        drop(stream);
        listener.set_nonblocking(true).unwrap();
        for _ in 0..50 {
            if listener.accept().is_ok() { return true; }
            std::thread::sleep(Duration::from_millis(5));
        }
        false
    });
    let result = post_with_hot_reload(dir.path(), &mut info, &mut None, r#"{"id":1,"method":"tools/call"}"#);
    assert!(result.is_err());
    assert!(!serve.join().unwrap());
}
