//! Tiny static file server so the built-in browser can preview a project's HTML/CSS/JS
//! with working relative links. One server per project root, bound to 127.0.0.1 only.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Default)]
pub struct Servers(Mutex<HashMap<PathBuf, u16>>);

impl Servers {
    pub fn serve(&self, root: &str) -> Result<u16, String> {
        let root = PathBuf::from(root).canonicalize().map_err(|e| e.to_string())?;
        let mut map = self.0.lock().unwrap();
        if let Some(port) = map.get(&root) {
            return Ok(*port);
        }
        let listener = TcpListener::bind("127.0.0.1:0").map_err(|e| e.to_string())?;
        let port = listener.local_addr().map_err(|e| e.to_string())?.port();
        let r = root.clone();
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let r = r.clone();
                std::thread::spawn(move || {
                    let _ = handle(stream, &r);
                });
            }
        });
        map.insert(root, port);
        Ok(port)
    }
}

fn decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::with_capacity(b.len());
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() {
            if let Ok(v) = u8::from_str_radix(&s[i + 1..i + 3], 16) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(b[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn mime(p: &Path) -> &'static str {
    match p.extension().and_then(|e| e.to_str()).map(|e| e.to_ascii_lowercase()).as_deref() {
        Some("html" | "htm") => "text/html; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("js" | "mjs" | "cjs") => "text/javascript; charset=utf-8",
        Some("json" | "map") => "application/json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg" | "jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("avif") => "image/avif",
        Some("ico") => "image/x-icon",
        Some("woff") => "font/woff",
        Some("woff2") => "font/woff2",
        Some("ttf") => "font/ttf",
        Some("otf") => "font/otf",
        Some("mp4") => "video/mp4",
        Some("webm") => "video/webm",
        Some("mp3") => "audio/mpeg",
        Some("wav") => "audio/wav",
        Some("pdf") => "application/pdf",
        Some("wasm") => "application/wasm",
        Some("txt" | "md") => "text/plain; charset=utf-8",
        Some("xml") => "application/xml",
        _ => "application/octet-stream",
    }
}

fn respond(s: &mut TcpStream, status: &str, ctype: &str, body: &[u8], head_only: bool) -> std::io::Result<()> {
    write!(
        s,
        "HTTP/1.1 {status}\r\nContent-Type: {ctype}\r\nContent-Length: {}\r\nCache-Control: no-store\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n",
        body.len()
    )?;
    if !head_only {
        s.write_all(body)?;
    }
    s.flush()
}

fn handle(mut stream: TcpStream, root: &Path) -> std::io::Result<()> {
    let mut line = String::new();
    let mut reader = BufReader::new(stream.try_clone()?);
    reader.read_line(&mut line)?;
    // Drain the headers.
    loop {
        let mut h = String::new();
        if reader.read_line(&mut h)? == 0 || h == "\r\n" || h == "\n" {
            break;
        }
    }
    let mut parts = line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("/");
    let head_only = method == "HEAD";
    if method != "GET" && !head_only {
        return respond(&mut stream, "405 Method Not Allowed", "text/plain", b"405", false);
    }
    let path = decode(target.split(['?', '#']).next().unwrap_or("/"));
    let rel = path.trim_start_matches('/');
    let mut file = root.join(rel);
    if file.is_dir() {
        if !path.ends_with('/') && !path.is_empty() {
            let loc = format!("{path}/");
            write!(stream, "HTTP/1.1 301 Moved Permanently\r\nLocation: {loc}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")?;
            return stream.flush();
        }
        file = file.join("index.html");
    }
    // Never serve anything outside the project folder.
    let Ok(real) = file.canonicalize() else {
        return respond(&mut stream, "404 Not Found", "text/html; charset=utf-8", not_found(&path).as_bytes(), head_only);
    };
    if !real.starts_with(root) || !real.is_file() {
        return respond(&mut stream, "404 Not Found", "text/html; charset=utf-8", not_found(&path).as_bytes(), head_only);
    }
    match std::fs::read(&real) {
        Ok(body) => respond(&mut stream, "200 OK", mime(&real), &body, head_only),
        Err(e) => respond(&mut stream, "500 Internal Server Error", "text/plain", e.to_string().as_bytes(), head_only),
    }
}

fn not_found(path: &str) -> String {
    let p = path.replace('<', "&lt;");
    format!(
        "<!doctype html><meta charset=utf-8><body style=\"font:14px system-ui;background:#111;color:#bbb;padding:40px\"><h2 style=\"color:#eee\">404</h2><p>No existe <code>{p}</code> en el proyecto.</p></body>"
    )
}
