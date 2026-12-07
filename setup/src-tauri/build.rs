//! Embeds the NSIS installer produced by the main app's `tauri build` into this setup executable.
//!
//! Inputs (set by `scripts/build-setup.mjs`, with fallbacks for local builds):
//! - `CELESTE_PAYLOAD`: path to `Celeste Work Station_<v>_x64-setup.exe`
//! - `CELESTE_APP_BYTES`: size of the installed main binary, used to estimate progress

use std::{env, fs, path::PathBuf};

fn newest_setup(dir: &PathBuf) -> Option<PathBuf> {
    fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.to_string_lossy().ends_with("-setup.exe"))
        .max_by_key(|p| fs::metadata(p).and_then(|m| m.modified()).ok())
}

fn main() {
    let manifest = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let app_release = manifest.join("../../src-tauri/target/release");

    println!("cargo:rerun-if-env-changed=CELESTE_PAYLOAD");
    println!("cargo:rerun-if-env-changed=CELESTE_APP_BYTES");

    let payload = env::var("CELESTE_PAYLOAD")
        .map(PathBuf::from)
        .ok()
        .or_else(|| newest_setup(&app_release.join("bundle/nsis")))
        .expect("No se encontró el instalador NSIS. Ejecuta antes `npm run tauri build` (o define CELESTE_PAYLOAD).");
    println!("cargo:rerun-if-changed={}", payload.display());

    let out = PathBuf::from(env::var("OUT_DIR").unwrap());
    fs::copy(&payload, out.join("payload.exe")).expect("No se pudo copiar el instalador NSIS");

    let app_bytes = env::var("CELESTE_APP_BYTES")
        .ok()
        .and_then(|v| v.parse::<u64>().ok())
        .or_else(|| fs::metadata(app_release.join("celeste-workstation.exe")).ok().map(|m| m.len()))
        .unwrap_or(14_000_000);
    println!("cargo:rustc-env=CELESTE_APP_BYTES={app_bytes}");

    tauri_build::build();
}
