//! MCP 参数检查和返回格式共用工具目录，避免接口文档与实现脱节。
use serde_json::{json, Value};

/// 补齐支持绑定的工具、限制项和已有参数的可空语义。
pub(super) fn schema(name: &str, mut schema: Value) -> Value {
    schema["additionalProperties"] = json!(false);
    let props = &mut schema["properties"];
    if name.starts_with("sftp_") || matches!(name, "remote_grep" | "remote_find" | "start_command") {
        props["binding"] = json!({"type":"string","description":"项目绑定名称、ID 或本地路径"});
    }
    if name == "set_host_note" {
        props["notes"]["type"] = json!(["string","null"]);
    }
    if name == "add_host" {
        props["group_id"] = json!({"type":"string","description":"已有分组 ID，也可改用 group 指定名称"});
    }
    if name == "cancel_command" {
        props["host"] = json!({"type":"string","description":"选定要中断的唯一终端所属主机"});
    }
    for field in ["timeout_seconds", "max_bytes", "max_files", "max_concurrency"] {
        if let Some(spec) = props.get_mut(field) {
            spec["minimum"] = json!(1);
        }
    }
    if let Some(timeout) = props.get_mut("timeout_seconds") {
        timeout["maximum"] = json!(120);
    }
    if name == "set_host_note" { schema["required"] = json!(["host","notes"]); }
    if name == "save_binding" {
        schema["required"] = json!(["host","local_path","remote_path"]);
    }
    if schema["properties"].get("binding").is_some() {
        if let Some(required) = schema["required"].as_array_mut() {
            let direct = required.clone();
            required.retain(|v| *v != "host" && !(name == "sftp_transfer" && matches!(v.as_str(), Some("remote_path" | "local_path"))));
            if direct.len() != required.len() {
                schema["anyOf"] = json!([{"required":direct},{"required":["binding"]}]);
            }
        }
    }
    schema
}

/// 保留旧版调用使用的别名；同一参数出现两个不同的值时拒绝猜测。
fn normalize(name: &str, input: &mut Value, schema: &Value) -> Result<(), String> {
    let fields = input.as_object_mut().ok_or("工具参数应为对象，请检查 arguments。")?;
    for (alias, key) in [
        ("jobId","job_id"), ("remoteHost","remote_host"), ("localPort","local_port"),
        ("remotePort","remote_port"), ("groupId","group_id"), ("jumpHost","jump_host"),
        ("testConnection","test_connection"), ("privateKey","private_key"), ("authType","auth_type"),
        ("privateKeyPath","private_key_path"), ("contentBase64","content_base64"),
        ("localPath","local_path"), ("remotePath","remote_path"), ("oldPath","old_path"),
        ("newPath","new_path"), ("secret","password"), ("q","query"),
    ] {
        if schema["properties"].get(key).is_none() { continue; }
        if let Some(value) = fields.remove(alias) {
            if fields.get(key).is_some_and(|old| old != &value) {
                return Err(format!("{name} 的 {key} 和 {alias} 冲突，请只传一个。"));
            }
            fields.insert(key.into(), value);
        }
    }
    Ok(())
}

/// 校验工具声明中的基础类型、数组成员、枚举及数值范围。
fn accepts(spec: &Value, value: &Value) -> bool {
    let matches_type = match spec["type"].as_str() {
        Some("string") => value.is_string(),
        Some("integer") => value.as_u64().is_some(),
        Some("boolean") => value.is_boolean(),
        Some("array") => value.as_array().is_some_and(|items| items.iter().all(|v| accepts(&spec["items"], v))),
        Some("number") => value.is_number(),
        _ => value.is_null() || value.is_string(),
    };
    matches_type && spec["enum"].as_array().is_none_or(|choices| choices.contains(value))
        && spec["minimum"].as_u64().is_none_or(|min| value.as_u64().is_some_and(|n| n >= min))
        && spec["maximum"].as_u64().is_none_or(|max| value.as_u64().is_some_and(|n| n <= max))
}

/// 在选择终端、发出命令或写文件之前验证全部输入。
pub(super) fn validate(catalog: &Value, params: &mut Value) -> Result<(), String> {
    let name = params["name"].as_str().ok_or("请提供工具名。")?.to_owned();
    let tool = catalog["tools"].as_array().and_then(|tools| tools.iter().find(|t| t["name"] == name))
        .ok_or("工具名未注册，请刷新工具列表后重试。")?;
    let spec = &tool["inputSchema"];
    let mut args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
    normalize(&name, &mut args, spec)?;
    for (key, value) in args.as_object().ok_or("请检查工具参数。")? {
        let field = spec["properties"].get(key).ok_or_else(|| format!("工具 {name} 不支持 {key}，请检查参数拼写。"))?;
        if !accepts(field, value) {
            return Err(format!("请检查 {name} 参数 {key} 的类型、取值和范围。"));
        }
    }
    let complete = |s: &Value| s["required"].as_array().is_none_or(|keys|
        keys.iter().filter_map(Value::as_str).all(|k| args.get(k).is_some()));
    if !complete(spec) || spec["anyOf"].as_array().is_some_and(|options| !options.iter().any(complete)) {
        return Err(format!("工具 {name} 缺少必填参数，请对照工具说明补齐。"));
    }
    params["arguments"] = args;
    Ok(())
}

/// 旧版文本继续保留，结构化响应按成功与失败互斥声明。
pub(super) fn output_schema() -> Value {
    json!({
        "type":"object", "required":["ok"],
        "properties":{
            "ok":{"type":"boolean"}, "data":{},
            "error":{"type":"object",
                "required":["code","category","retryable","sideEffect","message"],
                "properties":{
                    "code":{"type":"string"}, "category":{"type":"string"},
                    "retryable":{"type":"boolean"}, "sideEffect":{"type":"string"},
                    "message":{"type":"string"}
                }
            }
        },
        "oneOf":[
            {"properties":{"ok":{"const":true}}, "required":["data"]},
            {"properties":{"ok":{"const":false}}, "required":["error"]}
        ]
    })
}

/// 仅从已脱敏的文本构建结构化结果，旧客户端仍可读取原 content。
pub(super) fn response(mut result: Value, invalid: bool) -> Value {
    let text = result["content"][0]["text"].as_str().unwrap_or("");
    let parsed = serde_json::from_str::<Value>(text).ok();
    result["structuredContent"] = if result["isError"] == true {
        let (code, category, effect) = if invalid {
            ("INVALID_ARGUMENT", "input", "none")
        } else {
            ("TOOL_FAILED", "execution", "unknown")
        };
        json!({"ok":false,"error":{"code":parsed.as_ref().and_then(|p|p["code"].as_str()).unwrap_or(code),
            "category":category,"sideEffect":effect,"retryable":false,"message":text}})
    } else {
        json!({"ok":true,"data":parsed.unwrap_or_else(|| json!(text))})
    };
    result
}
