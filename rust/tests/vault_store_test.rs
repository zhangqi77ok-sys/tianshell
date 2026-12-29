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
