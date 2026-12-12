import { invoke } from "@tauri-apps/api/core";

export interface SetupStatus {
  installed: boolean;
  path?: string | null;
  version?: string | null;
  loggedIn: boolean;
  authMethod?: string | null;
  subscription?: string | null;
  email?: string | null;
  orgName?: string | null;
  git?: string | null;
}

export interface TerminalProfile { id: string; name: string; path: string }

export interface TabMeta {
  id: string;
  label: string;
  color?: string | null;
  sessionId?: string | null;
  model?: string | null;
  permissionMode?: string | null;
  effort?: string | null;
  /** Sessions used before a /clear, oldest first. */
  pastSessions?: string[];
}

export interface SessionInfo { id: string; title: string; modified: number; messages: number }
export interface McpEntry { name: string; scope: "usuario" | "local" | "proyecto"; kind: string; detail: string }

export interface Project {
  id: string;
  name: string;
  path: string;
  lastOpened: number;
  tabs: TabMeta[];
  activeTab?: string | null;
  openFiles?: string[];
}

export interface QuickChat {
  id: string;
  created: number;
  lastUsed: number;
  tab: TabMeta;
  /** Folder the chat runs in. */
  path: string;
}

export interface DirEntry { name: string; path: string; isDir: boolean }
export interface FileContent { content: string; binary: boolean; tooLarge: boolean; size: number }
export interface SearchHit { path: string; line: number; col: number; len: number; text: string }
export interface GitFile { path: string; origPath?: string | null; index: string; worktree: string }
export interface GitStatus { isRepo: boolean; branch?: string | null; upstream?: string | null; ahead: number; behind: number; files: GitFile[] }
export interface GitOutput { ok: boolean; stdout: string; stderr: string }

export const api = {
  listProjects: () => invoke<Project[]>("list_projects"),
  getProject: (id: string) => invoke<Project>("get_project", { id }),
  createProject: (parent: string, name: string, gitInit: boolean) =>
    invoke<Project>("create_project", { parent, name, gitInit }),
  addFolder: (path: string) => invoke<Project>("add_folder", { path }),
  cloneRepo: (url: string, parent: string, name?: string) =>
    invoke<Project>("clone_repo", { url, parent, name: name || null }),
  removeProject: (id: string) => invoke<void>("remove_project", { id }),
  renameProject: (id: string, name: string) => invoke<void>("rename_project", { id, name }),
  saveTabs: (projectId: string, tabs: TabMeta[], activeTab: string | null, openFiles?: string[]) =>
    invoke<void>("save_tabs", { projectId, tabs, activeTab, openFiles: openFiles ?? null }),
  openProjectWindow: (projectId: string) => invoke<void>("open_project_window", { projectId }),
  openHomeWindow: () => invoke<void>("open_home_window"),
  /** Serves the project folder on 127.0.0.1 for the built-in browser; returns its port. */
  previewServe: (root: string) => invoke<number>("preview_serve", { root }),
  setupStatus: () => invoke<SetupStatus>("setup_status"),
  setupRun: (task: "install" | "login" | "logout") => invoke<void>("setup_run", { task }),
  setupInput: (text: string) => invoke<void>("setup_input", { text }),
  setupCancel: () => invoke<void>("setup_cancel"),
  quickList: () => invoke<QuickChat[]>("quick_list"),
  quickCreate: (label: string) => invoke<QuickChat>("quick_create", { label }),
  quickSave: (id: string, tab: TabMeta) => invoke<void>("quick_save", { id, tab }),
  quickDelete: (id: string) => invoke<void>("quick_delete", { id }),
  /** Moves the chat's folder to parent\name, registers it as a project with the chat as its tab. */
  quickToProject: (id: string, parent: string, name: string, gitInit: boolean) =>
    invoke<Project>("quick_to_project", { id, parent, name, gitInit }),
  openChatWindow: (projectId: string, tabId: string, title: string, atCursor = false) =>
    invoke<void>("open_chat_window", { projectId, tabId, title, atCursor }),

  claudeStart: (args: {
    tabId: string;
    cwd: string;
    sessionId: string;
    resume: boolean;
    model?: string | null;
    permissionMode?: string | null;
    effort?: string | null;
    /** Rewind: start `sessionId` as a copy of `forkFrom` cut right after the entry `resumeAt`. */
    forkFrom?: string | null;
    resumeAt?: string | null;
    /** Extra instructions appended to Claude Code's system prompt. */
    appendSystemPrompt?: string | null;
    /** Notes assistant: only file tools, no MCP, user settings only, no bypass mode. */
    restricted?: boolean;
  }) => invoke<void>("claude_start", args),
  claudeSend: (tabId: string, msg: unknown) => invoke<void>("claude_send", { tabId, msg }),
  claudeStop: (tabId: string) => invoke<void>("claude_stop", { tabId }),
  claudeIsRunning: (tabId: string) => invoke<boolean>("claude_is_running", { tabId }),
  claudeHistory: (sessionId: string) => invoke<any[]>("claude_history", { sessionId }),
  claudeSessions: (cwd: string) => invoke<SessionInfo[]>("claude_sessions", { cwd }),
  mcpConfig: (root: string) => invoke<McpEntry[]>("mcp_config", { root }),
  ghStatus: () => invoke<{ installed: boolean; output: string }>("gh_status"),
  openTerminalWith: (cwd: string, command: string) => invoke<void>("open_terminal_with", { cwd, command }),
  claudeUsage: () => invoke<string>("claude_usage"),
  listFiles: (root: string) => invoke<string[]>("fs_list_files", { root }),
  pathExists: (path: string) => invoke<boolean>("path_exists", { path }),

  watchProject: (root: string) => invoke<void>("watch_project", { root }),
  readDir: (path: string) => invoke<DirEntry[]>("fs_read_dir", { path }),
  readFile: (path: string) => invoke<FileContent>("fs_read_file", { path }),
  writeFile: (path: string, content: string) => invoke<void>("fs_write_file", { path, content }),
  readBytes: (path: string) => invoke<ArrayBuffer>("fs_read_bytes", { path }),
  writeBytes: async (path: string, bytes: ArrayBuffer | Uint8Array) => {
    const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    let bin = "";
    for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode(...u8.subarray(i, i + 0x8000));
    return invoke<void>("fs_write_bytes", { path, data: btoa(bin) });
  },
  createPath: (path: string, dir: boolean) => invoke<void>("fs_create", { path, dir }),
  renamePath: (from: string, to: string) => invoke<void>("fs_rename", { from, to }),
  trashPath: (path: string) => invoke<void>("fs_trash", { path }),
  search: (root: string, query: string, regex: boolean, caseSensitive: boolean, wholeWord: boolean) =>
    invoke<SearchHit[]>("fs_search", { root, query, regex, caseSensitive, wholeWord }),

  gitStatus: (root: string) => invoke<GitStatus>("git_status", { root }),
  gitShowHead: (root: string, path: string) => invoke<string>("git_show_head", { root, path }),
  git: (root: string, args: string[]) => invoke<GitOutput>("git_run", { root, args }),

  ptySpawn: (id: string, cwd: string, cols: number, rows: number, profile?: string) =>
    invoke<void>("pty_spawn", { id, cwd, cols, rows, profile }),
  terminalProfiles: () => invoke<TerminalProfile[]>("terminal_profiles"),
  ptyWrite: (id: string, data: string) => invoke<void>("pty_write", { id, data }),
  ptyResize: (id: string, cols: number, rows: number) => invoke<void>("pty_resize", { id, cols, rows }),
  ptyKill: (id: string) => invoke<void>("pty_kill", { id }),
};

/** Path helpers that work with Windows and POSIX separators. */
export const sep = (root: string) => (root.includes("\\") ? "\\" : "/");
export const joinPath = (root: string, rel: string) =>
  root.replace(/[\\/]+$/, "") + sep(root) + rel.replace(/^[\\/]+/, "").replace(/[\\/]/g, sep(root));
export const baseName = (p: string) => p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? p;
export const dirName = (p: string) => p.replace(/[\\/]+$/, "").replace(/[\\/][^\\/]*$/, "");
export const normPath = (p: string) => p.replace(/\\/g, "/").replace(/\/$/, "").toLowerCase();
export const relativeTo = (root: string, p: string) => {
  const r = normPath(root);
  const n = p.replace(/\\/g, "/");
  return n.toLowerCase().startsWith(r + "/") ? n.slice(r.length + 1) : n;
};

export function uid() {
  return crypto.randomUUID();
}

export function timeAgo(ms: number) {
  const s = Math.max(1, Math.floor((Date.now() - ms) / 1000));
  if (s < 60) return "hace un momento";
  const m = Math.floor(s / 60);
  if (m < 60) return `hace ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.floor(h / 24);
  if (d < 30) return `hace ${d} d`;
  return new Date(ms).toLocaleDateString();
}

/** Deterministic hue from a string, for project avatars. */
export function hueOf(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function initials(name: string) {
  const parts = name.replace(/[-_.]+/g, " ").trim().split(/\s+/);
  return ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? parts[0]?.[1] ?? "")).toUpperCase();
}

/** Local dev-server links open in the project's built-in browser; anything else (or with no project window) in the system browser. */
export function openLink(url: string, external: (u: string) => unknown) {
  const local = /^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\])(:\d+)?(\/|$)/i.test(url);
  if (local) {
    const ev = new CustomEvent("celeste-open-browser", { detail: { url }, cancelable: true });
    if (!window.dispatchEvent(ev)) return;
  }
  external(url);
}
