//! Quick chats: conversations started from the home screen without a project.
//!
//! Each one runs Claude Code in its own folder under `<app_data>/quick/<id>`, so whatever
//! Claude writes stays with the chat. Converting it into a project moves that folder to the
//! chosen place and copies the transcript next to the new path so `--resume` finds it.

use crate::claude::{hide_window, Sessions};
use crate::store::{now_ms, Project, QuickChat, Store, TabMeta};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct QuickChatView {
    pub id: String,
    pub created: u64,
    pub last_used: u64,
    pub tab: TabMeta,
    /// Folder the chat runs in.
    pub path: String,
}

/// Claude Code's folder name for a working directory under `~/.claude/projects`.
pub fn encode_cwd(cwd: &str) -> String {
    cwd.trim_end_matches(['\\', '/'])
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect()
}

/// Moves a folder; falls back to copy + delete when a rename fails (other drive, or a handle
/// still open on Windows). Deleting the source is best effort: it only lives in app data.
pub fn move_dir(from: &Path, to: &Path) -> Result<(), String> {
    if let Some(parent) = to.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    if std::fs::rename(from, to).is_ok() {
        return Ok(());
    }
    copy_dir(from, to).map_err(|e| format!("No se pudo mover la carpeta del chat: {e}"))?;
    let _ = std::fs::remove_dir_all(from);
    Ok(())
}

fn copy_dir(from: &Path, to: &Path) -> std::io::Result<()> {
    std::fs::create_dir_all(to)?;
    for entry in std::fs::read_dir(from)? {
        let entry = entry?;
        let dest = to.join(entry.file_name());
        if entry.file_type()?.is_dir() {
            copy_dir(&entry.path(), &dest)?;
        } else {
            std::fs::copy(entry.path(), dest)?;
        }
    }
    Ok(())
}

fn quick_root(app: &AppHandle) -> Result<PathBuf, String> {
    Ok(app.path().app_data_dir().map_err(|e| e.to_string())?.join("quick"))
}

fn view(app: &AppHandle, q: QuickChat) -> Result<QuickChatView, String> {
    let path = quick_root(app)?.join(&q.id).to_string_lossy().to_string();
    Ok(QuickChatView { id: q.id, created: q.created, last_used: q.last_used, tab: q.tab, path })
}

fn notify(app: &AppHandle) {
    let _ = app.emit("quick-chats-changed", ());
}

#[tauri::command]
pub fn quick_list(app: AppHandle, store: State<Store>) -> Result<Vec<QuickChatView>, String> {
    store.quick_list().into_iter().map(|q| view(&app, q)).collect()
}

#[tauri::command]
pub fn quick_create(app: AppHandle, store: State<Store>, label: String) -> Result<QuickChatView, String> {
    let id = uuid::Uuid::new_v4().to_string();
    std::fs::create_dir_all(quick_root(&app)?.join(&id)).map_err(|e| e.to_string())?;
    let now = now_ms();
    let q = QuickChat {
        id: id.clone(),
        created: now,
        last_used: now,
        tab: TabMeta {
            id: format!("quick-{id}"),
            label,
            color: None,
            session_id: None,
            model: None,
            permission_mode: None,
            effort: None,
            past_sessions: vec![],
        },
    };
    store.quick_upsert(q.clone())?;
    notify(&app);
    view(&app, q)
}

#[tauri::command]
pub fn quick_save(app: AppHandle, store: State<Store>, id: String, tab: TabMeta) -> Result<(), String> {
    let mut q = store.quick_get(&id).ok_or("Chat no encontrado")?;
    q.tab = tab;
    q.last_used = now_ms();
    store.quick_upsert(q)?;
    notify(&app);
    Ok(())
}

#[tauri::command]
pub fn quick_delete(
    app: AppHandle,
    store: State<Store>,
    sessions: State<Arc<Sessions>>,
    id: String,
) -> Result<(), String> {
    if let Some(q) = store.quick_get(&id) {
        sessions.stop(&q.tab.id);
    }
    store.quick_remove(&id)?;
    let _ = std::fs::remove_dir_all(quick_root(&app)?.join(&id));
    notify(&app);
    Ok(())
}

#[tauri::command]
pub fn quick_to_project(
    app: AppHandle,
    store: State<Store>,
    sessions: State<Arc<Sessions>>,
    id: String,
    parent: String,
    name: String,
    git_init: bool,
) -> Result<Project, String> {
    let name = name.trim();
    if name.is_empty() || name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) {
        return Err("Nombre de proyecto no válido".into());
    }
    let q = store.quick_get(&id).ok_or("Chat no encontrado")?;
    let dest = PathBuf::from(&parent).join(name);
    if dest.exists() && dest.read_dir().map(|mut d| d.next().is_some()).unwrap_or(true) {
        return Err(format!("La carpeta {} ya existe y no está vacía", dest.display()));
    }
    let src = quick_root(&app)?.join(&id);
    sessions.stop(&q.tab.id);
    if dest.exists() {
        let _ = std::fs::remove_dir(&dest);
    }
    if src.is_dir() {
        move_dir(&src, &dest)?;
    } else {
        std::fs::create_dir_all(&dest).map_err(|e| e.to_string())?;
    }

    // Copy the transcripts so Claude Code resumes them from the new folder.
    if let Some(home) = dirs::home_dir() {
        let projects = home.join(".claude").join("projects");
        let old_dir = projects.join(encode_cwd(&src.to_string_lossy()));
        let new_dir = projects.join(encode_cwd(&dest.to_string_lossy()));
        let ids = q.tab.session_id.iter().chain(q.tab.past_sessions.iter());
        for sid in ids {
            let f = old_dir.join(format!("{sid}.jsonl"));
            if f.is_file() {
                let _ = std::fs::create_dir_all(&new_dir);
                let _ = std::fs::copy(&f, new_dir.join(format!("{sid}.jsonl")));
            }
        }
    }

    if git_init {
        let mut cmd = Command::new("git");
        cmd.arg("init").current_dir(&dest);
        hide_window(&mut cmd);
        let _ = cmd.output();
    }

    let p = store.add(name.to_string(), dest.to_string_lossy().to_string())?;
    let tab = TabMeta { id: uuid::Uuid::new_v4().to_string(), ..q.tab };
    let tab_id = tab.id.clone();
    let p = store.update(&p.id, |p| {
        p.tabs.push(tab);
        p.active_tab = Some(tab_id);
    })?;
    store.quick_remove(&id)?;
    notify(&app);
    let _ = app.emit("projects-changed", ());
    Ok(p)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encode_cwd_matches_claude_code() {
        assert_eq!(encode_cwd("C:\\Users\\a b\\x"), "C--Users-a-b-x");
        assert_eq!(encode_cwd("C:\\Users\\a\\"), "C--Users-a");
    }

    #[test]
    fn move_dir_moves_tree() {
        let base = std::env::temp_dir().join(format!("celeste-quick-test-{}", uuid::Uuid::new_v4()));
        let from = base.join("from");
        std::fs::create_dir_all(from.join("sub")).unwrap();
        std::fs::write(from.join("sub").join("a.txt"), "hola").unwrap();
        let to = base.join("dest").join("proj");
        move_dir(&from, &to).unwrap();
        assert!(!from.exists());
        assert_eq!(std::fs::read_to_string(to.join("sub").join("a.txt")).unwrap(), "hola");
        let _ = std::fs::remove_dir_all(&base);
    }
}
