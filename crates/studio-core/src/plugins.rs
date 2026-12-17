//! Trusted built-in plugin declarations and project-scoped host policy.
use crate::{Result, WorkspaceStore};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::{fs, io::Write};

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Operation {
    pub command: String,
    pub permission: String,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Manifest {
    pub id: String,
    pub label: String,
    pub name: String,
    pub version: String,
    pub host_api_version: u32,
    pub source: String,
    pub permissions: Vec<String>,
    pub operations: Vec<Operation>,
}
pub fn catalog() -> Vec<Manifest> {
    serde_json::from_str(include_str!("../../../src/plugins/builtins.json"))
        .expect("validated built-in catalog")
}
fn manifest(id: &str) -> Result<Manifest> {
    catalog()
        .into_iter()
        .find(|p| p.id == id && p.host_api_version == 1 && p.source == "builtin")
        .ok_or_else(|| "未知或不兼容的内置插件".into())
}
#[derive(Clone, Debug, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Override {
    pub enabled: Option<bool>,
    #[serde(default)]
    pub permissions: BTreeMap<String, bool>,
}
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    pub project_id: String,
    pub overrides: BTreeMap<String, Override>,
}
#[derive(Serialize, Deserialize)]
struct Document {
    version: u32,
    #[serde(default)]
    projects: BTreeMap<String, BTreeMap<String, Override>>,
}
impl Default for Document {
    fn default() -> Self {
        Self {
            version: 1,
            projects: BTreeMap::new(),
        }
    }
}
impl WorkspaceStore {
    fn read_plugin_document(&self) -> Result<Document> {
        let path = self.path.with_file_name("plugins.json");
        match fs::metadata(&path) {
            Ok(meta) if meta.len() > 2 * 1024 * 1024 => {
                return Err("插件配置超出限制，已保留原文件".into())
            }
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Document::default()),
            Err(e) => return Err(e.to_string()),
            _ => {}
        }
        let document: Document =
            serde_json::from_slice(&fs::read(path).map_err(|e| e.to_string())?)
                .map_err(|_| "插件配置损坏，已保留原文件".to_string())?;
        if document.version != 1 {
            return Err("插件配置版本不兼容，已保留原文件".into());
        }
        Ok(document)
    }
    pub fn plugin_settings(&self, id: &str) -> Result<Settings> {
        let _guard = self.lock.lock().map_err(|_| "工作区锁不可用")?;
        if !self.read()?.projects.iter().any(|p| p.id == id) {
            return Err("项目不存在".into());
        }
        Ok(Settings {
            project_id: id.into(),
            overrides: self
                .read_plugin_document()?
                .projects
                .remove(id)
                .unwrap_or_default(),
        })
    }
    pub fn update_plugin(
        &self,
        id: &str,
        plugin_id: &str,
        enabled: Option<bool>,
        permission: Option<(&str, bool)>,
    ) -> Result<Settings> {
        let definition = manifest(plugin_id)?;
        if let Some((name, _)) = permission {
            if !definition.permissions.iter().any(|p| p == name) {
                return Err("插件未声明该权限".into());
            }
        }
        let _guard = self.lock.lock().map_err(|_| "工作区锁不可用")?;
        if !self.read()?.projects.iter().any(|p| p.id == id) {
            return Err("项目不存在".into());
        }
        let mut document = self.read_plugin_document()?;
        let entries = document.projects.entry(id.into()).or_default();
        let entry = entries.entry(plugin_id.into()).or_default();
        if let Some(value) = enabled {
            entry.enabled = Some(value);
        }
        if let Some((name, value)) = permission {
            entry.permissions.insert(name.into(), value);
        }
        let result = Settings {
            project_id: id.into(),
            overrides: entries.clone(),
        };
        let parent = self.path.parent().ok_or("配置路径无效")?;
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        let mut file = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
        serde_json::to_writer_pretty(file.as_file_mut(), &document).map_err(|e| e.to_string())?;
        file.write_all(b"\n").map_err(|e| e.to_string())?;
        file.as_file().sync_all().map_err(|e| e.to_string())?;
        file.persist(parent.join("plugins.json"))
            .map_err(|e| e.to_string())?;
        Ok(result)
    }
    pub fn require_plugin_permission(
        &self,
        id: &str,
        plugin_id: &str,
        permission: &str,
    ) -> Result<()> {
        let definition = manifest(plugin_id)?;
        if !definition.permissions.iter().any(|p| p == permission) {
            return Err("插件未声明该权限".into());
        }
        let settings = self.plugin_settings(id)?;
        if let Some(entry) = settings.overrides.get(plugin_id) {
            if entry.enabled == Some(false) {
                return Err("当前项目已停用该插件".into());
            }
            if entry.permissions.get(permission) == Some(&false) {
                return Err("当前项目已撤销该插件权限".into());
            }
        }
        Ok(())
    }
    pub fn plugin_capabilities(&self, id: &str) -> Result<Vec<Manifest>> {
        let settings = self.plugin_settings(id)?;
        Ok(catalog()
            .into_iter()
            .filter_map(|mut definition| {
                let entry = settings.overrides.get(&definition.id);
                if entry.and_then(|o| o.enabled) == Some(false) {
                    return None;
                }
                definition.permissions.retain(|permission| {
                    entry.and_then(|o| o.permissions.get(permission)) != Some(&false)
                });
                definition
                    .operations
                    .retain(|operation| definition.permissions.contains(&operation.permission));
                Some(definition)
            })
            .collect())
    }
    pub fn authorize_plugin(
        &self,
        id: &str,
        plugin_id: &str,
        operation: &str,
        args: &serde_json::Value,
    ) -> Result<()> {
        let definition = manifest(plugin_id)?;
        let op = definition
            .operations
            .iter()
            .find(|op| op.command == operation)
            .ok_or("插件未声明该操作")?;
        self.require_plugin_permission(id, plugin_id, &op.permission)?;
        // Snapshot plugins cannot repurpose their file capability for arbitrary source access.
        if plugin_id == "agent" {
            let path = args
                .get("relativePath")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            let allowed = if operation == "read_project_file_content" {
                [".tongyun/agent-session.json", ".agent/session.json"].contains(&path)
            } else {
                path == ".tongyun/audit-trail.md"
            };
            if !allowed {
                return Err("Agent 快照插件不允许访问该路径".into());
            }
        }
        Ok(())
    }
}
