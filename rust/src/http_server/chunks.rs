use super::*;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct ChunkUploadInitBody {
    path: Option<String>,
    total: Option<u64>,
    ensure_parent: Option<bool>,
    resume_id: Option<String>,
}

#[derive(Debug, Deserialize, Default)]
pub(super) struct ChunkQuery {
    offset: Option<u64>,
}

/// 初始化大文件多连接分片上传（支持断点续传恢复已有暂存文件）。
pub(super) async fn sftp_upload_init(
    _auth: Authed,
    State(state): State<AppState>,
    IdPath(id): IdPath<String>,
    Json(body): Json<ChunkUploadInitBody>,
) -> Response {
    let remote = body.path.unwrap_or_default();
    if remote.is_empty() {
        return json_err(StatusCode::BAD_REQUEST, "缺少 path 参数");
    }
    let Some(total) = body.total.filter(|n| *n > 0) else {
        return json_err(StatusCode::BAD_REQUEST, "请提供有效的分片上传总长度 total。");
    };
    let host_id = match resolve_ssh_host_id(&state, &id) {
        Ok(hid) => hid,
        Err(err) => return json_err(StatusCode::BAD_REQUEST, err),
    };
    // 只允许明确持有上传 ID 的原任务续传，同名同大小不代表相同内容。
    let existing = body
        .resume_id
        .as_deref()
        .and_then(|rid| state.chunk_uploads.get(rid))
        .filter(|s| s.session_id == id && s.remote_path == remote && s.total == total)
        .filter(|s| !s.cancel.load(Ordering::Relaxed));
    if let Some(session) = existing {

        session.touch();
        lock(&state.transfers).insert(session.upload_id.clone(), session.cancel.clone());
        return json_ok(json!({
            "uploadId": session.upload_id,
            "chunkSize": session.chunk_size,
            "completedOffsets": session.completed_list(),
            "resumed": true,
        }));
    }
    let ensure_parent = body.ensure_parent.unwrap_or(false);
    let state_task = state.clone();
    let remote_task = remote.clone();
    let host_task = host_id.clone();
    let staged = match block(move || {
        let (sess, key, _) = acquire_healthy_transfer_conn(&state_task, &host_task)?;
        let staged = open_staged_upload(&sess, &remote_task, ensure_parent).map_err(|err| err.to_string())?;
        state_task.transfer_pool.checkin(key, sess);
        Ok(staged)
    })
    .await
    {
        Ok(s) => s,
        Err(err) => {
            // 初始化失败（如远端目录无写入权限）同步广播错误任务，避免传输中心弹出却一片空白
            let fail_tid = Uuid::new_v4().to_string();
            let filename = base_name(&remote);
            emit_transfer_event(
                &state.hub,
                TransferEvent::error(&fail_tid, &id, "upload", &filename, &remote, 0, total, err.clone()),
            );
            return json_err(StatusCode::BAD_REQUEST, err);
        }
    };
    let upload_id = Uuid::new_v4().to_string();
    let cancel = Arc::new(AtomicBool::new(false));
    let filename = base_name(&remote);
    let chunk_session = Arc::new(ChunkUploadSession {
        upload_id: upload_id.clone(),
        session_id: id.clone(),
        host_id,
        remote_path: remote.clone(),
        target_path: staged.target_path,
        staging_path: staged.staging_path,
        target_mode: staged.target_mode,
        filename: filename.clone(),
        total,
        chunk_size: UPLOAD_CHUNK_BYTES,
        cancel: cancel.clone(),
        transferred: Arc::new(AtomicU64::new(0)),
        pending_offsets: std::sync::Mutex::new(std::collections::BTreeSet::new()),
        completed_offsets: std::sync::Mutex::new(std::collections::BTreeSet::new()),
        last_activity: std::sync::Mutex::new(Instant::now()),
        speed: std::sync::Mutex::new(SpeedMeter::new(Instant::now())),
        last_emit: std::sync::Mutex::new(Instant::now() - PROGRESS_EMIT_INTERVAL),
    });
    if let Err(err) = state.chunk_uploads.insert(chunk_session) {
        emit_transfer_event(
            &state.hub,
            TransferEvent::error(&upload_id, &id, "upload", &filename, &remote, 0, total, err.to_string()),
        );
        return json_err(StatusCode::TOO_MANY_REQUESTS, err);
    }
    lock(&state.transfers).insert(upload_id.clone(), cancel);
    emit_transfer_event(&state.hub, TransferEvent::running(&upload_id, &id, "upload", &filename, &remote, 0, total, 0, DEFAULT_PARALLEL_WORKERS));
    json_ok(json!({
        "uploadId": upload_id,
        "chunkSize": UPLOAD_CHUNK_BYTES,
        "completedOffsets": [],
        "resumed": false,
    }))
}

/// 并发写入大文件的单个分片（每片独立走 TransferPool 连接定位写入，天然支持 4 路并发与单片重试）。
pub(super) async fn sftp_upload_chunk(
    _auth: Authed,
    State(state): State<AppState>,
    IdPath((id, upload_id)): IdPath<(String, String)>,
    Query(query): Query<ChunkQuery>,
    body: Body,
) -> Response {
    let Some(offset) = query.offset else {
        return json_err(StatusCode::BAD_REQUEST, "缺少 offset 参数");
    };
    let Some(chunk_session) = state.chunk_uploads.get(&upload_id) else {
        return json_err(StatusCode::NOT_FOUND, "分片上传会话不存在或已过期");
    };
    if chunk_session.session_id != id {
        return json_err(StatusCode::BAD_REQUEST, "上传会话与当前 SSH 会话不匹配");
    }
    if chunk_session.cancel.load(Ordering::Relaxed) {
        return json_err(StatusCode::BAD_REQUEST, "上传已取消");
    }
    let (feeder, mut reader) = spawn_upload_feeder(body, chunk_session.cancel.clone());
    let state_task = state.clone();
    let cs = chunk_session.clone();
    let result = block(move || {
        let (sess, key, _) = acquire_healthy_transfer_conn(&state_task, &cs.host_id)?;
        let expected = cs.reserve(offset)?;
        let mut chunk_sent = 0u64;
        let write_res = write_staged_chunk(&sess, &cs.staging_path, offset, &mut (&mut reader).take(expected), false, |delta| {
            if cs.cancel.load(Ordering::Relaxed) {
                return false;
            }
            chunk_sent = chunk_sent.saturating_add(delta);
            let sent = cs.transferred.fetch_add(delta, Ordering::Relaxed) + delta;
            let mut emit_guard = lock(&cs.last_emit);
            if emit_guard.elapsed() >= PROGRESS_EMIT_INTERVAL {
                let bps = lock(&cs.speed).sample(sent, Instant::now());
                emit_transfer_event(
                    &state_task.hub,
                    TransferEvent::running(
                        &cs.upload_id,
                        &cs.session_id,
                        "upload",
                        &cs.filename,
                        &cs.remote_path,
                        sent.min(cs.total),
                        cs.total,
                        bps,
                        DEFAULT_PARALLEL_WORKERS,
                    ),
                );
                *emit_guard = Instant::now();
            }
            true
        })
        .map_err(|err| err.to_string());
        let write_res = write_res.and_then(|written| {
            let mut extra = [0u8; 1];
            if written != expected || reader.read(&mut extra).map_err(|e| e.to_string())? != 0 {
                return Err("分片实际长度与预期不一致，请重试该分片。".to_string());
            }
            Ok(written)
        });
        cs.finish_chunk(offset, write_res.is_ok());
        match write_res {
            Ok(written) => {
                state_task.transfer_pool.checkin(key, sess);
                Ok(written)
            }
            Err(err) => {
                // 分片中途失败时回退本次累计字节，避免前端单片重试导致进度虚高。
                if chunk_sent > 0 {
                    cs.transferred.fetch_sub(chunk_sent, Ordering::Relaxed);
                }
                Err(err)
            }
        }
    })
    .await;
    feeder.abort();
    match result {
        Ok(written) => json_ok(json!({"offset": offset, "bytes": written})),
        Err(err) => {
            if chunk_session.cancel.load(Ordering::Relaxed) || err.contains("取消") {
                let sent = chunk_session.transferred.load(Ordering::Relaxed);
                emit_transfer_event(&state.hub, TransferEvent::cancelled(&chunk_session.upload_id, &chunk_session.session_id, "upload", &chunk_session.filename, &chunk_session.remote_path, sent, chunk_session.total));
            }
            json_err(StatusCode::BAD_REQUEST, err)
        }
    }
}

/// 原子提交已完成全部分片的大文件上传。
pub(super) async fn sftp_upload_complete(
    _auth: Authed,
    State(state): State<AppState>,
    IdPath((id, upload_id)): IdPath<(String, String)>,
) -> Response {
    let cs = match state.chunk_uploads.take(&upload_id, &id, true) {
        Ok(cs) => cs,
        Err(err) => return json_err(StatusCode::BAD_REQUEST, err),
    };
    lock(&state.transfers).remove(&upload_id);
    if cs.cancel.load(Ordering::Relaxed) {
        return json_err(StatusCode::BAD_REQUEST, "上传已取消");
    }
    let state_task = state.clone();
    let cs_task = cs.clone();
    let result = block(move || {
        let (sess, key, _) = acquire_healthy_transfer_conn(&state_task, &cs_task.host_id)?;
        let size = sess.sftp().and_then(|s| s.stat(Path::new(&cs_task.staging_path))).map_err(|e| e.to_string())?.size;
        if size != Some(cs_task.total) {
            abort_staged_upload(&sess, &cs_task.staging_path);
            return Err("暂存文件大小不符，未替换目标文件，请重新上传。".to_string());
        }
        finalize_staged_upload(&sess, &cs_task.staging_path, &cs_task.target_path, cs_task.target_mode)
            .map_err(|err| err.to_string())?;
        state_task.transfer_pool.checkin(key, sess);
        Ok(())
    })
    .await;
    match result {
        Ok(()) => {
            state.hub.dir_cache().invalidate_host(&cs.host_id);
            emit_transfer_event(&state.hub, TransferEvent::done(&cs.upload_id, &cs.session_id, "upload", &cs.filename, &cs.remote_path, cs.total, cs.total, DEFAULT_PARALLEL_WORKERS));
            json_ok(json!({"tid": cs.upload_id, "bytes": cs.total}))
        }
        Err(err) => {
            let sent = cs.transferred.load(Ordering::Relaxed);
            emit_transfer_event(&state.hub, TransferEvent::error(&cs.upload_id, &cs.session_id, "upload", &cs.filename, &cs.remote_path, sent, cs.total, err.clone()));
            json_err(StatusCode::BAD_REQUEST, err)
        }
    }
}

/// 取消并清理分片上传暂存文件。
pub(super) async fn sftp_upload_abort(
    _auth: Authed,
    State(state): State<AppState>,
    IdPath((id, upload_id)): IdPath<(String, String)>,
) -> Response {
    let cs = match state.chunk_uploads.take(&upload_id, &id, false) {
        Ok(cs) => cs,
        Err(err) => return json_err(StatusCode::BAD_REQUEST, err),
    };
    cs.cancel.store(true, Ordering::Relaxed);
    lock(&state.transfers).remove(&upload_id);
    let sent = cs.transferred.load(Ordering::Relaxed);
    emit_transfer_event(&state.hub, TransferEvent::cancelled(&cs.upload_id, &cs.session_id, "upload", &cs.filename, &cs.remote_path, sent, cs.total));
    let state_task = state.clone();
    let host_id = cs.host_id.clone();
    let staging = cs.staging_path.clone();
    let _ = block(move || {
        if let Ok((sess, key, _)) = acquire_healthy_transfer_conn(&state_task, &host_id) {
            abort_staged_upload(&sess, &staging);
            state_task.transfer_pool.checkin(key, sess);
        }
        Ok(())
    })
    .await;
    state.hub.dir_cache().invalidate_host(&cs.host_id);
    json_ok(json!(true))
}
