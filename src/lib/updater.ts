// App updates from GitHub Releases (tauri-plugin-updater). One shared state for every window
// of this process, so Home and Settings show the same thing.
import { useSyncExternalStore } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { getVersion } from "@tauri-apps/api/app";

export type UpdateState =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "latest"; checkedAt: number }
  | { phase: "available"; version: string; notes?: string; date?: string }
  | { phase: "downloading"; version: string; done: number; total?: number }
  | { phase: "ready"; version: string }
  | { phase: "error"; message: string };

let state: UpdateState = { phase: "idle" };
let pending: Update | null = null;
let current = "";
const subs = new Set<() => void>();
const set = (s: UpdateState) => { state = s; subs.forEach((f) => f()); };

getVersion().then((v) => { current = v; subs.forEach((f) => f()); }).catch(() => {});

export const currentVersion = () => current;

export async function checkForUpdate(): Promise<UpdateState> {
  if (state.phase === "checking" || state.phase === "downloading") return state;
  set({ phase: "checking" });
  try {
    const u = await check();
    pending = u;
    set(u ? { phase: "available", version: u.version, notes: u.body ?? undefined, date: u.date ?? undefined } : { phase: "latest", checkedAt: Date.now() });
  } catch (e: any) {
    const msg = String(e?.message ?? e);
    set({ phase: "error", message: /404|Not Found|valid release JSON/i.test(msg) ? "Todavía no hay una versión publicada con actualizaciones." : msg });
  }
  return state;
}

/** Downloads, installs (the installer runs in passive mode) and restarts the app. */
export async function installUpdate() {
  if (!pending) return;
  const version = pending.version;
  let done = 0, total: number | undefined;
  set({ phase: "downloading", version, done });
  try {
    await pending.downloadAndInstall((ev) => {
      if (ev.event === "Started") total = ev.data.contentLength ?? undefined;
      else if (ev.event === "Progress") { done += ev.data.chunkLength; set({ phase: "downloading", version, done, total }); }
      else if (ev.event === "Finished") set({ phase: "ready", version });
    });
    set({ phase: "ready", version });
    await relaunch();
  } catch (e: any) {
    set({ phase: "error", message: String(e?.message ?? e) });
  }
}

export function useUpdate(): UpdateState {
  return useSyncExternalStore((f) => { subs.add(f); return () => void subs.delete(f); }, () => state);
}
export function useCurrentVersion(): string {
  return useSyncExternalStore((f) => { subs.add(f); return () => void subs.delete(f); }, () => current);
}
