//! File system access for the editor: tree, read/write, watcher, quick-open list and text search.

use notify::{RecursiveMode, Watcher};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::{mpsc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, Emitter};

const MAX_TEXT: u64 = 8 * 1024 * 1024;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirEntry {
    name: String,
    path: String,
    is_dir: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileContent {
    content: String,
    binary: bool,
    too_large: bool,
    size: u64,
}

#[tauri::command]
pub fn fs_read_dir(path: String) -> Result<Vec<DirEntry>, String> {
    let mut out: Vec<DirEntry> = std::fs::read_dir(&path)
        .map_err(|e| e.to_string())?
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_string_lossy().to_string();
            if name == ".git" {
                return None;
            }
            let is_dir = e.file_type().map(|t| t.is_dir()).unwrap_or(false);
            Some(DirEntry { name, path: e.path().to_string_lossy().to_string(), is_dir })
        })
        .collect();
    out.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(out)
}

fn looks_binary(bytes: &[u8]) -> bool {
    bytes.iter().take(8192).any(|&b| b == 0)
}

#[tauri::command]
pub async fn fs_read_file(path: String) -> Result<FileContent, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let meta = std::fs::metadata(&path).map_err(|e| e.to_string())?;
        let size = meta.len();
        if size > MAX_TEXT {
            return Ok(FileContent { content: String::new(), binary: false, too_large: true, size });
        }
        let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
        if looks_binary(&bytes) {
            return Ok(FileContent { content: String::new(), binary: true, too_large: false, size });
        }
        let content = String::from_utf8(bytes).unwrap_or_else(|e| String::from_utf8_lossy(e.as_bytes()).to_string());
        Ok(FileContent { content, binary: false, too_large: false, size })
    })
    .await
    .map_err(|e| e.to_string())?
}

const MAX_DOC: u64 = 100 * 1024 * 1024;

/// Raw bytes of a document (PDF, DOCX, XLSX…) for the in-app viewers. Arrives in JS as an ArrayBuffer.
#[tauri::command]
pub async fn fs_read_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let size = std::fs::metadata(&path).map_err(|e| e.to_string())?.len();
        if size > MAX_DOC {
            return Err(format!("El archivo pesa {} MB; el máximo para abrirlo aquí es 100 MB.", size / 1024 / 1024));
        }
        std::fs::read(&path).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Write a document produced by the in-app editors (base64-encoded bytes).
#[tauri::command]
pub async fn fs_write_bytes(path: String, data: String) -> Result<(), String> {
    use base64::Engine;
    tauri::async_runtime::spawn_blocking(move || {
        let bytes = base64::engine::general_purpose::STANDARD.decode(data.as_bytes()).map_err(|e| e.to_string())?;
        // Write next to the target, then rename: a crash mid-write never leaves a half-written document.
        let tmp = format!("{path}.celeste-tmp");
        std::fs::write(&tmp, &bytes).map_err(|e| e.to_string())?;
        std::fs::rename(&tmp, &path).map_err(|e| {
            let _ = std::fs::remove_file(&tmp);
            format!("No se pudo guardar (¿está abierto en Word/Excel?): {e}")
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn fs_write_file(path: String, content: String) -> Result<(), String> {
    if let Some(parent) = Path::new(&path).parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    std::fs::write(&path, content).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn fs_create(path: String, dir: bool) -> Result<(), String> {
    let p = Path::new(&path);
    if p.exists() {
        return Err("Ya existe un archivo o carpeta con ese nombre".into());
    }
    if dir {
        std::fs::create_dir_all(p).map_err(|e| e.to_string())
    } else {
        if let Some(parent) = p.parent() {
            std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        std::fs::write(p, "").map_err(|e| e.to_string())
    }
}

#[tauri::command]
pub fn fs_rename(from: String, to: String) -> Result<(), String> {
    if Path::new(&to).exists() {
        return Err("Ya existe un archivo o carpeta con ese nombre".into());
    }
    std::fs::rename(&from, &to).map_err(|e| e.to_string())
}

/// Moves to the recycle bin instead of deleting permanently.
#[tauri::command]
pub fn fs_trash(path: String) -> Result<(), String> {
    trash::delete(&path).map_err(|e| e.to_string())
}

fn walker(root: &str) -> ignore::Walk {
    ignore::WalkBuilder::new(root)
        .hidden(false)
        .git_ignore(true)
        .git_global(true)
        .git_exclude(true)
        .require_git(false)
        .filter_entry(|e| e.file_name() != ".git" && e.file_name() != "node_modules")
        .build()
}

/// Every file of the project (respecting .gitignore), relative with forward slashes.
#[tauri::command]
pub async fn fs_list_files(root: String) -> Vec<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let base = PathBuf::from(&root);
        let mut out = Vec::new();
        for e in walker(&root).flatten() {
            if e.depth() == 0 {
                continue;
            }
            let is_dir = e.file_type().map(|t| t.is_dir()).unwrap_or(false);
            if let Ok(rel) = e.path().strip_prefix(&base) {
                let mut s = rel.to_string_lossy().replace('\\', "/");
                if is_dir {
                    s.push('/');
                }
                out.push(s);
            }
            if out.len() >= 50_000 {
                break;
            }
        }
        out
    })
    .await
    .unwrap_or_default()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    path: String,
    line: usize,
    col: usize,
    len: usize,
    text: String,
}

#[tauri::command]
pub async fn fs_search(
    root: String,
    query: String,
    regex: bool,
    case_sensitive: bool,
    whole_word: bool,
) -> Result<Vec<SearchHit>, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let mut pat = if regex { query.clone() } else { regex::escape(&query) };
        if whole_word {
            pat = format!(r"\b{pat}\b");
        }
        let re = regex::RegexBuilder::new(&pat)
            .case_insensitive(!case_sensitive)
            .build()
            .map_err(|e| format!("Expresión no válida: {e}"))?;
        let mut hits = Vec::new();
        for e in walker(&root).flatten() {
            if !e.file_type().map(|t| t.is_file()).unwrap_or(false) {
                continue;
            }
            let Ok(meta) = e.metadata() else { continue };
            if meta.len() > 2 * 1024 * 1024 {
                continue;
            }
            let mut f = match std::fs::File::open(e.path()) {
                Ok(f) => f,
                Err(_) => continue,
            };
            let mut bytes = Vec::new();
            if f.read_to_end(&mut bytes).is_err() || looks_binary(&bytes) {
                continue;
            }
            let text = String::from_utf8_lossy(&bytes);
            for (i, line) in text.lines().enumerate() {
                if let Some(m) = re.find(line) {
                    let start = line[..m.start()].chars().count();
                    let shown: String = line.chars().take(300).collect();
                    hits.push(SearchHit {
                        path: e.path().to_string_lossy().to_string(),
                        line: i + 1,
                        col: start + 1,
                        len: m.as_str().chars().count(),
                        text: shown,
                    });
                    if hits.len() >= 3000 {
                        return Ok(hits);
                    }
                }
            }
        }
        Ok(hits)
    })
    .await
    .map_err(|e| e.to_string())?
}

// ───────────────────────── Watcher ─────────────────────────

#[derive(Default)]
pub struct Watchers {
    map: Mutex<HashMap<String, notify::RecommendedWatcher>>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct FsChange {
    paths: Vec<String>,
    git: bool,
}

impl Watchers {
    /// Watches `root` recursively and emits batched `fs-change` events to `window`.
    pub fn watch(&self, app: AppHandle, window: String, root: String) -> Result<(), String> {
        let (tx, rx) = mpsc::channel::<notify::Result<notify::Event>>();
        let mut watcher = notify::recommended_watcher(tx).map_err(|e| e.to_string())?;
        watcher.watch(Path::new(&root), RecursiveMode::Recursive).map_err(|e| e.to_string())?;
        self.map.lock().unwrap().insert(window.clone(), watcher);

        std::thread::spawn(move || {
            let mut pending: HashSet<String> = HashSet::new();
            let mut git = false;
            loop {
                match rx.recv_timeout(Duration::from_millis(250)) {
                    Ok(Ok(ev)) => {
                        for p in ev.paths {
                            let s = p.to_string_lossy().to_string();
                            let norm = s.replace('\\', "/");
                            if norm.contains("/.git/") || norm.ends_with("/.git") {
                                if norm.ends_with("/index") || norm.ends_with("/HEAD") || norm.contains("/refs/") {
                                    git = true;
                                }
                                continue;
                            }
                            if norm.contains("/node_modules/") || norm.contains("/target/") {
                                continue;
                            }
                            pending.insert(s);
                        }
                    }
                    Ok(Err(_)) => {}
                    Err(mpsc::RecvTimeoutError::Timeout) => {
                        if !pending.is_empty() || git {
                            let paths: Vec<String> = pending.drain().collect();
                            let had_files = !paths.is_empty();
                            if app
                                .emit_to(&window, "fs-change", FsChange { paths, git: git || had_files })
                                .is_err()
                            {
                                break;
                            }
                            git = false;
                        }
                    }
                    Err(mpsc::RecvTimeoutError::Disconnected) => break,
                }
            }
        });
        Ok(())
    }

    pub fn unwatch(&self, window: &str) {
        self.map.lock().unwrap().remove(window);
    }
}
