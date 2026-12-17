use serde_json::json;
use std::fs;
use studio_core::{plugins, WorkspaceStore};
fn fixture() -> (tempfile::TempDir, WorkspaceStore, String, String) {
    let dir = tempfile::tempdir().unwrap();
    let store = WorkspaceStore::new(dir.path().join("workspace.json"));
    for name in ["alpha", "beta"] {
        fs::create_dir_all(dir.path().join(name)).unwrap();
        store.add(dir.path().join(name).to_str().unwrap()).unwrap();
    }
    let workspace = store.load().unwrap();
    let a = workspace.projects[0].id.clone();
    let b = workspace.projects[1].id.clone();
    (dir, store, a, b)
}
#[test]
fn default_and_persisted_state_are_project_scoped() {
    let (dir, store, a, b) = fixture();
    assert!(store
        .require_plugin_permission(&a, "dev", "dev.start")
        .is_ok());
    store.update_plugin(&a, "dev", Some(false), None).unwrap();
    assert!(store
        .require_plugin_permission(&a, "dev", "dev.start")
        .is_err());
    assert!(store
        .require_plugin_permission(&b, "dev", "dev.start")
        .is_ok());
    let reopened = WorkspaceStore::new(dir.path().join("workspace.json"));
    assert_eq!(
        reopened.plugin_settings(&a).unwrap().overrides["dev"].enabled,
        Some(false)
    );
    reopened.update_plugin(&a, "dev", Some(true), None).unwrap();
    assert!(store
        .require_plugin_permission(&a, "dev", "dev.start")
        .is_ok());
}
#[test]
fn revoked_permission_and_undeclared_operation_are_denied() {
    let (_dir, store, a, _) = fixture();
    assert!(store
        .authorize_plugin(&a, "api", "execute_sql_query", &json!({}))
        .is_err());
}
#[test]
fn permission_isolation_and_snapshot_path_confinement() {
    let (_dir, store, a, _) = fixture();
    store
        .update_plugin(&a, "api", None, Some(("http.send", false)))
        .unwrap();
    assert!(store
        .authorize_plugin(&a, "api", "send_http_request", &json!({}))
        .is_err());
    assert!(store
        .authorize_plugin(
            &a,
            "api",
            "read_project_file_content",
            &json!({"relativePath":"request.http"})
        )
        .is_ok());
    assert!(store
        .authorize_plugin(
            &a,
            "files",
            "read_project_file_content",
            &json!({"relativePath":"README.md"})
        )
        .is_ok());
    assert!(store
        .authorize_plugin(
            &a,
            "agent",
            "read_project_file_content",
            &json!({"relativePath":".tongyun/agent-session.json"})
        )
        .is_ok());
    assert!(store
        .authorize_plugin(
            &a,
            "agent",
            "read_project_file_content",
            &json!({"relativePath":".env"})
        )
        .is_err());
    assert!(store
        .authorize_plugin(
            &a,
            "agent",
            "write_project_file",
            &json!({"relativePath":"README.md"})
        )
        .is_err());
    assert!(store
        .update_plugin(&a, "files", None, Some(("dev.start", true)))
        .is_err());
    assert!(store
        .update_plugin("unknown", "files", Some(false), None)
        .is_err());
    assert!(store
        .update_plugin(&a, "untrusted", Some(true), None)
        .is_err());
}
#[test]
fn corrupt_or_future_settings_are_preserved_and_block_operations() {
    let (dir, store, a, _) = fixture();
    let file = dir.path().join("plugins.json");
    for content in ["not-json", "{\"version\":99,\"projects\":{}}"] {
        fs::write(&file, content).unwrap();
        assert!(store
            .require_plugin_permission(&a, "git", "git.commit")
            .is_err());
        assert!(store.update_plugin(&a, "git", Some(true), None).is_err());
        assert_eq!(fs::read_to_string(&file).unwrap(), content);
    }
}
#[test]
fn canonical_catalog_is_compatible_and_permissions_are_complete() {
    let catalog = plugins::catalog();
    assert_eq!(catalog.len(), 6);
    let mut ids = std::collections::HashSet::new();
    for p in catalog {
        assert!(ids.insert(p.id));
        assert_eq!(p.host_api_version, 1);
        assert_eq!(p.source, "builtin");
        for op in p.operations {
            assert!(p.permissions.contains(&op.permission));
        }
    }
}
#[test]
fn agent_capabilities_exclude_disabled_plugins_and_revoked_operations() {
    let (_dir, store, a, _) = fixture();
    store.update_plugin(&a, "git", Some(false), None).unwrap();
    store
        .update_plugin(&a, "api", None, Some(("http.send", false)))
        .unwrap();
    let catalog = store.plugin_capabilities(&a).unwrap();
    assert!(!catalog.iter().any(|p| p.id == "git"));
    let api = catalog.iter().find(|p| p.id == "api").unwrap();
    assert!(!api
        .operations
        .iter()
        .any(|op| op.command == "send_http_request"));
    assert!(api
        .operations
        .iter()
        .any(|op| op.command == "read_project_file_content"));
}
