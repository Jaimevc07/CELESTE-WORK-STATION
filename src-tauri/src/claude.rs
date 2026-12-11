//! Runs one `claude` CLI process per chat tab, speaking the stream-json protocol.
//!
//! Every stdout line is forwarded to the owning window as a `claude-event`;
//! the frontend writes raw protocol messages back through `claude_send`.

use serde::Serialize;
use serde_json::Value;
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

#[cfg(windows)]
use std::os::windows::process::CommandExt;
#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct Session {
    child: Child,
    stdin: ChildStdin,
    window: String,
    /// Bumped on every start so a stale reader of a killed process never reports for the new one.
    generation: u64,
}

#[derive(Default)]
pub struct Sessions {
    map: Mutex<HashMap<String, Session>>,
    counter: Mutex<u64>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct EventPayload {
    tab_id: String,
    data: Value,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ExitPayload {
    tab_id: String,
    code: Option<i32>,
    stderr: String,
}

/// Finds the claude executable: the native installer location first, then PATH.
/// Finds the Claude Code CLI: the native install (~/.local/bin), then npm's global folder, then PATH.
pub fn find_claude() -> Option<PathBuf> {
    let mut dirs_to_try: Vec<PathBuf> = Vec::new();
    if let Some(home) = dirs::home_dir() {
        dirs_to_try.push(home.join(".local").join("bin"));
    }
    if let Some(appdata) = std::env::var_os("APPDATA") {
        dirs_to_try.push(PathBuf::from(appdata).join("npm"));
    }
    if let Some(path) = std::env::var_os("PATH") {
        dirs_to_try.extend(std::env::split_paths(&path));
    }
    let names: &[&str] = if cfg!(windows) { &["claude.exe", "claude.cmd"] } else { &["claude"] };
    dirs_to_try
        .iter()
        .flat_map(|d| names.iter().map(move |n| d.join(n)))
        .find(|p| p.is_file())
}

pub fn claude_bin() -> PathBuf {
    find_claude().unwrap_or_else(|| PathBuf::from("claude"))
}

pub fn hide_window(cmd: &mut Command) -> &mut Command {
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

impl Sessions {
    #[allow(clippy::too_many_arguments)]
    pub fn start(
        self: &Arc<Self>,
        app: AppHandle,
        window: String,
        tab_id: String,
        cwd: String,
        session_id: String,
        resume: bool,
        model: Option<String>,
        permission_mode: Option<String>,
        effort: Option<String>,
        fork: Option<(String, String)>,
        append_system_prompt: Option<String>,
        restricted: bool,
    ) -> Result<(), String> {
        self.stop(&tab_id);

        let mut cmd = Command::new(claude_bin());
        cmd.args(base_args(restricted));
        if let Some((from, at)) = &fork {
            // Rewind: copy `from` up to the entry `at` into the new session `session_id`.
            cmd.args(["--resume", from, "--resume-session-at", at, "--fork-session", "--session-id", &session_id]);
        } else if resume {
            cmd.args(["--resume", &session_id]);
        } else {
            cmd.args(["--session-id", &session_id]);
        }
        if let Some(m) = model.filter(|m| !m.is_empty() && m != "default") {
            cmd.args(["--model", &m]);
        }
        if let Some(pm) = permission_mode.filter(|m| !m.is_empty()) {
            cmd.args(["--permission-mode", &pm]);
        }
        if let Some(e) = effort.filter(|e| !e.is_empty()) {
            cmd.args(["--effort", &e]);
        }
        if let Some(p) = append_system_prompt.filter(|p| !p.is_empty()) {
            cmd.args(["--append-system-prompt", &p]);
        }
        cmd.current_dir(&cwd)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        hide_window(&mut cmd);

        let mut child = cmd
            .spawn()
            .map_err(|e| format!("No se pudo iniciar claude ({}): {e}", claude_bin().display()))?;
        let stdin = child.stdin.take().ok_or("sin stdin")?;
        let stdout = child.stdout.take().ok_or("sin stdout")?;
        let stderr = child.stderr.take().ok_or("sin stderr")?;

        let generation = {
            let mut c = self.counter.lock().unwrap();
            *c += 1;
            *c
        };
        self.map.lock().unwrap().insert(
            tab_id.clone(),
            Session { child, stdin, window: window.clone(), generation },
        );

        let stderr_buf = Arc::new(Mutex::new(String::new()));
        {
            let buf = stderr_buf.clone();
            std::thread::spawn(move || {
                for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                    let mut b = buf.lock().unwrap();
                    if b.len() < 20_000 {
                        b.push_str(&line);
                        b.push('\n');
                    }
                }
            });
        }

        let sessions = self.clone();
        std::thread::spawn(move || {
            let reader = BufReader::with_capacity(1 << 20, stdout);
            for line in reader.lines() {
                let Ok(line) = line else { break };
                if line.trim().is_empty() {
                    continue;
                }
                let data = serde_json::from_str::<Value>(&line)
                    .unwrap_or_else(|_| serde_json::json!({ "type": "raw", "text": line }));
                let _ = app.emit_to(
                    &window,
                    "claude-event",
                    EventPayload { tab_id: tab_id.clone(), data },
                );
            }
            // Process ended: reap it if it is still the current one for this tab.
            let code = {
                let mut map = sessions.map.lock().unwrap();
                match map.get(&tab_id) {
                    Some(s) if s.generation == generation => {
                        let mut s = map.remove(&tab_id).unwrap();
                        s.child.wait().ok().and_then(|st| st.code())
                    }
                    _ => return, // replaced or stopped on purpose
                }
            };
            std::thread::sleep(std::time::Duration::from_millis(150));
            let stderr = stderr_buf.lock().unwrap().clone();
            let _ = app.emit_to(&window, "claude-exit", ExitPayload { tab_id, code, stderr });
        });
        Ok(())
    }

    pub fn send(&self, tab_id: &str, msg: &Value) -> Result<(), String> {
        let mut map = self.map.lock().unwrap();
        let s = map.get_mut(tab_id).ok_or("La sesión no está activa")?;
        let mut line = serde_json::to_string(msg).map_err(|e| e.to_string())?;
        line.push('\n');
        s.stdin.write_all(line.as_bytes()).map_err(|e| e.to_string())?;
        s.stdin.flush().map_err(|e| e.to_string())
    }

    pub fn is_running(&self, tab_id: &str) -> bool {
        self.map.lock().unwrap().contains_key(tab_id)
    }

    pub fn stop(&self, tab_id: &str) {
        if let Some(mut s) = self.map.lock().unwrap().remove(tab_id) {
            let _ = s.child.kill();
            let _ = s.child.wait();
        }
    }

    pub fn stop_window(&self, window: &str) {
        let mut map = self.map.lock().unwrap();
        let ids: Vec<String> =
            map.iter().filter(|(_, s)| s.window == window).map(|(k, _)| k.clone()).collect();
        for id in ids {
            if let Some(mut s) = map.remove(&id) {
                let _ = s.child.kill();
                let _ = s.child.wait();
            }
        }
    }

    pub fn stop_all(&self) {
        let mut map = self.map.lock().unwrap();
        for (_, mut s) in map.drain() {
            let _ = s.child.kill();
            let _ = s.child.wait();
        }
    }
}

/// Runs Claude Code's local `/usage` command (no model call, nothing saved) and returns its text.
pub fn usage_text() -> Result<String, String> {
    let mut cmd = Command::new(claude_bin());
    cmd.args(["-p", "/usage", "--safe-mode", "--no-session-persistence", "--output-format", "json"])
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    if let Some(home) = dirs::home_dir() {
        cmd.current_dir(home);
    }
    hide_window(&mut cmd);
    let out = cmd.output().map_err(|e| format!("No se pudo ejecutar claude: {e}"))?;
    let v: Value = serde_json::from_slice(&out.stdout)
        .map_err(|_| String::from_utf8_lossy(&out.stderr).trim().to_string())?;
    v.get("result")
        .and_then(Value::as_str)
        .map(str::to_string)
        .ok_or_else(|| "Respuesta de /usage sin texto".into())
}

/// Reads the transcript Claude Code stores for a session, if it exists.
pub fn read_history(session_id: &str) -> Vec<Value> {
    let Some(home) = dirs::home_dir() else { return vec![] };
    let root = home.join(".claude").join("projects");
    let file_name = format!("{session_id}.jsonl");
    let Ok(dirs) = std::fs::read_dir(&root) else { return vec![] };
    for d in dirs.flatten() {
        let p = d.path().join(&file_name);
        if let Ok(text) = std::fs::read_to_string(&p) {
            return text
                .lines()
                .filter_map(|l| serde_json::from_str::<Value>(l).ok())
                .collect();
        }
    }
    vec![]
}

/// Fixed CLI arguments. `restricted` (notes assistant): only file tools, no MCP servers,
/// no project/local allow rules, and no way to switch to bypass-permissions mode,
/// so every write reaches the app's `can_use_tool` check.
fn base_args(restricted: bool) -> Vec<&'static str> {
    let mut a = vec![
        "--output-format",
        "stream-json",
        "--verbose",
        "--input-format",
        "stream-json",
        "--include-partial-messages",
        "--permission-prompt-tool",
        "stdio",
    ];
    if restricted {
        a.extend(["--tools", "Read,Glob,Grep,Edit,Write,MultiEdit", "--strict-mcp-config", "--setting-sources", "user"]);
    } else {
        a.push("--allow-dangerously-skip-permissions");
    }
    a
}

#[cfg(test)]
mod restricted_tests {
    use super::base_args;

    #[test]
    fn restricted_limits_tools_and_settings() {
        let a = base_args(true);
        assert!(!a.contains(&"--allow-dangerously-skip-permissions"));
        let i = a.iter().position(|x| *x == "--tools").expect("--tools");
        assert_eq!(a[i + 1], "Read,Glob,Grep,Edit,Write,MultiEdit");
        assert!(a.contains(&"--strict-mcp-config"));
        let j = a.iter().position(|x| *x == "--setting-sources").expect("--setting-sources");
        assert_eq!(a[j + 1], "user");
    }

    #[test]
    fn normal_chat_unchanged() {
        let a = base_args(false);
        assert!(a.contains(&"--allow-dangerously-skip-permissions"));
        assert!(!a.contains(&"--tools"));
    }
}
