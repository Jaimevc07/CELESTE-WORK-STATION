//! Integrated terminals backed by ConPTY (portable-pty).

use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter};

struct Term {
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    child: Box<dyn Child + Send + Sync>,
    window: String,
}

#[derive(Default)]
pub struct Terminals {
    map: Mutex<HashMap<String, Term>>,
}

#[derive(Serialize, Clone)]
struct PtyData {
    id: String,
    data: String,
}

/// A shell the user can open a terminal with.
#[derive(Serialize, Clone)]
pub struct Profile {
    pub id: String,
    pub name: String,
    path: String,
    #[serde(skip)]
    args: Vec<String>,
}

fn profile(id: &str, name: &str, path: std::path::PathBuf, args: &[&str]) -> Option<Profile> {
    path.is_file().then(|| Profile {
        id: id.into(),
        name: name.into(),
        path: path.to_string_lossy().to_string(),
        args: args.iter().map(|a| a.to_string()).collect(),
    })
}

/// Shells installed on this machine, in menu order (like VS Code's terminal profiles).
pub fn profiles() -> Vec<Profile> {
    if !cfg!(windows) {
        let sh = std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".into());
        return vec![Profile { id: "default".into(), name: "Shell".into(), path: sh, args: vec![] }];
    }
    let env = |k: &str, d: &str| std::path::PathBuf::from(std::env::var(k).unwrap_or_else(|_| d.into()));
    let sys = env("SystemRoot", "C:\\Windows").join("System32");
    let pf = env("ProgramFiles", "C:\\Program Files");
    let local = env("LOCALAPPDATA", "C:\\Users\\Default\\AppData\\Local");
    let mut out = Vec::new();
    out.extend(profile("pwsh", "PowerShell 7", pf.join("PowerShell\\7\\pwsh.exe"), &["-NoLogo"]));
    out.extend(profile("powershell", "Windows PowerShell", sys.join("WindowsPowerShell\\v1.0\\powershell.exe"), &["-NoLogo"]));
    // Git Bash: the usual install folders, then next to git.exe on PATH.
    let mut bash = [pf.join("Git\\bin\\bash.exe"), local.join("Programs\\Git\\bin\\bash.exe")]
        .into_iter()
        .find(|p| p.is_file());
    if bash.is_none() {
        if let Ok(path) = std::env::var("PATH") {
            for dir in std::env::split_paths(&path) {
                if dir.join("git.exe").is_file() {
                    let b = dir.parent().map(|p| p.join("bin\\bash.exe"));
                    if let Some(b) = b.filter(|b| b.is_file()) {
                        bash = Some(b);
                        break;
                    }
                }
            }
        }
    }
    if let Some(b) = bash {
        out.extend(profile("gitbash", "Git Bash", b, &["--login", "-i"]));
    }
    out.extend(profile("cmd", "Símbolo del sistema", sys.join("cmd.exe"), &[]));
    if has_wsl_distro() {
        out.extend(profile("wsl", "WSL", sys.join("wsl.exe"), &[]));
    }
    out
}

/// True when WSL has a real Linux distro (Docker Desktop's internal ones don't count). Checked once.
fn has_wsl_distro() -> bool {
    static CACHE: std::sync::OnceLock<bool> = std::sync::OnceLock::new();
    *CACHE.get_or_init(|| {
        let mut cmd = std::process::Command::new("wsl.exe");
        cmd.args(["-l", "-q"]);
        crate::claude::hide_window(&mut cmd);
        let Ok(out) = cmd.output() else { return false };
        // wsl.exe prints UTF-16LE.
        let units: Vec<u16> = out.stdout.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        String::from_utf16_lossy(&units)
            .lines()
            .map(|l| l.trim_matches(|c: char| c.is_whitespace() || c == '\0'))
            .any(|l| !l.is_empty() && !l.starts_with("docker-desktop"))
    })
}

fn default_shell() -> String {
    if cfg!(windows) {
        // Prefer PowerShell 7 when installed.
        let pf = std::env::var("ProgramFiles").unwrap_or_else(|_| "C:\\Program Files".into());
        let pwsh = std::path::Path::new(&pf).join("PowerShell").join("7").join("pwsh.exe");
        if pwsh.is_file() {
            return pwsh.to_string_lossy().to_string();
        }
        "powershell.exe".into()
    } else {
        std::env::var("SHELL").unwrap_or_else(|_| "/bin/bash".into())
    }
}

impl Terminals {
    #[allow(clippy::too_many_arguments)]
    pub fn spawn(&self, app: AppHandle, window: String, id: String, cwd: String, cols: u16, rows: u16, profile: Option<String>) -> Result<(), String> {
        let pty = native_pty_system();
        let pair = pty
            .openpty(PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 })
            .map_err(|e| e.to_string())?;
        let chosen = profile.and_then(|p| profiles().into_iter().find(|x| x.id == p));
        let mut cmd = match &chosen {
            Some(p) => {
                let mut c = CommandBuilder::new(&p.path);
                c.args(&p.args);
                c
            }
            None => {
                let mut c = CommandBuilder::new(default_shell());
                if cfg!(windows) {
                    c.arg("-NoLogo");
                }
                c
            }
        };
        if chosen.as_ref().is_some_and(|p| p.id == "gitbash") {
            // Start Git Bash in the project folder instead of $HOME.
            cmd.env("CHERE_INVOKING", "1");
        }
        cmd.cwd(cwd);
        cmd.env("TERM", "xterm-256color");
        let child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
        let writer = pair.master.take_writer().map_err(|e| e.to_string())?;

        self.map.lock().unwrap().insert(
            id.clone(),
            Term { master: pair.master, writer, child, window: window.clone() },
        );

        std::thread::spawn(move || {
            let mut buf = [0u8; 16 * 1024];
            let mut carry: Vec<u8> = Vec::new();
            loop {
                match reader.read(&mut buf) {
                    Ok(0) | Err(_) => break,
                    Ok(n) => {
                        carry.extend_from_slice(&buf[..n]);
                        // Emit only complete UTF-8; keep a split multi-byte tail for the next read.
                        let valid = match std::str::from_utf8(&carry) {
                            Ok(_) => carry.len(),
                            Err(e) if e.error_len().is_none() => e.valid_up_to(),
                            Err(_) => carry.len(),
                        };
                        let data = String::from_utf8_lossy(&carry[..valid]).to_string();
                        carry.drain(..valid);
                        if !data.is_empty() {
                            let _ = app.emit_to(&window, "pty-data", PtyData { id: id.clone(), data });
                        }
                    }
                }
            }
            let _ = app.emit_to(&window, "pty-exit", PtyData { id, data: String::new() });
        });
        Ok(())
    }

    pub fn write(&self, id: &str, data: &str) -> Result<(), String> {
        let mut map = self.map.lock().unwrap();
        let t = map.get_mut(id).ok_or("Terminal cerrada")?;
        t.writer.write_all(data.as_bytes()).map_err(|e| e.to_string())?;
        t.writer.flush().map_err(|e| e.to_string())
    }

    pub fn resize(&self, id: &str, cols: u16, rows: u16) -> Result<(), String> {
        let map = self.map.lock().unwrap();
        let t = map.get(id).ok_or("Terminal cerrada")?;
        t.master
            .resize(PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 })
            .map_err(|e| e.to_string())
    }

    pub fn kill(&self, id: &str) {
        if let Some(mut t) = self.map.lock().unwrap().remove(id) {
            let _ = t.child.kill();
        }
    }

    pub fn kill_window(&self, window: &str) {
        let mut map = self.map.lock().unwrap();
        let ids: Vec<String> = map.iter().filter(|(_, t)| t.window == window).map(|(k, _)| k.clone()).collect();
        for id in ids {
            if let Some(mut t) = map.remove(&id) {
                let _ = t.child.kill();
            }
        }
    }
}
