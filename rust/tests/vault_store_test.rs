use serde_json::json;
use tempfile::tempdir;
use tianshell_core::store::{HostStore, SettingsStore, SnippetStore};
use tianshell_core::types::{AppSettings, AuthType, HostRecord, Snippet};
use tianshell_core::vault::{load_or_create_master_key, open, seal};

#[test]
fn test_vault_key_and_crypto() {
    let dir = tempdir().unwrap();
    let key_file = dir.path().join("vault.key");

    let key1 = load_or_create_master_key(&key_file).unwrap();
    assert_eq!(key1.len(), 32);

    let key2 = load_or_create_master_key(&key_file).unwrap();
    assert_eq!(key1, key2);
    #[cfg(not(windows))]
    {
        let bytes = std::fs::read(&key_file).unwrap();
        assert!(bytes.starts_with(b"TS1R"), "POSIX vault.key should use the Node TS1R raw format");
    }

    let secret = "super-secret-password-123!";
    let sealed = seal(&key1, secret).unwrap();
    assert!(sealed.starts_with("v1:"));

    let opened = open(&key1, &sealed).unwrap();
    assert_eq!(opened, secret);

    let tampered = format!("{}tampered", &sealed[..sealed.len() - 4]);
    assert!(open(&key1, &tampered).is_err());
}

#[test]
fn test_host_store_crud_and_cycle() {
    let dir = tempdir().unwrap();
    let key_file = dir.path().join("vault.key");
    let hosts_file = dir.path().join("hosts.json");

    let key = load_or_create_master_key(&key_file).unwrap();
    let mut store = HostStore::load(&hosts_file, key).unwrap();

    let h1 = store
        .save(HostRecord {
            id: String::new(),
            alias: "bastion".to_string(),
            host: "1.1.1.1".to_string(),
            port: 22,
            username: "root".to_string(),
            auth_type: AuthType::Password,
            secret: store.seal_secret("pw1").unwrap(),
            passphrase: None,
            sudo: Default::default(),
            group_id: None,
            jump_host_id: None,
            tags: vec!["jump".to_string()],
            notes: None,
            fingerprint: None,
            created_at: String::new(),
            updated_at: String::new(),
        })
        .unwrap();
    assert!(!h1.id.is_empty());

    let h2 = store
        .save(HostRecord {
            id: String::new(),
            alias: "inner-db".to_string(),
            host: "10.0.0.2".to_string(),
            port: 22,
            username: "pg".to_string(),
            auth_type: AuthType::Password,
            secret: store.seal_secret("pw2").unwrap(),
            passphrase: None,
            sudo: Default::default(),
            group_id: None,
            jump_host_id: Some(h1.id.clone()),
            tags: vec![],
            notes: None,
            fingerprint: None,
            created_at: String::new(),
            updated_at: String::new(),
        })
        .unwrap();

    assert_eq!(store.list().len(), 2);

    // 尝试将 h1 的 jump_host_id 指向 h2，制造环路，应报错
    let mut cyclic_h1 = h1.clone();
    cyclic_h1.jump_host_id = Some(h2.id.clone());
    assert!(store.save(cyclic_h1).is_err());

    assert!(store.remember_fingerprint(&h1.id, "first").unwrap());
    assert!(store.remember_fingerprint(&h1.id, "other").is_err());
    assert!(store.remember_fingerprint("missing", "other").is_err());

    // 删除测试
    assert!(store.delete(&h1.id).is_err());
    assert_eq!(store.list().len(), 2);
    assert!(store.delete(&h2.id).unwrap());
    assert_eq!(store.list().len(), 1);
}

#[test]
fn test_snippet_and_settings_store() {
    let dir = tempdir().unwrap();
    let s_file = dir.path().join("snippets.json");
    let cfg_file = dir.path().join("settings.json");

    let mut snippets = SnippetStore::load(&s_file).unwrap();
    let s = snippets
        .save(Snippet {
            id: String::new(),
            name: "Check disk".to_string(),
            category: "disk".to_string(),
            command: "df -h".to_string(),
            description: None,
            created_at: String::new(),
        })
        .unwrap();
    assert_eq!(snippets.list().len(), 1);
    assert_eq!(snippets.list()[0].id, s.id);

    let mut settings = SettingsStore::load(&cfg_file).unwrap();
    assert_eq!(settings.get().theme, "dark");
    assert_eq!(settings.get().font_family, "");
    settings
        .update(AppSettings {
            monitor_interval_ms: 1000,
            theme: "light".to_string(),
            font_size: 16,
            font_family: "JetBrains Mono".to_string(),
            show_hidden_files: false,
            ..AppSettings::default()
        })
        .unwrap();
    assert_eq!(settings.get().theme, "light");
    assert_eq!(settings.get().font_family, "JetBrains Mono");
    assert!(settings
        .apply_patch(&serde_json::json!({ "fontFamily": "Bad;Font" }))
        .is_err());
    settings
        .apply_patch(&serde_json::json!({ "fontFamily": "  Sarasa Term SC  " }))
        .unwrap();
    assert_eq!(settings.get().font_family, "Sarasa Term SC");
}

#[test]
fn loads_node_hosts_json_without_leaking_secrets() {
    let dir = tempdir().unwrap();
    let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
    let sealed = seal(&key, "s3cret").unwrap();
    let hosts_file = dir.path().join("hosts.json");
    std::fs::write(
        &hosts_file,
        format!(
            r#"{{
  "version": 1,
  "hosts": [{{
    "id": "h1",
    "alias": "box",
    "host": "10.0.0.8",
    "port": 22,
    "username": "root",
    "authType": "password",
    "secret": "{sealed}",
    "passphrase": null,
    "fingerprint": null,
    "groupId": null,
    "jumpHostId": null,
    "tags": ["lab"],
    "notes": "from node",
    "createdAt": "2020-01-01T00:00:00.000Z",
    "updatedAt": "2020-01-01T00:00:00.000Z"
  }}],
  "groups": [{{"id": "g1", "name": "研发", "parentId": null, "order": 1}}]
}}"#
        ),
    )
    .unwrap();
    let store = HostStore::load(&hosts_file, key).unwrap();
    assert_eq!(store.open_secret(&store.list()[0].secret).unwrap(), "s3cret");
    let public = serde_json::to_string(&store.list_public()).unwrap();
    assert!(public.contains("box"));
    assert!(!public.contains("s3cret"));
    assert!(!public.contains(&sealed));
    assert_eq!(store.list_groups_sorted()[0].name, "研发");
}

#[test]
fn test_group_rename_keeps_id_and_rejects_duplicates() {
    let dir = tempdir().unwrap();
    let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
    let mut store = HostStore::load(dir.path().join("hosts.json"), key).unwrap();
    let first = store.save_group("研发", None).unwrap();
    let err = store.save_group("研发", None).unwrap_err();
    assert!(err.to_string().contains("研发"));
    let renamed = store.save_group_draft(&json!({ "id": first.id, "name": "运维" })).unwrap();
    assert_eq!(renamed.id, first.id);
    assert_eq!(renamed.name, "运维");
    assert_eq!(store.list_groups().len(), 1);
}

#[test]
fn test_move_host_between_groups_and_ungroup() {
    let dir = tempdir().unwrap();
    let file = dir.path().join("hosts.json");
    let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
    let mut store = HostStore::load(&file, key).unwrap();
    let dev = store.save_group("研发", None).unwrap();
    let ops = store.save_group("运维", None).unwrap();
    let host = store
        .save_draft(&json!({
            "alias": "app-1",
            "host": "10.0.0.9",
            "username": "root",
            "authType": "password",
            "secret": "pw",
            "allowCredentialRead": true
        }))
        .unwrap();
    assert_eq!(host.group_id, None);

    let moved = store.set_host_group(&host.id, Some(&dev.id)).unwrap();
    assert_eq!(moved.group_id.as_deref(), Some(dev.id.as_str()));
    assert!(moved.allow_credential_read);

    let same = store.set_host_group(&host.id, Some(&dev.id)).unwrap();
    assert_eq!(same.group_id, moved.group_id);
    assert_eq!(same.updated_at, moved.updated_at);

    let moved_ops = store.set_host_group(&host.id, Some(&ops.id)).unwrap();
    assert_eq!(moved_ops.group_id.as_deref(), Some(ops.id.as_str()));
    let reloaded = HostStore::load(&file, key).unwrap();
    assert_eq!(reloaded.list_public()[0].group_id.as_deref(), Some(ops.id.as_str()));

    assert!(store.set_host_group(&host.id, Some("missing-group")).is_err());
    assert!(store.set_host_group("missing-host", Some(&dev.id)).is_err());

    let ungrouped = store.set_host_group(&host.id, None).unwrap();
    assert_eq!(ungrouped.group_id, None);
    let reloaded = HostStore::load(&file, key).unwrap();
    assert_eq!(reloaded.list_public()[0].group_id, None);

    let host2 = store
        .save_draft(&json!({
            "alias": "app-2",
            "host": "10.0.0.10",
            "username": "root",
            "authType": "password",
            "secret": "pw2"
        }))
        .unwrap();
    let batch = store
        .set_hosts_group(&[host.id.clone(), host2.id.clone(), host.id.clone()], Some(&dev.id))
        .unwrap();
    assert_eq!(batch.len(), 2);
    assert!(batch.iter().all(|h| h.group_id.as_deref() == Some(dev.id.as_str())));
    assert!(store.set_hosts_group(&[host.id.clone(), "missing".into()], Some(&ops.id)).is_err());
    let reloaded = HostStore::load(&file, key).unwrap();
    assert!(reloaded.list_public().iter().all(|h| h.group_id.as_deref() == Some(dev.id.as_str())));
}

#[test]
fn test_group_nesting_depth_cycle_reorder_delete_and_batch_delete_hosts() {
    let dir = tempdir().unwrap();
    let file = dir.path().join("hosts.json");
    let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
    let mut store = HostStore::load(&file, key).unwrap();

    // 3 层嵌套合法，第 4 层拒绝
    let g1 = store.save_group("生产", None).unwrap();
    let g2 = store.save_group("华东", Some(g1.id.clone())).unwrap();
    let g3 = store.save_group("上海", Some(g2.id.clone())).unwrap();
    assert!(store.save_group("浦东", Some(g3.id.clone())).is_err());
    let g4 = store.save_group("测试", None).unwrap();

    // 防环与深度限制
    assert!(store.reorder_groups(&[], Some(&g1.id), Some(Some(&g2.id))).is_err());
    assert!(store.reorder_groups(&[], Some(&g1.id), Some(Some(&g4.id))).is_err()); // g1 子树高 2，移到 g4 下会达到 4 层

    // 同级排序（测试排到生产前）
    let sorted = store
        .reorder_groups(&[g4.id.clone(), g1.id.clone()], None, None)
        .unwrap();
    let roots: Vec<_> = sorted.iter().filter(|g| g.parent_id.is_none()).map(|g| g.name.as_str()).collect();
    assert_eq!(roots, vec!["测试", "生产"]);

    // 移动叶子子分组到另一顶级分组下
    store.reorder_groups(&[g3.id.clone()], Some(&g3.id), Some(Some(&g4.id))).unwrap();
    assert_eq!(
        store.list_groups().iter().find(|g| g.id == g3.id).unwrap().parent_id.as_deref(),
        Some(g4.id.as_str())
    );

    // 删除父分组时，直接子分组上移一级，直接主机归回未分组
    let h1 = store
        .save_draft(&json!({"alias":"a","host":"10.0.0.1","username":"root","authType":"password","secret":"pw","groupId":g1.id}))
        .unwrap();
    let h2 = store
        .save_draft(&json!({"alias":"b","host":"10.0.0.2","username":"root","authType":"password","secret":"pw","jumpHostId":h1.id,"groupId":g2.id}))
        .unwrap();
    store.delete_group(&g1.id).unwrap();
    assert_eq!(store.list_groups().iter().find(|g| g.id == g2.id).unwrap().parent_id, None);
    assert_eq!(store.list_public().iter().find(|h| h.id == h1.id).unwrap().group_id, None);
    assert_eq!(store.list_public().iter().find(|h| h.id == h2.id).unwrap().group_id.as_deref(), Some(g2.id.as_str()));

    // 未一同删除的主机必须保留原跳板，不能悄悄改成直连。
    assert!(store.delete_hosts(&[h1.id.clone(), h1.id.clone()]).is_err());
    let disk = HostStore::load(&file, key).unwrap();
    for view in [&store, &disk] {
        assert_eq!(view.list().len(), 2);
        assert!(view.list().iter().any(|h| h.jump_host_id.as_ref() == Some(&h1.id)));
    }
    assert_eq!(store.delete_hosts(&[h1.id.clone(), h1.id, h2.id]).unwrap(), 2);
    assert!(HostStore::load(&file, key).unwrap().list().is_empty());
}

#[test]
fn test_group_name_unique_within_same_parent() {
    let dir = tempdir().unwrap();
    let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
    let mut store = HostStore::load(dir.path().join("hosts.json"), key).unwrap();

    let prod = store.save_group("生产", None).unwrap();
    let test_g = store.save_group("测试", None).unwrap();
    let prod_east = store.save_group("华东", Some(prod.id.clone())).unwrap();
    // 不同父分组下允许同名
    let test_east = store.save_group("华东", Some(test_g.id.clone())).unwrap();
    assert_ne!(prod_east.id, test_east.id);
    // 同一父分组下拒绝重名（忽略大小写）
    assert!(store.save_group("华东", Some(prod.id.clone())).is_err());
    let prod_south = store.save_group("华南", Some(prod.id.clone())).unwrap();
    assert!(store.save_group_draft(&json!({ "id": prod_south.id, "name": "华东" })).is_err());
    // 跨父分组移动导致同级重名时拒绝
    assert!(store.reorder_groups(&[], Some(&test_east.id), Some(Some(&prod.id))).is_err());
    // 删除父分组导致子分组上移与上级重名时拒绝且不破坏原结构
    let _root_east = store.save_group("华东", None).unwrap();
    assert!(store.delete_group(&prod.id).is_err());
    assert!(store.list_groups().iter().any(|g| g.id == prod.id));
    assert_eq!(
        store.list_groups().iter().find(|g| g.id == prod_east.id).unwrap().parent_id.as_deref(),
        Some(prod.id.as_str())
    );
}

/// 覆盖旧主机默认值、加密保存、保留及显式清除。
#[test]
fn sudo_store_roundtrip() {
    let dir = tempdir().unwrap();
    let file = dir.path().join("hosts.json");
    let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
    let mut store = HostStore::load(&file, key).unwrap();
    let mut draft = json!({"alias":"demo","host":"example.org","username":"ops","authType":"password","secret":"login-only"});
    let host = store.save_draft(&draft).unwrap();
    let public = serde_json::to_value(&host).unwrap();
    assert_eq!(public["allowCredentialRead"], false);
    assert_eq!(public["autoSudo"], true);
    draft["id"] = json!(host.id);
    draft["sudoUsername"] = json!("admin");
    draft["sudoPassword"] = json!("different-sudo-test");
    draft["allowCredentialRead"] = json!(true);
    let public = serde_json::to_value(store.save_draft(&draft).unwrap()).unwrap();
    assert_eq!(public["hasSudoPassword"], true);
    assert_eq!(public["allowCredentialRead"], true);
    assert!(!public.to_string().contains("different-sudo-test"));
    assert!(!std::fs::read_to_string(&file).unwrap().contains("different-sudo-test"));
    let mut store = HostStore::load(&file, key).unwrap();
    draft["sudoPassword"] = json!("");
    assert_eq!(serde_json::to_value(store.save_draft(&draft).unwrap()).unwrap()["hasSudoPassword"], true);
    draft["clearSudoPassword"] = json!(true);
    assert_eq!(serde_json::to_value(store.save_draft(&draft).unwrap()).unwrap()["hasSudoPassword"], false);
}

#[test]
fn stale_settings_cannot_replace_new_policy_or_publish_failed_edit() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("settings.json");
    let mut first = SettingsStore::load(&path).unwrap();
    let mut stale = SettingsStore::load(&path).unwrap();
    first.apply_patch(&json!({"mcpPolicy":"paused"})).unwrap();
    let before = stale.get().clone();
    assert!(stale.apply_patch(&json!({"fontSize":19})).is_err());
    assert_eq!(stale.get(), &before);
    assert_eq!(SettingsStore::load(&path).unwrap().get().mcp_policy, "paused");
}

#[test]
fn recover_previous_snippets_and_reject_future_host_version() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("snippets.json");
    let mut store = SnippetStore::load(&path).unwrap();
    for name in ["one", "two"] {
        store.save_draft(&json!({"name":name,"command":"pwd"})).unwrap();
    }
    std::fs::write(&path, "{").unwrap();
    assert_eq!(SnippetStore::load(&path).unwrap().list()[0].name, "one");
    let hosts = dir.path().join("hosts.json");
    std::fs::write(&hosts, r#"{"version":99}"#).unwrap();
    assert!(HostStore::load(&hosts, [1;32]).is_err());
}

#[test]
fn concurrent_key_creation_returns_one_key() {
    let dir = tempdir().unwrap();
    let barrier = std::sync::Barrier::new(12);
    std::thread::scope(|scope| {
        let workers: Vec<_> = (0..12).map(|_| scope.spawn(|| {
            barrier.wait();
            load_or_create_master_key(&dir.path().join("vault.key")).unwrap()
        })).collect();
        let keys: Vec<_> = workers.into_iter().map(|w| w.join().unwrap()).collect();
        assert!(keys.iter().all(|key| key == &keys[0]));
    });
}

#[test]
fn groups_reject_cycles_and_reparent_on_delete() {
    let dir = tempdir().unwrap();
    let mut hosts = HostStore::load(dir.path().join("hosts.json"), [0;32]).unwrap();
    let a = hosts.save_group("a", None).unwrap();
    let b = hosts.save_group("b", Some(a.id.clone())).unwrap();
    assert!(hosts.save_group_draft(&json!({"name":"a","id":a.id,"parentId":b.id})).is_err());
    hosts.delete_group(&a.id).unwrap();
    assert_eq!(hosts.list_groups()[0].parent_id, None);
}

#[test]
fn empty_history_and_bom_settings_remain_readable() {
    let dir = tempdir().unwrap();
    let history = dir.path().join("command-history.json");
    std::fs::write(&history, "").unwrap();
    assert!(tianshell_core::history::CommandHistory::open(history).is_ok());
    let settings = dir.path().join("settings.json");
    std::fs::write(&settings, "\u{feff}{\"theme\":\"light\",\"mcpPolicy\":\"paused\"}").unwrap();
    assert_eq!(SettingsStore::load(settings).unwrap().get().mcp_policy, "paused");
}


#[test]
fn invalid_settings_never_grant_full_access() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("settings.json");
    let mut settings = SettingsStore::load(&path).unwrap();
    settings.apply_patch(&json!({"mcpPolicy":"paused"})).unwrap();
    assert!(settings.apply_patch(&json!({"mcpPolicy":"invalid"})).is_err());
    assert_eq!(settings.get().mcp_policy, "paused");
    for value in [json!({"mcpPolicy":"invalid"}), json!({"fontFamily":"Bad;Font"})] {
        std::fs::write(&path, value.to_string()).unwrap();
        assert!(SettingsStore::load(&path).is_err());
    }
}

#[test]
fn group_conflict_does_not_pop_an_existing_group() {
    let dir = tempdir().unwrap();
    let path = dir.path().join("hosts.json");
    let key = load_or_create_master_key(&dir.path().join("vault.key")).unwrap();
    let mut first = HostStore::load(&path, key).unwrap();
    let original = first.save_group("original", None).unwrap();
    let mut stale = HostStore::load(&path, key).unwrap();
    first.save_group("other", None).unwrap();
    assert!(stale.save_group("stale", None).is_err());
    assert_eq!(stale.list_groups().len(), 1);
    assert_eq!(stale.list_groups()[0].id, original.id);
}

#[test]
fn group_max_order_and_same_named_child_are_safe() {
    let dir = tempdir().unwrap();
    let mut store = HostStore::load(dir.path().join("hosts.json"), [0; 32]).unwrap();
    let root = store.save_group_draft(&json!({"name":"same","order":i32::MAX})).unwrap();
    assert!(store.save_group("next", None).is_err());
    let child = store.save_group("same", Some(root.id.clone())).unwrap();
    store.delete_group(&root.id).unwrap();
    assert_eq!(store.list_groups()[0].id, child.id);
}
