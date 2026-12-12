//! Persistent list of projects and the Claude tabs of each project.

use serde::{Deserialize, Serialize};
use std::fs;
use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TabMeta {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub color: Option<String>,
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub permission_mode: Option<String>,
    #[serde(default)]
    pub effort: Option<String>,
    /// Sessions this tab used before a /clear (shown above the current one).
    #[serde(default)]
    pub past_sessions: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Project {
    pub id: String,
    pub name: String,
    pub path: String,
    pub last_opened: u64,
    #[serde(default)]
    pub tabs: Vec<TabMeta>,
    #[serde(default)]
    pub active_tab: Option<String>,
    #[serde(default)]
    pub open_files: Vec<String>,
}

/// A chat started from the home screen, outside any project. Lives in `<app_data>/quick/<id>`.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct QuickChat {
    pub id: String,
    pub created: u64,
    pub last_used: u64,
    pub tab: TabMeta,
}

#[derive(Serialize, Deserialize, Default)]
struct StoreFile {
    projects: Vec<Project>,
    #[serde(default)]
    quick_chats: Vec<QuickChat>,
}

pub struct Store {
    file: PathBuf,
    data: Mutex<StoreFile>,
}

pub fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

impl Store {
    pub fn load(dir: PathBuf) -> Self {
        let _ = fs::create_dir_all(&dir);
        let file = dir.join("projects.json");
        let data = fs::read_to_string(&file)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default();
        Store { file, data: Mutex::new(data) }
    }

    fn save(&self, data: &StoreFile) -> Result<(), String> {
        let json = serde_json::to_string_pretty(data).map_err(|e| e.to_string())?;
        let tmp = self.file.with_extension("json.tmp");
        fs::write(&tmp, json).map_err(|e| e.to_string())?;
        fs::rename(&tmp, &self.file).map_err(|e| e.to_string())
    }

    pub fn list(&self) -> Vec<Project> {
        let mut v = self.data.lock().unwrap().projects.clone();
        v.sort_by(|a, b| b.last_opened.cmp(&a.last_opened));
        v
    }

    pub fn get(&self, id: &str) -> Option<Project> {
        self.data.lock().unwrap().projects.iter().find(|p| p.id == id).cloned()
    }

    /// Adds a project for `path`, or returns the existing one with that path.
    pub fn add(&self, name: String, path: String) -> Result<Project, String> {
        let mut data = self.data.lock().unwrap();
        let norm = |p: &str| p.trim_end_matches(['/', '\\']).to_lowercase().replace('\\', "/");
        if let Some(p) = data.projects.iter_mut().find(|p| norm(&p.path) == norm(&path)) {
            p.last_opened = now_ms();
            let p = p.clone();
            self.save(&data)?;
            return Ok(p);
        }
        let p = Project {
            id: uuid::Uuid::new_v4().to_string(),
            name,
            path,
            last_opened: now_ms(),
            tabs: vec![],
            active_tab: None,
            open_files: vec![],
        };
        data.projects.push(p.clone());
        self.save(&data)?;
        Ok(p)
    }

    pub fn update<F: FnOnce(&mut Project)>(&self, id: &str, f: F) -> Result<Project, String> {
        let mut data = self.data.lock().unwrap();
        let p = data
            .projects
            .iter_mut()
            .find(|p| p.id == id)
            .ok_or("Proyecto no encontrado")?;
        f(p);
        let p = p.clone();
        self.save(&data)?;
        Ok(p)
    }

    pub fn remove(&self, id: &str) -> Result<(), String> {
        let mut data = self.data.lock().unwrap();
        data.projects.retain(|p| p.id != id);
        self.save(&data)
    }

    /// Quick chats, most recently used first.
    pub fn quick_list(&self) -> Vec<QuickChat> {
        let mut v = self.data.lock().unwrap().quick_chats.clone();
        v.sort_by(|a, b| b.last_used.cmp(&a.last_used));
        v
    }

    pub fn quick_get(&self, id: &str) -> Option<QuickChat> {
        self.data.lock().unwrap().quick_chats.iter().find(|q| q.id == id).cloned()
    }

    pub fn quick_upsert(&self, q: QuickChat) -> Result<(), String> {
        let mut data = self.data.lock().unwrap();
        match data.quick_chats.iter_mut().find(|x| x.id == q.id) {
            Some(x) => *x = q,
            None => data.quick_chats.push(q),
        }
        self.save(&data)
    }

    pub fn quick_remove(&self, id: &str) -> Result<(), String> {
        let mut data = self.data.lock().unwrap();
        data.quick_chats.retain(|q| q.id != id);
        self.save(&data)
    }
}
