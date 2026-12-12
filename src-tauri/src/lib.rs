mod claude;
mod extras;
mod fs;
mod git;
mod preview;
mod pty;
mod quick;
mod setup;
mod store;

use claude::{hide_window, read_history, Sessions};
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use store::{Project, Store, TabMeta};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};

const HOME_LABEL: &str = "main";

fn notify_projects_changed(app: &AppHandle) {
    let _ = app.emit("projects-changed", ());
}

fn folder_name(path: &Path) -> String {
    path.file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| path.to_string_lossy().to_string())
}

// ───────────────────────── Projects ─────────────────────────

#[tauri::command]
fn list_projects(store: State<Store>) -> Vec<Project> {
    store.list()
}

#[tauri::command]
fn get_project(store: State<Store>, id: String) -> Result<Project, String> {
    store.get(&id).ok_or_else(|| "Proyecto no encontrado".into())
}

#[tauri::command]
fn create_project(
    app: AppHandle,
    store: State<Store>,
    parent: String,
    name: String,
    git_init: bool,
) -> Result<Project, String> {
    let name = name.trim();
    if name.is_empty() || name.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) {
        return Err("Nombre de proyecto no válido".into());
    }
    let dir = PathBuf::from(&parent).join(name);
    if dir.exists() && dir.read_dir().map(|mut d| d.next().is_some()).unwrap_or(false) {
        return Err(format!("La carpeta {} ya existe y no está vacía", dir.display()));
    }
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    if git_init {
        let mut cmd = Command::new("git");
        cmd.arg("init").current_dir(&dir);
        hide_window(&mut cmd);
        let _ = cmd.output();
    }
    let p = store.add(name.to_string(), dir.to_string_lossy().to_string())?;
    notify_projects_changed(&app);
    Ok(p)
}

#[tauri::command]
fn add_folder(app: AppHandle, store: State<Store>, path: String) -> Result<Project, String> {
    let dir = PathBuf::from(&path);
    if !dir.is_dir() {
        return Err("La carpeta no existe".into());
    }
    let p = store.add(folder_name(&dir), path)?;
    notify_projects_changed(&app);
    Ok(p)
}

#[tauri::command]
async fn clone_repo(
    app: AppHandle,
    url: String,
    parent: String,
    name: Option<String>,
) -> Result<Project, String> {
    let url = url.trim().to_string();
    let name = name
        .filter(|n| !n.trim().is_empty())
        .unwrap_or_else(|| {
            url.trim_end_matches('/')
                .rsplit(['/', ':'])
                .next()
                .unwrap_or("repo")
                .trim_end_matches(".git")
                .to_string()
        });
    let dir = PathBuf::from(&parent).join(&name);
    if dir.exists() {
        return Err(format!("La carpeta {} ya existe", dir.display()));
    }
    let dir2 = dir.clone();
    let out = tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = Command::new("git");
        cmd.args(["clone", &url]).arg(&dir2);
        hide_window(&mut cmd);
        cmd.output()
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(|e| format!("No se pudo ejecutar git: {e}"))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_string());
    }
    let store = app.state::<Store>();
    let p = store.add(name, dir.to_string_lossy().to_string())?;
    notify_projects_changed(&app);
    Ok(p)
}

#[tauri::command]
fn remove_project(app: AppHandle, store: State<Store>, id: String) -> Result<(), String> {
    store.remove(&id)?;
    notify_projects_changed(&app);
    Ok(())
}

#[tauri::command]
fn save_tabs(
    store: State<Store>,
    project_id: String,
    tabs: Vec<TabMeta>,
    active_tab: Option<String>,
    open_files: Option<Vec<String>>,
) -> Result<(), String> {
    store.update(&project_id, |p| {
        p.tabs = tabs;
        p.active_tab = active_tab;
        if let Some(f) = open_files {
            p.open_files = f;
        }
    })?;
    Ok(())
}

#[tauri::command]
fn rename_project(app: AppHandle, store: State<Store>, id: String, name: String) -> Result<(), String> {
    store.update(&id, |p| p.name = name)?;
    notify_projects_changed(&app);
    Ok(())
}

// ───────────────────────── Windows ─────────────────────────

#[tauri::command]
async fn open_project_window(app: AppHandle, project_id: String) -> Result<(), String> {
    let store = app.state::<Store>();
    let project = store.update(&project_id, |p| p.last_opened = store::now_ms())?;
    notify_projects_changed(&app);

    let label = format!("project-{project_id}");
    if let Some(w) = app.get_webview_window(&label) {
        let _ = w.unminimize();
        let _ = w.set_focus();
    } else {
        // Projects open maximized (full screen, keeping the title bar and taskbar).
        WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
            .title(format!("{} — Celeste", project.name))
            .inner_size(1320.0, 860.0)
            .min_inner_size(760.0, 480.0)
            .maximized(true)
            .theme(Some(tauri::Theme::Dark))
            .background_color(tauri::window::Color(14, 15, 20, 255))
            .build()
            .map_err(|e| e.to_string())?;
    }
    // The launcher is done once a project is open; it can be reopened from the project's "Inicio".
    if let Some(home) = app.get_webview_window(HOME_LABEL) {
        let _ = home.close();
    }
    Ok(())
}

/// Pops a chat tab out of its project window into its own window ("chat-<project>__<tab>").
#[tauri::command]
async fn open_chat_window(
    app: AppHandle,
    project_id: String,
    tab_id: String,
    title: String,
    at_cursor: Option<bool>,
) -> Result<(), String> {
    let label = format!("chat-{project_id}__{tab_id}");
    if let Some(w) = app.get_webview_window(&label) {
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(());
    }
    let b = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title(title)
        .inner_size(760.0, 820.0)
        .min_inner_size(420.0, 400.0)
        .theme(Some(tauri::Theme::Dark))
        .background_color(tauri::window::Color(14, 15, 20, 255));
    // Dropped from a tab drag: open where the tab was let go (physical pixels, any monitor).
    let cursor = if at_cursor.unwrap_or(false) { app.cursor_position().ok() } else { None };
    let w = b.visible(cursor.is_none()).build().map_err(|e| e.to_string())?;
    if let Some(p) = cursor {
        // Keep the whole window on the cursor's monitor; straddling monitors with different
        // scaling makes Windows move it to the other one.
        let mut x = p.x - 140.0;
        let mut y = p.y - 18.0;
        if let Ok(Some(m)) = app.monitor_from_point(p.x, p.y) {
            let (mp, ms, sc) = (m.position(), m.size(), m.scale_factor());
            let (left, top) = (mp.x as f64, mp.y as f64);
            let right = left + ms.width as f64 - 760.0 * sc;
            let bottom = top + ms.height as f64 - 860.0 * sc;
            x = (p.x - 140.0 * sc).min(right).max(left);
            y = (p.y - 18.0 * sc).min(bottom).max(top);
        }
        let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
        let _ = w.show();
        let _ = w.set_focus();
    }
    Ok(())
}

#[tauri::command]
async fn setup_status() -> Result<setup::Status, String> {
    tauri::async_runtime::spawn_blocking(setup::status).await.map_err(|e| e.to_string())
}

#[tauri::command]
fn setup_run(app: AppHandle, tasks: State<Arc<setup::Tasks>>, task: String) -> Result<(), String> {
    tasks.inner().run(app, task)
}

#[tauri::command]
fn setup_input(tasks: State<Arc<setup::Tasks>>, text: String) -> Result<(), String> {
    tasks.input(&text)
}

#[tauri::command]
fn setup_cancel(tasks: State<Arc<setup::Tasks>>) {
    tasks.cancel();
}

#[tauri::command]
async fn claude_usage() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(claude::usage_text)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn open_home_window(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window(HOME_LABEL) {
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(());
    }
    WebviewWindowBuilder::new(&app, HOME_LABEL, WebviewUrl::App("index.html".into()))
        .title("CELESTE WORK STATION")
        .inner_size(1180.0, 780.0)
        .min_inner_size(760.0, 520.0)
        .maximized(true)
        .theme(Some(tauri::Theme::Dark))
        .transparent(true)
        .effects(tauri::utils::config::WindowEffectsConfig {
            effects: vec![tauri::window::Effect::Acrylic],
            color: Some(tauri::window::Color(16, 16, 18, 40)),
            ..Default::default()
        })
        .build()
        .map_err(|e| e.to_string())?;
    Ok(())
}

// ───────────────────────── Claude sessions ─────────────────────────

#[tauri::command]
#[allow(clippy::too_many_arguments)]
fn claude_start(
    app: AppHandle,
    window: tauri::Window,
    sessions: State<Arc<Sessions>>,
    tab_id: String,
    cwd: String,
    session_id: String,
    resume: bool,
    model: Option<String>,
    permission_mode: Option<String>,
    effort: Option<String>,
    fork_from: Option<String>,
    resume_at: Option<String>,
    append_system_prompt: Option<String>,
    restricted: Option<bool>,
) -> Result<(), String> {
    sessions.inner().start(
        app,
        window.label().to_string(),
        tab_id,
        cwd,
        session_id,
        resume,
        model,
        permission_mode,
        effort,
        fork_from.zip(resume_at),
        append_system_prompt,
        restricted.unwrap_or(false),
    )
}

#[tauri::command]
fn claude_send(sessions: State<Arc<Sessions>>, tab_id: String, msg: Value) -> Result<(), String> {
    sessions.send(&tab_id, &msg)
}

#[tauri::command]
fn claude_stop(sessions: State<Arc<Sessions>>, tab_id: String) {
    sessions.stop(&tab_id);
}

#[tauri::command]
fn claude_is_running(sessions: State<Arc<Sessions>>, tab_id: String) -> bool {
    sessions.is_running(&tab_id)
}

#[tauri::command]
async fn claude_history(session_id: String) -> Vec<Value> {
    tauri::async_runtime::spawn_blocking(move || read_history(&session_id))
        .await
        .unwrap_or_default()
}

// ───────────────────────── Files ─────────────────────────

const SKIP_DIRS: &[&str] = &[
    ".git", "node_modules", "target", "dist", "build", ".next", ".venv", "venv",
    "__pycache__", ".cache", ".turbo", "out", "coverage", ".idea",
];

/// Lists project files (relative, forward slashes) for @-mentions.
#[tauri::command]
async fn list_files(root: String) -> Vec<String> {
    tauri::async_runtime::spawn_blocking(move || {
        let root = PathBuf::from(root);
        let mut out = Vec::new();
        let mut stack = vec![root.clone()];
        while let Some(dir) = stack.pop() {
            let Ok(rd) = std::fs::read_dir(&dir) else { continue };
            for e in rd.flatten() {
                let p = e.path();
                let name = e.file_name().to_string_lossy().to_string();
                let Ok(ft) = e.file_type() else { continue };
                if ft.is_dir() {
                    if !SKIP_DIRS.contains(&name.as_str()) {
                        if let Ok(rel) = p.strip_prefix(&root) {
                            out.push(format!("{}/", rel.to_string_lossy().replace('\\', "/")));
                        }
                        stack.push(p);
                    }
                } else if let Ok(rel) = p.strip_prefix(&root) {
                    out.push(rel.to_string_lossy().replace('\\', "/"));
                }
                if out.len() >= 20_000 {
                    return out;
                }
            }
        }
        out
    })
    .await
    .unwrap_or_default()
}

#[tauri::command]
fn watch_project(app: AppHandle, window: tauri::Window, watchers: State<fs::Watchers>, root: String) -> Result<(), String> {
    watchers.watch(app, window.label().to_string(), root)
}

#[tauri::command]
fn pty_spawn(
    app: AppHandle,
    window: tauri::Window,
    terms: State<pty::Terminals>,
    id: String,
    cwd: String,
    cols: u16,
    rows: u16,
    profile: Option<String>,
) -> Result<(), String> {
    terms.spawn(app, window.label().to_string(), id, cwd, cols, rows, profile)
}

#[tauri::command]
fn terminal_profiles() -> Vec<pty::Profile> {
    pty::profiles()
}

#[tauri::command]
fn pty_write(terms: State<pty::Terminals>, id: String, data: String) -> Result<(), String> {
    terms.write(&id, &data)
}

#[tauri::command]
fn pty_resize(terms: State<pty::Terminals>, id: String, cols: u16, rows: u16) -> Result<(), String> {
    terms.resize(&id, cols, rows)
}

#[tauri::command]
fn pty_kill(terms: State<pty::Terminals>, id: String) {
    terms.kill(&id);
}

/// Serves a project folder on 127.0.0.1 for the built-in browser; returns the port.
#[tauri::command]
fn preview_serve(servers: State<preview::Servers>, root: String) -> Result<u16, String> {
    servers.serve(&root)
}

#[tauri::command]
fn path_exists(path: String) -> bool {
    Path::new(&path).exists()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let sessions = Arc::new(Sessions::default());
    let sessions_for_events = sessions.clone();

    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(sessions)
        .manage(fs::Watchers::default())
        .manage(pty::Terminals::default())
        .manage(preview::Servers::default())
        .manage(Arc::new(setup::Tasks::default()))
        .setup(|app| {
            let dir = app.path().app_data_dir()?;
            app.manage(Store::load(dir));
            Ok(())
        })
        .on_window_event(move |window, event| {
            if let WindowEvent::Destroyed = event {
                sessions_for_events.stop_window(window.label());
                let app = window.app_handle();
                app.state::<fs::Watchers>().unwatch(window.label());
                app.state::<pty::Terminals>().kill_window(window.label());
                if window.app_handle().webview_windows().is_empty() {
                    sessions_for_events.stop_all();
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            list_projects,
            get_project,
            create_project,
            add_folder,
            clone_repo,
            remove_project,
            save_tabs,
            rename_project,
            open_project_window,
            open_chat_window,
            setup_status,
            setup_run,
            setup_input,
            setup_cancel,
            open_home_window,
            claude_start,
            claude_send,
            claude_stop,
            claude_is_running,
            claude_history,
            claude_usage,
            list_files,
            path_exists,
            preview_serve,
            watch_project,
            pty_spawn,
            terminal_profiles,
            pty_write,
            pty_resize,
            pty_kill,
            fs::fs_read_dir,
            fs::fs_read_file,
            fs::fs_write_file,
            fs::fs_read_bytes,
            extras::claude_sessions,
            extras::mcp_config,
            extras::gh_status,
            extras::open_terminal_with,
            fs::fs_write_bytes,
            fs::fs_create,
            fs::fs_rename,
            fs::fs_trash,
            fs::fs_list_files,
            fs::fs_search,
            git::git_status,
            git::git_show_head,
            git::git_run,
            quick::quick_list,
            quick::quick_create,
            quick::quick_save,
            quick::quick_delete,
            quick::quick_to_project,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
