//! Thin wrapper over the git CLI.

use crate::claude::hide_window;
use serde::Serialize;
use std::process::Command;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitFile {
    path: String,
    orig_path: Option<String>,
    index: String,
    worktree: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitStatus {
    is_repo: bool,
    branch: Option<String>,
    upstream: Option<String>,
    ahead: u32,
    behind: u32,
    files: Vec<GitFile>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitOutput {
    ok: bool,
    stdout: String,
    stderr: String,
}

fn git(root: &str, args: &[&str]) -> std::io::Result<std::process::Output> {
    let mut cmd = Command::new("git");
    cmd.args(["-c", "core.quotepath=false", "-c", "color.ui=false"])
        .args(args)
        .current_dir(root)
        .env("GIT_TERMINAL_PROMPT", "0");
    hide_window(&mut cmd);
    cmd.output()
}

#[tauri::command]
pub async fn git_status(root: String) -> GitStatus {
    tauri::async_runtime::spawn_blocking(move || {
        let empty = GitStatus { is_repo: false, branch: None, upstream: None, ahead: 0, behind: 0, files: vec![] };
        let Ok(out) = git(&root, &["status", "--porcelain=v1", "-b", "-z"]) else { return empty };
        if !out.status.success() {
            return empty;
        }
        let text = String::from_utf8_lossy(&out.stdout);
        let mut parts = text.split('\0').filter(|s| !s.is_empty());
        let mut st = GitStatus { is_repo: true, ..empty };
        let mut pending: Vec<&str> = Vec::new();
        for p in parts.by_ref() {
            pending.push(p);
        }
        let mut i = 0;
        while i < pending.len() {
            let p = pending[i];
            if let Some(h) = p.strip_prefix("## ") {
                // "main...origin/main [ahead 1, behind 2]" or "No commits yet on main"
                let h = h.strip_prefix("No commits yet on ").unwrap_or(h);
                let (names, extra) = h.split_once(" [").map(|(a, b)| (a, Some(b))).unwrap_or((h, None));
                let (b, up) = names.split_once("...").map(|(a, b)| (a, Some(b))).unwrap_or((names, None));
                st.branch = Some(b.to_string());
                st.upstream = up.map(String::from);
                if let Some(x) = extra {
                    for kv in x.trim_end_matches(']').split(", ") {
                        if let Some(n) = kv.strip_prefix("ahead ") {
                            st.ahead = n.parse().unwrap_or(0);
                        }
                        if let Some(n) = kv.strip_prefix("behind ") {
                            st.behind = n.parse().unwrap_or(0);
                        }
                    }
                }
                i += 1;
                continue;
            }
            if p.len() < 4 {
                i += 1;
                continue;
            }
            let x = &p[0..1];
            let y = &p[1..2];
            let path = p[3..].to_string();
            let mut orig = None;
            if x == "R" || x == "C" {
                orig = pending.get(i + 1).map(|s| s.to_string());
                i += 1;
            }
            st.files.push(GitFile { path, orig_path: orig, index: x.into(), worktree: y.into() });
            i += 1;
        }
        st
    })
    .await
    .unwrap_or(GitStatus { is_repo: false, branch: None, upstream: None, ahead: 0, behind: 0, files: vec![] })
}

/// Content of `path` (relative) at HEAD, or empty when it is new.
#[tauri::command]
pub async fn git_show_head(root: String, path: String) -> String {
    tauri::async_runtime::spawn_blocking(move || {
        let spec = format!("HEAD:{}", path.replace('\\', "/"));
        match git(&root, &["show", &spec]) {
            Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout).to_string(),
            _ => String::new(),
        }
    })
    .await
    .unwrap_or_default()
}

/// Runs an arbitrary git command in the project (stage, commit, push, pull, checkout…).
#[tauri::command]
pub async fn git_run(root: String, args: Vec<String>) -> GitOutput {
    tauri::async_runtime::spawn_blocking(move || {
        let refs: Vec<&str> = args.iter().map(String::as_str).collect();
        match git(&root, &refs) {
            Ok(o) => GitOutput {
                ok: o.status.success(),
                stdout: String::from_utf8_lossy(&o.stdout).to_string(),
                stderr: String::from_utf8_lossy(&o.stderr).to_string(),
            },
            Err(e) => GitOutput { ok: false, stdout: String::new(), stderr: e.to_string() },
        }
    })
    .await
    .unwrap_or(GitOutput { ok: false, stdout: String::new(), stderr: "error interno".into() })
}
