use std::io::{Read, Write};
use std::net::TcpStream;
use std::time::{Duration, Instant};
use serde_json::{json, Value};
use tempfile::tempdir;
use tianshell_core::http_server::{start_workbench, ServerOptions};
use tianshell_core::mcp::{tool_names, JsonRpcRequest, McpHandler};
use tianshell_core::runtime::read_runtime;
use tianshell_core::store::HostStore;
use tianshell_core::vault::load_or_create_master_key;

#[test]
fn mcp_handler_lists_public_hosts_and_workbench_tools() {
    let dir = tempdir().unwrap();
    let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
    let mut store = HostStore::load(dir.path().join("hosts.json"), key).unwrap();
    let saved = store
        .save_draft(&json!({
            "alias": "edge",
            "host": "10.1.1.1",
            "username": "ops",
            "authType": "password",
            "secret": "hidden-password"
        }))
        .unwrap();
    assert_eq!(saved.alias, "edge");
    let handler = McpHandler::from_hosts(std::sync::Arc::new(std::sync::Mutex::new(store)));
    let listed = handler
        .handle_request(JsonRpcRequest {
            jsonrpc: "2.0".into(),
            id: Some(json!(1)),
            method: "tools/list".into(),
            params: None,
        })
        .unwrap();
    let tools = listed["result"]["tools"].as_array().unwrap();
    let names: Vec<&str> = tools.iter().filter_map(|tool| tool["name"].as_str()).collect();
    assert_eq!(names.len(), tool_names().len());
    for name in tool_names() {
        assert!(names.contains(name), "missing {name}");
    }
    let terminals = handler
        .handle_request(JsonRpcRequest {
            jsonrpc: "2.0".into(),
            id: Some(json!(3)),
            method: "tools/call".into(),
            params: Some(json!({"name": "list_terminal_sessions", "arguments": {}})),
        })
        .unwrap();
    let terminal_text = terminals["result"]["content"][0]["text"].as_str().unwrap();
    assert!(terminal_text.contains("\"attached\": false"));
    let hosts = handler
        .handle_request(JsonRpcRequest {
            jsonrpc: "2.0".into(),
            id: Some(json!(2)),
            method: "tools/call".into(),
            params: Some(json!({"name": "list_hosts", "arguments": {}})),
        })
        .unwrap();
    let text = hosts["result"]["content"][0]["text"].as_str().unwrap();
    assert!(text.contains("edge"));
    assert!(!text.contains("hidden-password"));
}

#[test]
fn workbench_starts_mcp_with_the_http_server() {
    let dir = tempdir().unwrap();
    let server = start_workbench(ServerOptions {
        data_dir: Some(dir.path().to_path_buf()),
        port: Some(0),
        open_browser: false,
    })
    .expect("workbench");
    let base = format!("http://127.0.0.1:{}", server.port);

    let (status, _, body) = http(server.port, "GET", "/api/hosts", None, None);
    assert_eq!(status, 401, "{body}");

    let (status, _, body) = http(server.port, "GET", "/", None, None);
    assert_eq!(status, 401, "{body}");
    assert!(!body.contains(&server.token), "unauthenticated index must not leak token");

    let (status, _, body) = exchange(server.port, "GET", "/?token=wrong", "Origin: http://localhost.evil.com\r\n", None);
    assert_eq!(status, 403, "{body}");

    let authed_index = format!("/?token={}", server.token);
    let (status, _, body) = http(server.port, "GET", &authed_index, None, None);
    assert_eq!(status, 200, "{body}");
    assert!(body.contains("TianShell"));
    assert!(body.contains(&server.token));

    let headers = Some(server.token.as_str());
    let (status, _, body) = http(server.port, "POST", "/api/groups", headers, Some(r#"{"name":"研发机"}"#));
    assert_eq!(status, 200, "{body}");
    let (status, _, body) = http(
        server.port,
        "POST",
        "/api/hosts",
        headers,
        Some(r#"{"alias":"lab","host":"127.0.0.1","username":"root","authType":"password","secret":"pw"}"#),
    );
    assert_eq!(status, 200, "{body}");
    let saved: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(saved["data"]["alias"], "lab");
    assert!(saved["data"].get("secret").is_none());

    let (status, _, body) = http(
        server.port,
        "POST",
        "/api/snippets",
        headers,
        Some(r#"{"name":"负载","category":"监控","command":"uptime"}"#),
    );
    assert_eq!(status, 200, "{body}");
    let (status, _, body) = http(server.port, "PUT", "/api/settings", headers, Some(r#"{"fontSize":16,"theme":"light"}"#));
    assert_eq!(status, 200, "{body}");
    assert_eq!(serde_json::from_str::<Value>(&body).unwrap()["data"]["fontSize"], 16);

    let (status, _, body) = http(server.port, "POST", "/api/sessions", headers, Some(r#"{"kind":"local","cols":100,"rows":30}"#));
    assert_eq!(status, 200, "{body}");
    let session_id = serde_json::from_str::<Value>(&body).unwrap()["data"]["sessionId"].as_str().unwrap().to_string();
    let (status, _, body) = http(
        server.port,
        "GET",
        &format!("/api/sessions/{session_id}/sftp/list?path=/"),
        headers,
        None,
    );
    assert_eq!(status, 400, "{body}");
    assert!(body.contains("会话未连接到 SSH 主机"), "{body}");

    let init = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"test","version":"0"}}}"#;
    let (status, _response_headers, body) = http(server.port, "POST", "/mcp", None, Some(init));
    assert_eq!(status, 401, "{body}");
    let (status, response_headers, body) = http_with_bearer(server.port, "POST", "/mcp", &server.token, None, Some(init));
    assert_eq!(status, 200, "{body}");
    let init_body: Value = serde_json::from_str(&body).unwrap();
    assert_eq!(init_body["result"]["protocolVersion"], "2025-03-26");
    assert_eq!(init_body["result"]["serverInfo"]["name"], "tianshell");
    let session = response_headers
        .iter()
        .find(|(name, _)| name == "mcp-session-id")
        .map(|(_, value)| value.clone())
        .expect("Mcp-Session-Id");
    let (status, _, body) = http_with_bearer(
        server.port,
        "POST",
        "/mcp",
        &server.token,
        Some(&session),
        Some(r#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#),
    );
    assert_eq!(status, 200, "{body}");
    assert!(body.contains("list_hosts") && body.contains("system_metrics") && body.contains("list_terminal_sessions"));
    let (status, _, body) = http_with_bearer(
        server.port,
        "POST",
        "/mcp",
        &server.token,
        Some(&session),
        Some(&format!(
            r#"{{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{{"name":"list_terminal_sessions","arguments":{{}}}}}}"#
        )),
    );
    assert_eq!(status, 200, "{body}");
    let listed: Value = serde_json::from_str(&body).unwrap();
    let listed_text = listed["result"]["content"][0]["text"].as_str().unwrap();
    let listed_value: Value = serde_json::from_str(listed_text).unwrap();
    assert_eq!(listed_value["attached"], true);
    assert!(listed_text.contains(&session_id), "{listed_text}");
    let (status, _, body) = http_with_bearer(
        server.port,
        "POST",
        "/mcp",
        &server.token,
        Some(&session),
        Some(r#"{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"session_status","arguments":{}}}"#),
    );
    assert_eq!(status, 200, "{body}");
    assert!(!body.contains(&session_id), "run_command records must not include the interactive tab: {body}");
    let (status, _, body) = http_with_bearer(
        server.port,
        "POST",
        "/mcp",
        &server.token,
        Some(&session),
        Some(r#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"list_hosts","arguments":{}}}"#),
    );
    assert_eq!(status, 200, "{body}");
    assert!(body.contains("lab"));
    assert!(!body.contains("\"secret\""));

    let runtime = read_runtime(dir.path()).expect("runtime.json");
    assert_eq!(runtime.port, server.port);
    assert_eq!(runtime.mcp_url, format!("{base}/mcp"));
    assert_eq!(runtime.token, server.token);
    assert_eq!(runtime.pid, std::process::id());

    let (status, _, body) = http_with_bearer(server.port, "GET", "/sse", &server.token, None, None);
    assert_eq!(status, 200, "{body}");
    assert!(body.contains("endpoint") || body.contains("/message?sessionId="), "{body}");

    let (status, _, _) = http(server.port, "DELETE", &format!("/api/sessions/{session_id}"), headers, None);
    assert_eq!(status, 200);
    drop(server);
    assert!(read_runtime(dir.path()).is_none());
}

#[test]
fn host_and_session_changes_arrive_on_the_workbench_socket() {
    let dir = tempdir().unwrap();
    let server = start_workbench(ServerOptions {
        data_dir: Some(dir.path().to_path_buf()),
        port: Some(0),
        open_browser: false,
    })
    .expect("workbench");
    let mut sock = TcpStream::connect(("127.0.0.1", server.port)).unwrap();
    sock.set_read_timeout(Some(Duration::from_millis(200))).ok();
    let upgrade = format!(
        "GET /ws?token={} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n",
        server.token,
        port = server.port
    );
    sock.write_all(upgrade.as_bytes()).unwrap();
    let mut pending = Vec::new();
    let header = read_http_head(&mut sock, &mut pending);
    assert!(header.contains("101"), "{header}");
    std::thread::sleep(Duration::from_millis(80));

    let (status, _, body) = http(server.port, "POST", "/api/sessions", Some(&server.token), Some(r#"{"kind":"local"}"#));
    assert_eq!(status, 200, "{body}");
    let (status, _, body) = http(
        server.port,
        "POST",
        "/api/hosts",
        Some(&server.token),
        Some(r#"{"alias":"live-box","host":"10.9.9.9","username":"root","authType":"password","secret":"pw"}"#),
    );
    assert_eq!(status, 200, "{body}");

    let mut text = decode_ws_text(&mut pending);
    let deadline = Instant::now() + Duration::from_secs(3);
    while Instant::now() < deadline && !(text.contains("session:opened") && text.contains("catalog:changed")) {
        let mut buf = [0u8; 8192];
        match sock.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                pending.extend_from_slice(&buf[..n]);
                text.push_str(&decode_ws_text(&mut pending));
            }
            Err(_) => {}
        }
    }
    assert!(text.contains("session:opened"), "missing session event: {text}");
    assert!(text.contains("catalog:changed"), "missing catalog event: {text}");
    let (status, _, listed) = http(server.port, "GET", "/api/hosts", Some(&server.token), None);
    assert_eq!(status, 200, "{listed}");
    assert!(listed.contains("live-box"), "{listed}");
    drop(server);
}

#[test]
fn move_host_group_endpoint_updates_group_and_validates_payload() {
    let dir = tempdir().unwrap();
    let server = start_workbench(ServerOptions {
        data_dir: Some(dir.path().to_path_buf()),
        port: Some(0),
        open_browser: false,
    })
    .expect("workbench");

    let (status, _, group_body) = http(
        server.port,
        "POST",
        "/api/groups",
        Some(&server.token),
        Some(r#"{"name":"生产"}"#),
    );
    assert_eq!(status, 200, "{group_body}");
    let group_id = serde_json::from_str::<Value>(&group_body).unwrap()["data"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let auth_headers = format!(
        "x-tianshell-token: {}\r\nAuthorization: Bearer {}\r\n",
        server.token, server.desktop_grant
    );
    let (status, _, host_body) = exchange(
        server.port,
        "POST",
        "/api/hosts",
        &auth_headers,
        Some(r#"{"alias":"prod-1","host":"10.0.0.1","username":"root","authType":"password","secret":"pw","allowCredentialRead":true}"#),
    );
    assert_eq!(status, 200, "{host_body}");
    let host_id = serde_json::from_str::<Value>(&host_body).unwrap()["data"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let (status, _, body) = http(server.port, "PUT", &format!("/api/hosts/{host_id}/group"), Some(&server.token), Some(r#"{}"#));
    assert_eq!(status, 400, "{body}");
    let (status, _, body) = http(
        server.port,
        "PUT",
        &format!("/api/hosts/{host_id}/group"),
        Some(&server.token),
        Some(r#"{"groupId":"missing"}"#),
    );
    assert_eq!(status, 400, "{body}");

    let (status, _, body) = http(
        server.port,
        "PUT",
        &format!("/api/hosts/{host_id}/group"),
        Some(&server.token),
        Some(&format!(r#"{{"groupId":"{group_id}"}}"#)),
    );
    assert_eq!(status, 200, "{body}");
    let data = &serde_json::from_str::<Value>(&body).unwrap()["data"];
    assert_eq!(data["groupId"], group_id);
    assert_eq!(data["allowCredentialRead"], true);

    let (status, _, body) = http(
        server.port,
        "PUT",
        &format!("/api/hosts/{host_id}/group"),
        Some(&server.token),
        Some(r#"{"groupId":null}"#),
    );
    assert_eq!(status, 200, "{body}");
    assert!(serde_json::from_str::<Value>(&body).unwrap()["data"]["groupId"].is_null());

    let (status, _, host2_body) = http(
        server.port,
        "POST",
        "/api/hosts",
        Some(&server.token),
        Some(r#"{"alias":"prod-2","host":"10.0.0.2","username":"root","authType":"password","secret":"pw2"}"#),
    );
    assert_eq!(status, 200, "{host2_body}");
    let host2_id = serde_json::from_str::<Value>(&host2_body).unwrap()["data"]["id"]
        .as_str()
        .unwrap()
        .to_string();

    let (status, _, body) = http(
        server.port,
        "PUT",
        "/api/hosts/group",
        Some(&server.token),
        Some(r#"{"ids":[],"groupId":null}"#),
    );
    assert_eq!(status, 400, "{body}");

    let (status, _, body) = http(
        server.port,
        "PUT",
        "/api/hosts/group",
        Some(&server.token),
        Some(&format!(r#"{{"ids":["{host_id}","{host2_id}"],"groupId":"{group_id}"}}"#)),
    );
    assert_eq!(status, 200, "{body}");
    let moved_arr = serde_json::from_str::<Value>(&body).unwrap()["data"]
        .as_array()
        .unwrap()
        .clone();
    assert_eq!(moved_arr.len(), 2);
    assert!(moved_arr.iter().all(|h| h["groupId"] == group_id));

    // 请求中有错误时，不得把局部排序或移回顶层当成成功。
    for payload in [
        serde_json::json!({"ids":[group_id,"missing"]}),
        serde_json::json!({"ids":[group_id,group_id]}),
        serde_json::json!({"ids":[group_id],"parentId":null}),
        serde_json::json!({"ids":[group_id],"movedId":group_id}),
        serde_json::json!({"ids":[group_id],"movedId":3,"parentId":null}),
    ] {
        let (status, _, _) = http(server.port, "PUT", "/api/groups/order",
            Some(&server.token), Some(&payload.to_string()));
        assert_eq!(status, 400, "{payload}");
    }
    let (status, _, _) = http(server.port, "POST", "/api/groups", Some(&server.token),
        Some(r#"{"name":"错误父组","parentId":42}"#));
    assert_eq!(status, 400);

    // 分组排序与子分组移动接口
    let (status, _, g2_body) = http(server.port, "POST", "/api/groups", Some(&server.token), Some(r#"{"name":"预发"}"#));
    assert_eq!(status, 200, "{g2_body}");
    let g2_id = serde_json::from_str::<Value>(&g2_body).unwrap()["data"]["id"]
        .as_str()
        .unwrap()
        .to_string();
    let (status, _, body) = http(
        server.port,
        "PUT",
        "/api/groups/order",
        Some(&server.token),
        Some(&format!(r#"{{"ids":["{g2_id}","{group_id}"],"movedId":"{g2_id}","parentId":null}}"#)),
    );
    assert_eq!(status, 200, "{body}");
    let groups_arr = serde_json::from_str::<Value>(&body).unwrap()["data"].as_array().unwrap().clone();
    assert_eq!(groups_arr[0]["id"], g2_id);

    // 批量删除主机接口
    let (status, _, body) = http(
        server.port,
        "POST",
        "/api/hosts/batch-delete",
        Some(&server.token),
        Some(&format!(r#"{{"ids":["{host_id}","{host2_id}"]}}"#)),
    );
    assert_eq!(status, 200, "{body}");
    assert_eq!(serde_json::from_str::<Value>(&body).unwrap()["data"]["deleted"], 2);
    drop(server);
}

fn read_http_head(stream: &mut TcpStream, pending: &mut Vec<u8>) -> String {
    let mut buf = [0u8; 2048];
    let deadline = Instant::now() + Duration::from_secs(3);
    while Instant::now() < deadline {
        match stream.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                pending.extend_from_slice(&buf[..n]);
                if let Some(split) = pending.windows(4).position(|window| window == b"\r\n\r\n") {
                    let head = String::from_utf8_lossy(&pending[..split]).into_owned();
                    pending.drain(..split + 4);
                    return head;
                }
            }
            Err(_) => {}
        }
    }
    String::from_utf8_lossy(pending).into_owned()
}

fn decode_ws_text(buf: &mut Vec<u8>) -> String {
    let mut out = String::new();
    let mut offset = 0;
    while buf.len() - offset >= 2 {
        let opcode = buf[offset] & 0x0f;
        let mut len = (buf[offset + 1] & 0x7f) as usize;
        let mut header = 2usize;
        if len == 126 {
            if buf.len() - offset < 4 {
                break;
            }
            len = u16::from_be_bytes([buf[offset + 2], buf[offset + 3]]) as usize;
            header = 4;
        } else if len == 127 {
            break;
        }
        if buf.len() < offset + header + len {
            break;
        }
        if opcode == 0x1 {
            out.push_str(&String::from_utf8_lossy(&buf[offset + header..offset + header + len]));
        }
        offset += header + len;
    }
    buf.drain(..offset);
    out
}

#[test]
fn hands_use_the_open_tab_and_leave_secrets_out_of_memory() {
    let dir = tempdir().unwrap();
    let server = start_workbench(ServerOptions {
        data_dir: Some(dir.path().to_path_buf()),
        port: Some(0),
        open_browser: false,
    })
    .expect("workbench");
    let headers = Some(server.token.as_str());
    let (status, _, body) = http(
        server.port,
        "POST",
        "/api/hosts",
        headers,
        Some(r#"{"alias":"lab","host":"10.2.2.2","username":"ops","authType":"password","secret":"hidden-password"}"#),
    );
    assert_eq!(status, 200, "{body}");
    let (status, _, body) = http(server.port, "POST", "/api/sessions", headers, Some(r#"{"kind":"local"}"#));
    assert_eq!(status, 200, "{body}");
    let session_id = serde_json::from_str::<Value>(&body).unwrap()["data"]["sessionId"]
        .as_str()
        .unwrap()
        .to_string();

    let init = r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26","capabilities":{},"clientInfo":{"name":"test","version":"0"}}}"#;
    let (status, response_headers, body) = http_with_bearer(server.port, "POST", "/mcp", &server.token, None, Some(init));
    assert_eq!(status, 200, "{body}");
    let mcp_session = response_headers
        .iter()
        .find(|(name, _)| name == "mcp-session-id")
        .map(|(_, value)| value.clone())
        .unwrap();

    let run = format!(
        r#"{{"jsonrpc":"2.0","id":10,"method":"tools/call","params":{{"name":"run_command","arguments":{{"host":"local","session_id":"{session_id}","command":"printf tianshell-hands-ok","timeout_seconds":15}}}}}}"#
    );
    let (status, _, body) = http_with_bearer(server.port, "POST", "/mcp", &server.token, Some(&mcp_session), Some(&run));
    assert_eq!(status, 200, "{body}");
    let payload = tool_json(&body);
    assert_eq!(payload["attached"], true, "{body}");
    assert_eq!(payload["sessionId"], session_id, "{body}");
    assert_eq!(payload["exitCode"], 0, "{body}");
    assert!(payload["stdout"].as_str().unwrap_or("").contains("tianshell-hands-ok"), "{body}");

    let listed = mcp_call(server.port, &server.token, &mcp_session, "list_terminal_sessions", "{}");
    let sessions = listed["sessions"].as_array().unwrap();
    assert_eq!(sessions.len(), 1, "{listed}");
    assert_eq!(sessions[0]["sessionId"], session_id);

    let secret = mcp_call(
        server.port,
        &server.token,
        &mcp_session,
        "run_command",
        &format!(r#"{{"host":"local","session_id":"{session_id}","command":"printf done-$AWS_SECRET_ACCESS_KEY; export AWS_SECRET_ACCESS_KEY=supersecretvalue","timeout_seconds":15}}"#),
    );
    let secret_text = secret.to_string();
    assert!(!secret_text.contains("supersecretvalue"), "{secret_text}");
    let history_path = dir.path().join("command-history.json");
    let deadline = Instant::now() + Duration::from_secs(3);
    let raw = loop {
        if let Ok(raw) = std::fs::read_to_string(&history_path) {
            if raw.contains("tianshell-hands-ok") {
                break raw;
            }
        }
        if Instant::now() >= deadline {
            break std::fs::read_to_string(&history_path).unwrap_or_default();
        }
        std::thread::sleep(Duration::from_millis(25));
    };
    assert!(raw.contains("tianshell-hands-ok"), "{raw}");
    assert!(!raw.contains("supersecretvalue"), "{raw}");
    assert!(!raw.contains(&server.token), "{raw}");

    let pem = "-----BEGIN OPENSSH PRIVATE KEY-----\\nabc\\n-----END OPENSSH PRIVATE KEY-----";
    let note = mcp_call(
        server.port,
        &server.token,
        &mcp_session,
        "set_host_note",
        &format!(r#"{{"host":"lab","notes":"{pem}"}}"#),
    );
    assert_eq!(note["isError"], true, "{note}");
    assert!(!note.to_string().contains("BEGIN OPENSSH"));
    let noted = mcp_call(
        server.port,
        &server.token,
        &mcp_session,
        "set_host_note",
        r#"{"host":"lab","notes":"postgres on 5432"}"#,
    );
    assert!(noted.to_string().contains("postgres on 5432"), "{noted}");
    let hosts = mcp_call(server.port, &server.token, &mcp_session, "list_hosts", "{}");
    let hosts_text = hosts.to_string();
    assert!(hosts_text.contains("postgres on 5432"), "{hosts_text}");
    assert!(!hosts_text.contains("hidden-password"), "{hosts_text}");

    let (status, _, body) = http(
        server.port,
        "POST",
        "/api/snippets",
        headers,
        Some(r#"{"name":"db","category":"ops","command":"mysql --password=sekritvalue"}"#),
    );
    assert_eq!(status, 200, "{body}");
    let snippets = mcp_call(server.port, &server.token, &mcp_session, "list_snippets", "{}");
    let snippets_text = snippets.to_string();
    assert!(!snippets_text.contains("sekritvalue"), "{snippets_text}");
    assert!(snippets_text.contains("[redacted]"), "{snippets_text}");

    let binding = mcp_call(
        server.port,
        &server.token,
        &mcp_session,
        "save_binding",
        r#"{"name":"api","localPath":"/src/api","host":"lab","remotePath":"/srv/api","note":"port 8080"}"#,
    );
    assert_eq!(binding["remotePath"], "/srv/api", "{binding}");
    drop(server);
    let history = tianshell_core::history::CommandHistory::open(dir.path().join("command-history.json")).unwrap();
    let again = history.search(Some("tianshell-hands-ok"), None, 5);
    assert_eq!(again.len(), 1);
    assert_eq!(again[0].exit_code, Some(0));
    assert!(again[0].cwd.is_some(), "{again:?}");
}

#[test]
fn download_urls_reject_the_long_lived_token() {
    let dir = tempdir().unwrap();
    let server = start_workbench(ServerOptions {
        data_dir: Some(dir.path().to_path_buf()),
        port: Some(0),
        open_browser: false,
    })
    .expect("workbench");
    let token = server.token.clone();
    let leaked = format!("/api/sessions/missing/sftp/download?path=%2Ftmp%2Fa&token={token}");
    let (status, _, body) = http(server.port, "GET", &leaked, None, None);
    assert_eq!(status, 400, "带长期令牌的下载地址应被拒绝");
    assert!(!body.contains(&token), "拒绝下载时不能把令牌写回响应");

    let leaked_archive = format!("/api/sessions/missing/sftp/archive-download?path=%2Ftmp&token={token}");
    let (status, _, body) = http(server.port, "GET", &leaked_archive, None, None);
    assert_eq!(status, 400, "打包下载同样不能携带长期令牌");
    assert!(!body.contains(&token), "拒绝打包下载时不能把令牌写回响应");

    let (status, _, body) = http(
        server.port,
        "GET",
        "/api/sessions/missing/sftp/download?path=%2Ftmp%2Fa",
        Some(&token),
        None,
    );
    assert_eq!(status, 400, "请求头鉴权的下载仍应走到会话检查");
    assert!(!body.contains(&token), "下载错误不能回显令牌");

    let (status, _, body) = http(
        server.port,
        "POST",
        "/api/sessions/missing/sftp/download-grant",
        Some(&token),
        Some(r#"{"path":"/tmp/a","kind":"file"}"#),
    );
    assert_eq!(status, 400, "没有会话时不发下载票");
    assert!(!body.contains(&token), "发下载票失败时不能回显令牌");
    assert!(!body.contains("/api/downloads/"), "失败时不应发出下载地址");

    let (status, _, body) = http(server.port, "GET", "/api/downloads/not-a-grant", None, None);
    assert_eq!(status, 401, "无效下载票应拒绝");
    assert!(!body.contains("not-a-grant"), "错误文案不能回显票号");

    let (status, _, body) = http(server.port, "POST", "/api/mcp/cursor", Some(&token), Some(r#"{"confirm":false}"#));
    assert_eq!(status, 400, "未确认不能写 Cursor 配置");
    assert!(!body.contains(&token), "拒绝写入时不能回显令牌");
}

fn tool_json(body: &str) -> Value {
    let envelope: Value = serde_json::from_str(body).unwrap();
    let text = envelope["result"]["content"][0]["text"].as_str().unwrap();
    let mut parsed: Value = serde_json::from_str(text).unwrap_or(json!({"text": text}));
    if envelope["result"]["isError"] == true {
        parsed["isError"] = json!(true);
    }
    parsed
}

fn mcp_call(port: u16, token: &str, session: &str, name: &str, arguments: &str) -> Value {
    let body = format!(r#"{{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{{"name":"{name}","arguments":{arguments}}}}}"#);
    let (status, _, response) = http_with_bearer(port, "POST", "/mcp", token, Some(session), Some(&body));
    assert_eq!(status, 200, "{response}");
    tool_json(&response)
}

#[test]
fn large_upload_is_not_size_limited_while_json_api_keeps_limit() {
    let dir = tempdir().unwrap();
    let server = start_workbench(ServerOptions {
        data_dir: Some(dir.path().to_path_buf()),
        port: Some(0),
        open_browser: false,
    })
    .expect("workbench");
    let token = server.token.clone();

    // 10 GiB 上传声明不应触发 413，且流式处理器会在读取请求体前快速校验会话
    let ten_gib: u64 = 10 * 1024 * 1024 * 1024;
    let (status, _, body) = exchange_length(
        server.port,
        "/api/sessions/missing/sftp/upload?path=/tmp/huge.iso",
        &token,
        None,
        ten_gib,
        b"x",
    );
    assert_eq!(status, 400, "{body}");
    let parsed: Value = serde_json::from_str(&body).expect("json");
    assert_eq!(parsed["ok"], false);
    assert!(body.contains("找不到这个会话"), "{body}");

    // 普通 JSON API 仍保留 16MB 体积保护，防止恶意超大 JSON 撑爆内存
    let over_json_limit = vec![b' '; 16 * 1024 * 1024 + 64];
    let (status, _, _) = exchange_length(
        server.port,
        "/api/hosts",
        &token,
        Some("application/json"),
        over_json_limit.len() as u64,
        &over_json_limit,
    );
    assert_eq!(status, 413);
}

fn http(port: u16, method: &str, path: &str, token: Option<&str>, body: Option<&str>) -> (u16, Vec<(String, String)>, String) {
    let mut extra = String::new();
    if let Some(token) = token {
        extra.push_str(&format!("x-tianshell-token: {token}\r\n"));
    }
    exchange(port, method, path, &extra, body)
}

fn http_with_bearer(
    port: u16,
    method: &str,
    path: &str,
    token: &str,
    session: Option<&str>,
    body: Option<&str>,
) -> (u16, Vec<(String, String)>, String) {
    let mut extra = format!("Authorization: Bearer {token}\r\nAccept: application/json, text/event-stream\r\n");
    if let Some(session) = session {
        extra.push_str(&format!("Mcp-Session-Id: {session}\r\n"));
    }
    exchange(port, method, path, &extra, body)
}

fn exchange_length(
    port: u16,
    path: &str,
    token: &str,
    content_type: Option<&str>,
    declared: u64,
    payload: &[u8],
) -> (u16, Vec<(String, String)>, String) {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
    stream.set_read_timeout(Some(Duration::from_secs(3))).ok();
    stream.set_write_timeout(Some(Duration::from_secs(3))).ok();
    let mut request = format!(
        "POST {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\nContent-Length: {declared}\r\nx-tianshell-token: {token}\r\n"
    );
    if let Some(ct) = content_type {
        request.push_str(&format!("Content-Type: {ct}\r\n"));
    }
    request.push_str("\r\n");
    stream.write_all(request.as_bytes()).unwrap();
    // 服务端触发 413 时可能提前关闭连接，忽略写半关闭错误并继续读取响应状态码。
    let _ = stream.write_all(payload);
    let mut raw = Vec::new();
    let mut buf = [0u8; 4096];
    let started = Instant::now();
    loop {
        match stream.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => raw.extend_from_slice(&buf[..n]),
            Err(err) if err.kind() == std::io::ErrorKind::WouldBlock || err.kind() == std::io::ErrorKind::TimedOut => {
                if !raw.is_empty() || started.elapsed() > Duration::from_secs(4) {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    parse_response(&raw)
}

fn exchange(port: u16, method: &str, path: &str, extra_headers: &str, body: Option<&str>) -> (u16, Vec<(String, String)>, String) {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
    let timeout = if path == "/sse" { Duration::from_millis(400) } else { Duration::from_secs(25) };
    stream.set_read_timeout(Some(timeout)).ok();
    stream.set_write_timeout(Some(Duration::from_secs(5))).ok();
    let body = body.unwrap_or("");
    let mut request = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\nContent-Length: {}\r\n",
        body.len()
    );
    if !body.is_empty() {
        request.push_str("Content-Type: application/json\r\n");
    }
    request.push_str(extra_headers);
    request.push_str("\r\n");
    request.push_str(body);
    stream.write_all(request.as_bytes()).unwrap();
    let mut raw = Vec::new();
    let mut buf = [0u8; 4096];
    let started = Instant::now();
    loop {
        match stream.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => raw.extend_from_slice(&buf[..n]),
            Err(err) if err.kind() == std::io::ErrorKind::WouldBlock || err.kind() == std::io::ErrorKind::TimedOut => {
                if path == "/sse" && !raw.is_empty() {
                    break;
                }
                if started.elapsed() > timeout + Duration::from_secs(1) {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    parse_response(&raw)
}

fn parse_response(raw: &[u8]) -> (u16, Vec<(String, String)>, String) {
    let split = raw.windows(4).position(|window| window == b"\r\n\r\n").unwrap_or(raw.len());
    let head = String::from_utf8_lossy(&raw[..split.min(raw.len())]);
    let body = if split + 4 <= raw.len() {
        String::from_utf8_lossy(&raw[split + 4..]).into_owned()
    } else {
        String::new()
    };
    let mut lines = head.split("\r\n");
    let status = lines
        .next()
        .and_then(|line| line.split_whitespace().nth(1))
        .and_then(|code| code.parse().ok())
        .unwrap_or(0);
    let headers = lines
        .filter_map(|line| line.split_once(':').map(|(name, value)| (name.trim().to_ascii_lowercase(), value.trim().to_string())))
        .collect();
    (status, headers, body)
}

#[test]
fn incomplete_writes_are_rejected_before_opening_an_ssh_channel() {
    let dir = tempdir().unwrap();
    let server = start_workbench(ServerOptions {
        data_dir: Some(dir.path().to_path_buf()), port: Some(0), open_browser: false,
    }).unwrap();
    for (method, action, field) in [("PUT", "text", "content"), ("POST", "chmod", "mode"), ("POST", "upload/init", "total")] {
        let path = format!("/api/sessions/missing/sftp/{action}");
        let (status, _, body) = http(server.port, method, &path, Some(&server.token), Some(r#"{"path":"test"}"#));
        assert_eq!(status, 400);
        assert!(body.contains(field), "{body}");
    }
}


#[test]
fn stop_missing_resources_reports_not_found() {
    let dir = tempdir().unwrap();
    let server = start_workbench(ServerOptions {
        data_dir: Some(dir.path().to_path_buf()), port: Some(0), open_browser: false,
    }).unwrap();
    let statuses = [
        ("POST", "/api/transfers/missing/cancel"),
        ("DELETE", "/api/sessions/missing"),
        ("POST", "/api/tunnels/stop"),
    ].map(|(method, path)| {
        http(server.port, method, path, Some(&server.token), Some(r#"{"id":"missing"}"#)).0
    });
    assert_eq!(statuses, [404; 3]);
}


#[test]
fn legacy_post_requires_a_connected_event_stream() {
    let dir = tempdir().unwrap();
    let server = start_workbench(ServerOptions {
        data_dir: Some(dir.path().to_path_buf()), port: Some(0), open_browser: false,
    }).unwrap();
    let (status, _, _) = http(server.port, "POST", "/message?sessionId=missing",
        Some(&server.token), Some(r#"{"jsonrpc":"2.0","id":1,"method":"ping"}"#));
    assert_eq!(status, 404);
}
