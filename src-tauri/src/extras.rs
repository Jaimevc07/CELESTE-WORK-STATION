//! Project settings helpers: past Claude sessions of a folder, configured MCP servers,
//! GitHub CLI status and opening an external terminal for interactive logins.

use crate::claude::hide_window;
use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionInfo {
    pub id: String,
    pub title: String,
    pub modified: u64,
    pub messages: u32,
}

/// Claude Code keeps each folder's transcripts in ~/.claude/projects/<cwd with every
/// non-alphanumeric character replaced by '-'>.
fn sessions_dir(cwd: &str) -> Option<PathBuf> {
    let root = dirs::home_dir()?.join(".claude").join("projects");
    let enc: String = cwd.trim_end_matches(['\\', '/']).chars().map(|c| if c.is_ascii_alphanumeric() { c } else { '-' }).collect();
    let exact = root.join(&enc);
    if exact.is_dir() {
        return Some(exact);
    }
    std::fs::read_dir(&root).ok()?.flatten().map(|d| d.path()).find(|p| {
        p.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.eq_ignore_ascii_case(&enc))
    })
}

/// Text of a user message, or None for tool results / meta / command lines.
fn user_text(v: &Value) -> Option<String> {
    if v.get("isMeta").and_then(Value::as_bool) == Some(true) || v.get("isSidechain").and_then(Value::as_bool) == Some(true) {
        return None;
    }
    let content = v.get("message")?.get("content")?;
    let text = match content {
        Value::String(s) => s.clone(),
        Value::Array(parts) => parts
            .iter()
            .filter(|p| p.get("type").and_then(Value::as_str) == Some("text"))
            .filter_map(|p| p.get("text").and_then(Value::as_str))
            .collect::<Vec<_>>()
            .join(" "),
        _ => return None,
    };
    let t = text.trim();
    if t.is_empty() || t.starts_with('<') || t.starts_with("[Imagen adjunta") && t.lines().count() == 1 {
        return None;
    }
    Some(t.to_string())
}

fn clean_title(t: &str) -> String {
    // Drop the "[Archivo en el que estoy trabajando: …]" prefix and image labels.
    let mut s = t;
    if s.starts_with("[Archivo") {
        if let Some(i) = s.find("]") {
            s = s[i + 1..].trim_start();
        }
    }
    let s: String = s.split_whitespace().filter(|w| !w.starts_with("[Imagen")).collect::<Vec<_>>().join(" ");
    let mut out: String = s.chars().take(90).collect();
    if s.chars().count() > 90 {
        out.push('…');
    }
    out
}

fn session_info(path: &Path) -> Option<SessionInfo> {
    let id = path.file_stem()?.to_str()?.to_string();
    let modified = std::fs::metadata(path).ok()?.modified().ok()?.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as u64;
    let text = std::fs::read_to_string(path).ok()?;
    let (mut title, mut summary, mut custom, mut messages) = (None::<String>, None::<String>, None::<String>, 0u32);
    for line in text.lines() {
        let Ok(v) = serde_json::from_str::<Value>(line) else { continue };
        match v.get("type").and_then(Value::as_str) {
            Some("summary") => summary = v.get("summary").and_then(Value::as_str).map(String::from),
            // Newer Claude Code versions name sessions (also /rename); the last one wins.
            Some("custom-title") => custom = v.get("customTitle").and_then(Value::as_str).map(String::from),
            Some("user") => {
                if let Some(t) = user_text(&v) {
                    messages += 1;
                    if title.is_none() {
                        title = Some(t);
                    }
                }
            }
            _ => {}
        }
    }
    if messages == 0 {
        return None;
    }
    let title = custom.or(summary).or(title).map(|t| clean_title(&t)).filter(|t| !t.is_empty()).unwrap_or_else(|| "Chat sin título".into());
    Some(SessionInfo { id, title, modified, messages })
}

#[tauri::command]
pub async fn claude_sessions(cwd: String) -> Vec<SessionInfo> {
    let Some(dir) = sessions_dir(&cwd) else { return vec![] };
    let Ok(rd) = std::fs::read_dir(dir) else { return vec![] };
    let mut files: Vec<(std::time::SystemTime, PathBuf)> = rd
        .flatten()
        .map(|d| d.path())
        .filter(|p| p.extension().and_then(|e| e.to_str()) == Some("jsonl"))
        .filter_map(|p| Some((std::fs::metadata(&p).ok()?.modified().ok()?, p)))
        .collect();
    files.sort_by(|a, b| b.0.cmp(&a.0));
    files.into_iter().take(300).filter_map(|(_, p)| session_info(&p)).collect()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpEntry {
    pub name: String,
    /// "usuario" (~/.claude.json, all projects), "local" (~/.claude.json, this folder) or "proyecto" (.mcp.json).
    pub scope: String,
    /// stdio / http / sse
    pub kind: String,
    pub detail: String,
}

fn mcp_from(map: Option<&Value>, scope: &str, out: &mut Vec<McpEntry>) {
    let Some(Value::Object(m)) = map else { return };
    for (name, cfg) in m {
        let kind = cfg.get("type").and_then(Value::as_str).unwrap_or(if cfg.get("url").is_some() { "http" } else { "stdio" }).to_string();
        let detail = if let Some(u) = cfg.get("url").and_then(Value::as_str) {
            u.to_string()
        } else {
            let cmd = cfg.get("command").and_then(Value::as_str).unwrap_or("");
            let args: Vec<&str> = cfg.get("args").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).collect()).unwrap_or_default();
            format!("{cmd} {}", args.join(" ")).trim().to_string()
        };
        out.push(McpEntry { name: name.clone(), scope: scope.into(), kind, detail });
    }
}

#[tauri::command]
pub async fn mcp_config(root: String) -> Vec<McpEntry> {
    let mut out = vec![];
    let norm = |p: &str| p.replace('\\', "/").trim_end_matches('/').to_lowercase();
    if let Some(home) = dirs::home_dir() {
        if let Ok(text) = std::fs::read_to_string(home.join(".claude.json")) {
            if let Ok(v) = serde_json::from_str::<Value>(&text) {
                mcp_from(v.get("mcpServers"), "usuario", &mut out);
                if let Some(Value::Object(projects)) = v.get("projects") {
                    let want = norm(&root);
                    if let Some((_, p)) = projects.iter().find(|(k, _)| norm(k) == want) {
                        mcp_from(p.get("mcpServers"), "local", &mut out);
                    }
                }
            }
        }
    }
    if let Ok(text) = std::fs::read_to_string(Path::new(&root).join(".mcp.json")) {
        if let Ok(v) = serde_json::from_str::<Value>(&text) {
            mcp_from(v.get("mcpServers"), "proyecto", &mut out);
        }
    }
    out
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GhStatus {
    pub installed: bool,
    pub output: String,
}

/// `gh auth status` (prints to stderr on older versions, stdout on newer ones).
#[tauri::command]
pub async fn gh_status() -> GhStatus {
    let mut cmd = Command::new("gh");
    cmd.args(["auth", "status"]).stdin(Stdio::null());
    match hide_window(&mut cmd).output() {
        Ok(o) => {
            let mut s = String::from_utf8_lossy(&o.stdout).to_string();
            s.push_str(&String::from_utf8_lossy(&o.stderr));
            GhStatus { installed: true, output: s.trim().to_string() }
        }
        Err(_) => GhStatus { installed: false, output: String::new() },
    }
}

/// Opens a console window running `command` (for interactive logins like `gh auth login`).
#[tauri::command]
pub fn open_terminal_with(cwd: String, command: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        Command::new("cmd")
            .args(["/c", "start", "", "cmd", "/k", &command])
            .current_dir(&cwd)
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        let _ = (cwd, command);
        Err("Solo disponible en Windows por ahora".into())
    }
}
