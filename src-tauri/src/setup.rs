//! First-run checks for the home screen: is Claude Code installed, is there a signed-in
//! session, is Git available — plus running the install / login / logout commands.

use crate::claude::{find_claude, hide_window};
use serde::Serialize;
use serde_json::Value;
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter};

#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct Status {
    pub installed: bool,
    pub path: Option<String>,
    pub version: Option<String>,
    pub logged_in: bool,
    pub auth_method: Option<String>,
    pub subscription: Option<String>,
    pub email: Option<String>,
    pub org_name: Option<String>,
    pub git: Option<String>,
}

fn output(cmd: &mut Command) -> Option<String> {
    let out = hide_window(cmd).stdin(Stdio::null()).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).trim().to_string())
}

pub fn status() -> Status {
    let mut s = Status::default();
    s.git = output(Command::new("git").arg("--version")).map(|v| v.replace("git version ", ""));
    let Some(bin) = find_claude() else { return s };
    s.path = Some(bin.to_string_lossy().into_owned());
    s.version = output(Command::new(&bin).arg("--version")).map(|v| v.replace(" (Claude Code)", ""));
    s.installed = s.version.is_some();
    if !s.installed {
        return s;
    }
    if let Some(json) = output(Command::new(&bin).args(["auth", "status", "--json"])) {
        if let Ok(v) = serde_json::from_str::<Value>(&json) {
            let txt = |k: &str| v.get(k).and_then(|x| x.as_str()).map(String::from);
            s.logged_in = v.get("loggedIn").and_then(|x| x.as_bool()).unwrap_or(false);
            s.auth_method = txt("authMethod");
            s.subscription = txt("subscriptionType");
            s.email = txt("email");
            s.org_name = txt("orgName");
        }
    }
    s
}

#[derive(Serialize, Clone)]
struct LogLine {
    task: String,
    line: String,
}

#[derive(Serialize, Clone)]
struct Done {
    task: String,
    ok: bool,
}

/// One setup task at a time (install, login or logout), so its stdin can take a pasted code.
#[derive(Default)]
pub struct Tasks {
    current: Mutex<Option<(String, Child, Option<ChildStdin>)>>,
}

impl Tasks {
    pub fn run(self: &Arc<Self>, app: AppHandle, task: String) -> Result<(), String> {
        self.cancel();
        let mut cmd = match task.as_str() {
            // Official native installer: puts claude.exe in %USERPROFILE%\.local\bin.
            "install" if cfg!(windows) => {
                let mut c = Command::new("powershell.exe");
                c.args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", "irm https://claude.ai/install.ps1 | iex"]);
                c
            }
            "install" => {
                let mut c = Command::new("bash");
                c.args(["-c", "curl -fsSL https://claude.ai/install.sh | bash"]);
                c
            }
            "login" | "logout" => {
                let bin = find_claude().ok_or("No se encontró Claude Code. Instálalo primero.")?;
                let mut c = Command::new(bin);
                c.args(["auth", &task]);
                c
            }
            _ => return Err(format!("Tarea desconocida: {task}")),
        };
        if let Some(home) = dirs::home_dir() {
            cmd.current_dir(home);
        }
        let mut child = hide_window(&mut cmd)
            .env("NO_COLOR", "1")
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(|e| format!("No se pudo ejecutar: {e}"))?;
        let stdin = child.stdin.take();
        let streams: Vec<Box<dyn std::io::Read + Send>> = vec![
            Box::new(child.stdout.take().unwrap()),
            Box::new(child.stderr.take().unwrap()),
        ];
        for stream in streams {
            let (app, task) = (app.clone(), task.clone());
            std::thread::spawn(move || {
                for line in BufReader::new(stream).lines().map_while(Result::ok) {
                    if !line.trim().is_empty() {
                        let _ = app.emit("setup-log", LogLine { task: task.clone(), line });
                    }
                }
            });
        }
        *self.current.lock().unwrap() = Some((task.clone(), child, stdin));

        // Watch for the exit without holding the lock.
        let tasks = self.clone();
        std::thread::spawn(move || loop {
            std::thread::sleep(std::time::Duration::from_millis(300));
            let mut cur = tasks.current.lock().unwrap();
            let Some((name, child, _)) = cur.as_mut() else { return };
            if *name != task {
                return;
            }
            match child.try_wait() {
                Ok(Some(st)) => {
                    *cur = None;
                    let _ = app.emit("setup-done", Done { task: task.clone(), ok: st.success() });
                    return;
                }
                Ok(None) => {}
                Err(_) => {
                    *cur = None;
                    let _ = app.emit("setup-done", Done { task: task.clone(), ok: false });
                    return;
                }
            }
        });
        Ok(())
    }

    /// Sends a line (e.g. a pasted login code) to the running task.
    pub fn input(&self, text: &str) -> Result<(), String> {
        let mut cur = self.current.lock().unwrap();
        let stdin = cur.as_mut().and_then(|(_, _, s)| s.as_mut()).ok_or("No hay ninguna tarea esperando datos.")?;
        writeln!(stdin, "{text}").and_then(|_| stdin.flush()).map_err(|e| e.to_string())
    }

    pub fn cancel(&self) {
        if let Some((_, mut child, _)) = self.current.lock().unwrap().take() {
            let _ = child.kill();
        }
    }
}
