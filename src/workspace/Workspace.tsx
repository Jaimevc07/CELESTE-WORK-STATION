import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { listen } from "@tauri-apps/api/event";
import { getAllWindows, getCurrentWindow } from "@tauri-apps/api/window";
import { openPath } from "@tauri-apps/plugin-opener";
import { api, baseName, dirName, normPath, relativeTo, uid, type GitStatus, type Project, type SessionInfo, type TabMeta } from "../lib/api";
import { ChatPanel, type TabActivity } from "../chat/ChatPanel";
import { EditorArea, type EditorTarget } from "../editor/EditorArea";
import { DocumentView, docKind } from "../docs/DocumentView";
import { closeFile, isDirty, onFilesChanged, syncFromDisk } from "../editor/models";
import { WorkspaceCtx, type WorkspaceApi } from "./ctx";
import { FileTree } from "./FileTree";
import { SearchPanel } from "./SearchPanel";
import { GitPanel } from "./GitPanel";
import { TerminalPanel } from "./TerminalPanel";
import { Palette, type Command } from "./Palette";
import { fileIcon } from "./icons";
import { NewTabDialog } from "./NewTabDialog";
import { SplitPicker } from "./SplitPicker";
import { UsageFooter } from "./UsageFooter";
import { DEFAULT_EFFORT, DEFAULT_MODEL } from "../lib/models";
import { IconChatPlus, IconFolder, IconGear, IconGit, IconGoto, IconHistory, IconHome, IconPencil, IconSearch, IconSidebar, IconSplit, IconTerminal } from "../ui/icons";
import { HistoryPanel } from "./HistoryPanel";
import { trackProject } from "../lib/activity";
import { SettingsDialog } from "./SettingsDialog";
import { handoffKey } from "./ChatWindow";
import { BrowserView, browserLabel, previewUrlFor } from "./BrowserView";
import { IconGlobe, IconRightbar } from "../ui/icons";
import { NotesPanel } from "./NotesPanel";
import { useLast, usePresence } from "../lib/anim";

const DEFAULT_LABEL = "Nuevo chat";

type SidePanel = "files" | "search" | "git" | "history";
type Focus = "chat" | "file";
type DropZone = "tabs" | "split" | "out" | "none";
const MAX_PANES = 3;
const ck = (id: string) => "c:" + id;
const fk = (key: string) => "f:" + key;
/** A file, a diff or a built-in browser (whose "path" is its current URL). */
interface FileTab { key: string; kind: "file" | "diff" | "browser"; path: string }
const tabName = (f: FileTab) => (f.kind === "browser" ? browserLabel(f.path) : baseName(f.path));
const tabIcon = (f: FileTab) => (f.kind === "browser" ? <span className="br-ico"><IconGlobe size={13} /></span> : fileIcon(baseName(f.path)));

const fileKey = (kind: string, path: string) => `${kind}:${normPath(path)}`;

function newChat(n: number, opts?: { label?: string; model?: string; effort?: string; sessionId?: string }): TabMeta {
  return {
    id: uid(),
    sessionId: opts?.sessionId ?? null,
    label: opts?.label || (n ? `${DEFAULT_LABEL} ${n + 1}` : DEFAULT_LABEL),
    permissionMode: "acceptEdits",
    model: opts?.model ?? DEFAULT_MODEL,
    effort: opts?.effort ?? DEFAULT_EFFORT,
  };
}

let dirtyTick = 0;
const subDirty = (fn: () => void) => onFilesChanged(() => { dirtyTick++; fn(); });

export function Workspace({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<Project | null>(null);
  const [projects, setProjects] = useState<Project[]>([]);
  const [chats, setChats] = useState<TabMeta[]>([]);
  const [activeChat, setActiveChat] = useState<string | null>(null);
  const [files, setFiles] = useState<FileTab[]>([]);
  const [activeFile, setActiveFile] = useState<string | null>(null);
  const [reveal, setReveal] = useState<EditorTarget["reveal"]>();
  const [panel, setPanel] = useState<SidePanel>("files");
  const [sideOpen, setSideOpen] = useState(true);
  const [sideW, setSideW] = useState(() => Number(localStorage.getItem("celeste.sideW")) || 290);
  const [termOpen, setTermOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(() => localStorage.getItem("celeste.notesOpen") === "1");
  const [notesW, setNotesW] = useState(() => Number(localStorage.getItem("celeste.notesW")) || 340);
  const [termH, setTermH] = useState(() => Number(localStorage.getItem("celeste.termH")) || 260);
  const [newTerm, setNewTerm] = useState<{ n: number; title?: string; profile?: string }>({ n: 0 });
  const [activity, setActivity] = useState<Record<string, TabActivity>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const [tabsMenu, setTabsMenu] = useState(false);
  const [newTab, setNewTab] = useState<null | "chat" | "terminal" | "file">(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Chats popped out into their own window (their process runs there).
  const [detached, setDetached] = useState<Set<string>>(new Set());
  // Tabs shown side by side ("c:<chat>" / "f:<file key>"), and the focused one.
  // Opens and minutes of use, for the activity graph on the home screen.
  useEffect(() => trackProject(projectId), [projectId]);
  const groupsKey = `celeste.splits.${projectId}`;
  const [cur, setCur] = useState<string | null>(null);
  const [groups, setGroups] = useState<string[][]>(() => { try { return JSON.parse(localStorage.getItem(groupsKey) || "[]"); } catch { return []; } });
  const [tabMenu, setTabMenu] = useState<{ x: number; y: number; kind: "chat" | "file"; id: string; from: "pill" | "side" } | null>(null);
  const [tabDrag, setTabDrag] = useState<{ kind: "chat" | "file"; id: string; label: string; x: number; y: number; zone: DropZone } | null>(null);
  const pillsRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const justDragged = useRef(false);
  const recentKey = `celeste.recent.${projectId}`;
  const [recent, setRecent] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(recentKey) || "[]"); } catch { return []; } });
  const [switcher, setSwitcher] = useState(false);
  const [palette, setPalette] = useState<string | null>(null);
  const [git, setGit] = useState<GitStatus | null>(null);
  const [fsVersion, setFsVersion] = useState(0);
  const [changedDirs, setChangedDirs] = useState<Set<string>>(new Set());
  const [toasts, setToasts] = useState<{ id: number; msg: string; tone: string }[]>([]);
  const [searchFocus, setSearchFocus] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const loaded = useRef(false);
  // Open/close animations: panels and dialogs stay mounted while they animate out.
  const sideP = usePresence(sideOpen);
  const notesP = usePresence(notesOpen);
  // The opening animation's layout tweaks must only apply while it plays.
  const [sideIn, setSideIn] = useState(false);
  const [notesIn, setNotesIn] = useState(false);
  useEffect(() => { if (sideOpen) setSideIn(true); }, [sideOpen]);
  useEffect(() => { if (notesOpen) setNotesIn(true); }, [notesOpen]);
  const termP = usePresence(termOpen);
  const settingsP = usePresence(settingsOpen);
  const newTabP = usePresence(newTab !== null);
  const paletteP = usePresence(palette !== null);
  const lastNewTab = useLast(newTab);
  const lastPalette = useLast(palette);
  useSyncExternalStore(subDirty, () => dirtyTick);

  const root = project?.path ?? "";

  const toast = useCallback((msg: string, tone: "info" | "error" = "info") => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t, { id, msg, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), tone === "error" ? 7000 : 3500);
  }, []);

  // ── Load project ──
  useEffect(() => {
    api
      .getProject(projectId)
      .then((p) => {
        setProject(p);
        const t = p.tabs.length ? p.tabs : [newChat(0)];
        setChats(t);
        setActiveChat(p.activeTab && t.some((x) => x.id === p.activeTab) ? p.activeTab : t[0].id);
        const fts = (p.openFiles ?? []).map((path) => ({ key: fileKey("file", path), kind: "file" as const, path }));
        setFiles(fts);
        if (fts.length) setActiveFile(fts[fts.length - 1].key);
        loaded.current = true;
        getCurrentWindow().setTitle(`${p.name} — Celeste`);
        api.watchProject(p.path).catch((e) => console.warn("watch", e));
      })
      .catch((e) => setError(String(e)));
    const refresh = () => api.listProjects().then(setProjects);
    refresh();
    const un = listen("projects-changed", refresh);
    return () => void un.then((f) => f());
  }, [projectId]);

  // ── Git status ──
  const gitTimer = useRef<number | undefined>(undefined);
  const refreshGit = useCallback(() => {
    if (!root) return;
    clearTimeout(gitTimer.current);
    gitTimer.current = window.setTimeout(() => api.gitStatus(root).then(setGit), 150);
  }, [root]);
  useEffect(() => { refreshGit(); }, [refreshGit]);
  useEffect(() => {
    const onFocus = () => refreshGit();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [refreshGit]);

  // ── Watcher events ──
  useEffect(() => {
    const un = listen<{ paths: string[]; git: boolean }>("fs-change", ({ payload }) => {
      const dirs = new Set<string>();
      for (const p of payload.paths) {
        dirs.add(normPath(dirName(p)));
        dirs.add(normPath(p));
        syncFromDisk(p);
      }
      setChangedDirs(dirs);
      setFsVersion((v) => v + 1);
      if (payload.git) refreshGit();
    });
    return () => void un.then((f) => f());
  }, [refreshGit]);

  // ── Persist ──
  useEffect(() => {
    if (loaded.current)
      api.saveTabs(projectId, chats, activeChat, files.filter((f) => f.kind === "file").map((f) => f.path)).catch(() => {});
  }, [chats, activeChat, files, projectId]);
  useEffect(() => localStorage.setItem(recentKey, JSON.stringify(recent)), [recent, recentKey]);
  useEffect(() => localStorage.setItem("celeste.notesOpen", notesOpen ? "1" : "0"), [notesOpen]);
  useEffect(() => localStorage.setItem("celeste.notesW", String(notesW)), [notesW]);

  // ── Chats ──
  const patchChat = useCallback((id: string, patch: Partial<TabMeta>) => {
    setChats((ts) => ts.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  }, []);
  const visibleChats = chats.filter((c) => !detached.has(c.id));

  // ── Splits: groups of 2–3 tabs (chats or files) shown side by side ──
  // A tab belongs to at most one group. Focusing a grouped tab shows its whole group;
  // focusing any other tab shows it alone and leaves the groups untouched.
  const valid = (k: string) =>
    k.startsWith("c:") ? visibleChats.some((c) => c.id === k.slice(2)) : files.some((f) => f.key === k.slice(2));
  const fallback = activeChat && !detached.has(activeChat) ? ck(activeChat) : visibleChats[0] ? ck(visibleChats[0].id) : null;
  const curKey = cur && valid(cur) ? cur : fallback;
  const seen = new Set<string>();
  const splits = groups
    .map((g) => g.filter((k) => valid(k) && !seen.has(k) && (seen.add(k), true)).slice(0, MAX_PANES))
    .filter((g) => g.length > 1);
  const groupOf = (k: string | null) => (k ? splits.find((g) => g.includes(k)) ?? null : null);
  const panes = groupOf(curKey) ?? (curKey ? [curKey] : []);
  const focus: Focus = curKey?.startsWith("f:") ? "file" : "chat";
  useEffect(() => localStorage.setItem(groupsKey, JSON.stringify(groups)), [groups, groupsKey]);

  const focusKey = (k: string) => {
    setCur(k);
    if (k.startsWith("c:")) setActiveChat(k.slice(2));
    else setActiveFile(k.slice(2));
  };
  /** Focuses a tab: its split group if it has one, otherwise the tab alone. */
  const show = (k: string) => focusKey(k);
  /** Adds a tab next to the focused one: grows the visible group, or starts a new one. */
  const splitRight = (k: string) => {
    if (!curKey || k === curKey) return;
    const g = (groupOf(curKey) ?? [curKey]).filter((x) => x !== k);
    if (g.length >= MAX_PANES) { toast(`Ya hay ${MAX_PANES} paneles: quita uno para añadir otro.`); return; }
    g.splice(g.indexOf(curKey) + 1, 0, k);
    const rest = splits.map((x) => x.filter((y) => y !== k && !g.includes(y))).filter((x) => x.length > 1);
    setGroups([...rest, g]);
    focusKey(k);
  };
  /** Takes a tab out of its group (the tab stays open). */
  const closePane = (k: string) => {
    const g = groupOf(k);
    if (!g) return;
    setGroups(splits.map((x) => x.filter((y) => y !== k)).filter((x) => x.length > 1));
    if (curKey === k) focusKey(g[g.indexOf(k) - 1] ?? g[g.indexOf(k) + 1]);
  };
  const unsplit = () => {
    const g = groupOf(curKey);
    if (g) setGroups(splits.filter((x) => x !== g));
  };
  /** A tab is going away: leave its group and move the focus to a neighbour. */
  const vacate = (k: string, replacement: string | null) => {
    const g = groupOf(k);
    if (g) setGroups(splits.map((x) => x.filter((y) => y !== k)).filter((x) => x.length > 1));
    if (curKey !== k) return;
    const n = g ? g[g.indexOf(k) - 1] ?? g[g.indexOf(k) + 1] : replacement;
    if (n) focusKey(n);
  };
  const [splitPick, setSplitPick] = useState(false);
  const splitP = usePresence(splitPick);
  const addPane = () => setSplitPick(true);

  const addChat = () => setNewTab("chat");
  const createChat = (opts: { label?: string; model?: string; effort?: string; sessionId?: string }) => {
    const t = newChat(chats.length, opts);
    setChats((ts) => [...ts, t]);
    show(ck(t.id));
  };
  const closeChat = (id: string) => {
    const t = chats.find((x) => x.id === id);
    if (activity[id] === "busy" && !confirm(`"${t?.label}" está trabajando. ¿Cerrar de todos modos?`)) return;
    const idx = visibleChats.findIndex((x) => x.id === id);
    let rest = chats.filter((x) => x.id !== id);
    let vis = rest.filter((c) => !detached.has(c.id));
    if (!vis.length) { const n = newChat(0); rest = [...rest, n]; vis = [n]; }
    setChats(rest);
    const next = vis[Math.min(Math.max(idx, 0), vis.length - 1)].id;
    if (activeChat === id) setActiveChat(next);
    vacate(ck(id), ck(next));
  };
  /** Reopens a past conversation: focus its tab if one holds it, else a new tab resumes it. */
  const openSession = (s: SessionInfo) => {
    const t = chats.find((c) => c.sessionId === s.id) ?? chats.find((c) => c.pastSessions?.includes(s.id));
    if (t) { showChat(t.id); return; }
    const label = s.title.length > 28 ? s.title.slice(0, 28) + "…" : s.title;
    createChat({ label, sessionId: s.id });
  };
  const showChat = (id: string) => {
    if (detached.has(id)) {
      const t = chats.find((c) => c.id === id);
      api.openChatWindow(projectId, id, `${t?.label ?? "Chat"} — ${project?.name ?? ""}`);
      return;
    }
    show(ck(id));
  };
  /** Moves a chat into its own window; the conversation resumes there from its session. */
  const popOut = async (id: string, atCursor = false) => {
    const t = chats.find((c) => c.id === id);
    if (!t || !project) return;
    if (activity[id] === "busy" && !confirm(`"${t.label}" está trabajando. Moverlo a otra ventana interrumpe la respuesta en curso. ¿Continuar?`)) return;
    localStorage.setItem(handoffKey(id), JSON.stringify(t));
    const vis = visibleChats.filter((c) => c.id !== id);
    let next = vis[Math.max(0, visibleChats.findIndex((c) => c.id === id) - 1)]?.id;
    if (!next) {
      const fresh = newChat(chats.length);
      setChats((cs) => [...cs, fresh]);
      next = fresh.id;
    }
    setDetached((d) => new Set(d).add(id));
    if (activeChat === id) setActiveChat(next);
    vacate(ck(id), ck(next));
    await api.claudeStop(id).catch(() => {});
    api.openChatWindow(projectId, id, `${t.label} — ${project.name}`, atCursor).catch((e) => toast(String(e), "error"));
  };
  const onReattach = (id: string) => {
    setDetached((d) => { const n = new Set(d); n.delete(id); return n; });
    if (chats.some((c) => c.id === id)) show(ck(id));
  };

  // Latest handlers for listeners, drags and stable callbacks that outlive a render.
  const live = useRef({ splitRight, popOut, onReattach, patchChat, show, addPane, groupOf, curKey, openFile: (_p: string, _l?: number, _c?: number, _k?: "file" | "diff") => {} });

  // Popped-out chat windows report back here.
  useEffect(() => {
    const w = getCurrentWindow();
    const uns = [
      w.listen<{ tabId: string; patch: Partial<TabMeta> }>("chat-meta", ({ payload }) => live.current.patchChat(payload.tabId, payload.patch)),
      w.listen<{ tabId: string }>("chat-reattach", ({ payload }) => live.current.onReattach(payload.tabId)),
      w.listen<{ path: string; line?: number; col?: number; kind?: "file" | "diff" }>("celeste-open-file", ({ payload }) => {
        live.current.openFile(payload.path, payload.line, payload.col, payload.kind ?? "file");
      }),
    ];
    // After a reload, chats whose window is still open stay out there.
    getAllWindows().then((ws) => {
      const prefix = `chat-${projectId}__`;
      const ids = ws.map((x) => x.label).filter((l) => l.startsWith(prefix)).map((l) => l.slice(prefix.length));
      if (ids.length) setDetached(new Set(ids));
    }).catch(() => {});
    return () => uns.forEach((u) => u.then((f) => f()));
  }, [projectId]);

  // ── Files ──
  const openFile = useCallback((path: string, line?: number, col?: number, kind: "file" | "diff" = "file") => {
    const key = fileKey(kind, path);
    if (kind === "file") setRecent((r) => [path, ...r.filter((x) => normPath(x) !== normPath(path))].slice(0, 12));
    setFiles((fs) => (fs.some((f) => f.key === key) ? fs : [...fs, { key, kind, path }]));
    live.current.show(fk(key));
    if (line) setReveal({ line, col, nonce: Date.now() });
  }, []);
  const openDiff = useCallback((path: string) => openFile(path, undefined, undefined, "diff"), [openFile]);
  const closeFileTab = (key: string) => {
    const f = files.find((x) => x.key === key);
    if (!f) return;
    const stillUsed = f.kind === "browser" || files.some((x) => x.key !== key && x.kind !== "browser" && normPath(x.path) === normPath(f.path));
    if (!stillUsed && isDirty(f.path) && !confirm(`"${baseName(f.path)}" tiene cambios sin guardar. ¿Cerrar y descartarlos?`)) return;
    if (!stillUsed) closeFile(f.path);
    const idx = files.findIndex((x) => x.key === key);
    const rest = files.filter((x) => x.key !== key);
    setFiles(rest);
    const next = rest[Math.min(idx, rest.length - 1)];
    if (activeFile === key) setActiveFile(next?.key ?? null);
    vacate(fk(key), next ? fk(next.key) : activeChat ? ck(activeChat) : null);
  };

  const closeOtherFiles = (keep: string) => {
    const others = files.filter((f) => f.key !== keep);
    const dirty = others.filter((f) => f.kind !== "browser" && isDirty(f.path));
    if (dirty.length && !confirm(`${dirty.length} archivo(s) tienen cambios sin guardar. ¿Cerrarlos y descartarlos?`)) return;
    const kept = files.find((f) => f.key === keep);
    others.forEach((f) => { if (f.kind !== "browser" && (!kept || normPath(kept.path) !== normPath(f.path))) closeFile(f.path); });
    setFiles(kept ? [kept] : []);
    show(fk(keep));
  };

  /** Opens the built-in browser: a URL, a project file (previewed from a local server) or a blank tab. */
  const openBrowser = useCallback(async (target?: { url?: string; file?: string }) => {
    let url = target?.url ?? "";
    if (target?.file) {
      try { url = await previewUrlFor(root, target.file); } catch (e) { toast(String(e), "error"); return; }
    }
    const key = "browser:" + uid();
    setFiles((fs) => [...fs, { key, kind: "browser", path: url }]);
    live.current.show(fk(key));
  }, [root, toast]);
  const setBrowserUrl = useCallback((key: string, url: string) => {
    setFiles((fs) => fs.map((f) => (f.key === key && f.path !== url ? { ...f, path: url } : f)));
  }, []);
  // Links to local servers (terminal, chat) open here instead of in the system browser.
  useEffect(() => {
    const h = (e: Event) => {
      const url = (e as CustomEvent<{ url: string }>).detail?.url;
      if (!url) return;
      e.preventDefault();
      openBrowser({ url });
    };
    window.addEventListener("celeste-open-browser", h);
    return () => window.removeEventListener("celeste-open-browser", h);
  }, [openBrowser]);

  /** Attaches a note to the active chat's next message (shows the chat if hidden). */
  const sendNoteToChat = (rel: string) => {
    if (!activeChat) return;
    if (!panes.includes(ck(activeChat))) live.current.show(ck(activeChat));
    setTimeout(() => window.dispatchEvent(new CustomEvent("celeste-insert", { detail: { tabId: activeChat, file: rel } })), 60);
    toast("Nota adjuntada al chat");
  };

  const insertInChat = useCallback(
    (text: string) => {
      if (!activeChat) return;
      live.current.show(ck(activeChat));
      window.dispatchEvent(new CustomEvent("celeste-insert", { detail: { tabId: activeChat, text } }));
    },
    [activeChat],
  );

  const askAbout = useCallback(
    (path: string) => {
      if (!activeChat) return;
      const c = ck(activeChat), f = fk(fileKey("file", path));
      const L = live.current;
      if (L.groupOf(f)?.includes(c)) L.show(c);
      else if (L.curKey === f) L.splitRight(c);
      else L.show(c);
      const rel = (relativeTo(root, path) ?? path).replace(/\\/g, "/");
      setTimeout(() => window.dispatchEvent(new CustomEvent("celeste-insert", { detail: { tabId: activeChat, file: rel } })), 60);
    },
    [activeChat, root],
  );

  const showPanel = (p: SidePanel) => {
    setSideOpen(true);
    setPanel(p);
    if (p === "search") setSearchFocus((k) => k + 1);
  };

  live.current = { splitRight, popOut, onReattach, patchChat, show, addPane, groupOf, curKey, openFile };

  // ── Tab drag: reorder in the bar, drop on the right half to split, drop outside to pop out ──
  const reorder = (kind: "chat" | "file", id: string, x: number) => {
    const els = [...(pillsRef.current?.querySelectorAll<HTMLElement>(`[data-tab-kind="${kind}"]`) ?? [])].filter((el) => el.dataset.tabId !== id);
    const before = els.find((el) => { const r = el.getBoundingClientRect(); return x < r.left + r.width / 2; })?.dataset.tabId ?? null;
    const move = <T,>(arr: T[], key: (t: T) => string) => {
      const item = arr.find((t) => key(t) === id);
      if (!item) return arr;
      const rest = arr.filter((t) => key(t) !== id);
      const i = before ? rest.findIndex((t) => key(t) === before) : rest.length;
      const out = [...rest.slice(0, i), item, ...rest.slice(i)];
      return out.every((t, k) => t === arr[k]) ? arr : out;
    };
    if (kind === "chat") setChats((cs) => move(cs, (c) => c.id));
    else setFiles((fs) => move(fs, (f) => f.key));
  };
  const startTabDrag = (e: React.PointerEvent, kind: "chat" | "file", id: string, label: string) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button,input")) return;
    const x0 = e.clientX, y0 = e.clientY, pid = e.pointerId;
    let on = false;
    const zoneAt = (x: number, y: number): DropZone => {
      if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) return kind === "chat" ? "out" : "none";
      const pr = pillsRef.current?.getBoundingClientRect();
      if (pr && y >= pr.top - 10 && y <= pr.bottom + 18) return "tabs";
      const cr = contentRef.current?.getBoundingClientRect();
      if (cr && y > cr.top && y < cr.bottom && x > cr.left + cr.width / 2) return "split";
      return "none";
    };
    const move = (ev: PointerEvent) => {
      if (!on) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        on = true;
        // Capture on <body> so the drag keeps reporting outside the window and survives the tab moving in the DOM.
        try { document.body.setPointerCapture(pid); } catch {}
        document.body.classList.add("tab-dragging");
      }
      const zone = zoneAt(ev.clientX, ev.clientY);
      if (zone === "tabs") reorder(kind, id, ev.clientX);
      setTabDrag({ kind, id, label, x: ev.clientX, y: ev.clientY, zone });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (!on) return;
      try { document.body.releasePointerCapture(pid); } catch {}
      document.body.classList.remove("tab-dragging");
      justDragged.current = true;
      setTimeout(() => (justDragged.current = false), 0);
      setTabDrag(null);
      const zone = ev.type === "pointercancel" ? "none" : zoneAt(ev.clientX, ev.clientY);
      if (zone === "split") live.current.splitRight(kind === "chat" ? ck(id) : fk(id));
      else if (zone === "out") live.current.popOut(id, true);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  useEffect(() => {
    if (!tabMenu) return;
    const close = () => setTabMenu(null);
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", key);
    window.addEventListener("blur", close);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", key);
      window.removeEventListener("blur", close);
      window.removeEventListener("resize", close);
    };
  }, [tabMenu]);
  const openTabMenu = (e: React.MouseEvent, kind: "chat" | "file", id: string, from: "pill" | "side" = "pill") => {
    e.preventDefault();
    setTabMenu({ x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - 220), kind, id, from });
  };

  const commands: Command[] = useMemo(
    () => [
      { id: "chat", label: "Nuevo chat con Claude", hint: "Ctrl+T", run: addChat },
      { id: "term", label: "Nueva terminal", hint: "Ctrl+Shift+`", run: () => { setTermOpen(true); setNewTerm((t) => ({ n: t.n + 1 })); } },
      { id: "termt", label: "Mostrar/ocultar terminal", hint: "Ctrl+J", run: () => setTermOpen((o) => !o) },
      { id: "notes", label: "Mostrar/ocultar notas", hint: "Ctrl+Shift+N", run: () => setNotesOpen((o) => !o) },
      { id: "browser", label: "Abrir navegador interno", hint: "Ctrl+Shift+B", run: () => openBrowser() },
      { id: "preview", label: "Previsualizar index.html del proyecto", run: () => openBrowser({ file: root + "/index.html" }) },
      { id: "split", label: "Dividir: mostrar otra pestaña al lado (hasta 3)", hint: "Ctrl+Shift+D", run: () => live.current.addPane() },
      { id: "side", label: "Mostrar/ocultar barra lateral", hint: "Ctrl+B", run: () => setSideOpen((o) => !o) },
      { id: "files", label: "Ver explorador de archivos", hint: "Ctrl+Shift+E", run: () => showPanel("files") },
      { id: "search", label: "Buscar en el proyecto", hint: "Ctrl+Shift+F", run: () => showPanel("search") },
      { id: "git", label: "Ver control de código (Git)", hint: "Ctrl+Shift+G", run: () => showPanel("git") },
      { id: "history", label: "Historial de chats del proyecto", run: () => showPanel("history") },
      { id: "settings", label: "Ajustes (tema, cuentas, MCP)", hint: "Ctrl+,", run: () => setSettingsOpen(true) },
      { id: "home", label: "Ir a la pantalla de inicio", run: () => api.openHomeWindow() },
      { id: "explorer", label: "Abrir carpeta en el Explorador de Windows", run: () => openPath(root) },
      { id: "pull", label: "Git: Pull", run: () => api.git(root, ["pull", "--ff-only"]).then((r) => { toast(r.ok ? "Pull completado" : r.stderr, r.ok ? "info" : "error"); refreshGit(); }) },
      { id: "push", label: "Git: Push", run: () => api.git(root, ["push"]).then((r) => { toast(r.ok ? "Push completado" : r.stderr, r.ok ? "info" : "error"); refreshGit(); }) },
      ...projects.filter((p) => p.id !== projectId).map((p) => ({ id: "p" + p.id, label: `Abrir proyecto: ${p.name}`, run: () => api.openProjectWindow(p.id) })),
    ],
    [projects, projectId, root, chats.length, openBrowser],
  );

  // ── Shortcuts (capture phase so Monaco/xterm don't swallow them) ──
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (!e.ctrlKey) return;
      const k = e.key.toLowerCase();
      let handled = true;
      if (k === "p" && e.shiftKey) setPalette(">");
      else if (k === "p") setPalette("");
      else if (k === "t" && !e.shiftKey) addChat();
      else if (k === "`" && e.shiftKey) { setTermOpen(true); setNewTerm((t) => ({ n: t.n + 1 })); }
      else if ((k === "j" && !e.shiftKey) || k === "`" || e.code === "Backquote") setTermOpen((o) => !o);
      else if (k === "b" && !e.shiftKey) setSideOpen((o) => !o);
      else if (k === "b" && e.shiftKey) openBrowser();
      else if (k === "n" && e.shiftKey) setNotesOpen((o) => !o);
      else if (k === "\\" || (k === "d" && e.shiftKey)) live.current.addPane();
      else if (k === "f" && e.shiftKey) showPanel("search");
      else if (k === "e" && e.shiftKey) showPanel("files");
      else if (k === "g" && e.shiftKey) showPanel("git");
      else if (k === ",") { e.preventDefault(); setSettingsOpen(true); }
      else if (k === "w") {
        if (focus === "file" && activeFile) closeFileTab(activeFile);
        else if (activeChat) closeChat(activeChat);
      } else if (k === "tab") {
        const i = visibleChats.findIndex((t) => t.id === activeChat);
        const n = visibleChats[(i + (e.shiftKey ? -1 : 1) + visibleChats.length) % visibleChats.length];
        if (n) showChat(n.id);
      } else handled = false;
      if (handled) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener("keydown", h, true);
    return () => window.removeEventListener("keydown", h, true);
  });

  // ── Resizers ──
  const drag = (onMove: (e: MouseEvent) => void, done: () => void) => (ev: React.MouseEvent) => {
    ev.preventDefault();
    document.body.classList.add("dragging");
    const up = () => {
      document.body.classList.remove("dragging");
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", up);
      done();
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", up);
  };

  const wsApi: WorkspaceApi = useMemo(
    () => ({ root, openFile, openDiff, openBrowser, git, refreshGit, fsVersion, changedDirs, insertInChat, askAbout, toast }),
    [root, openFile, openDiff, openBrowser, git, refreshGit, fsVersion, changedDirs, insertInChat, askAbout, toast],
  );

  if (error) return <div className="fatal">No se pudo abrir el proyecto: {error}</div>;
  if (!project) return <div className="fatal muted">Cargando…</div>;

  const curFile = focus === "file" ? files.find((f) => fk(f.key) === curKey) ?? null : null;
  const multi = panes.length > 1;
  const changesCount = git?.files.length ?? 0;

  return (
    <WorkspaceCtx.Provider value={wsApi}>
      <div className="ws" style={{ "--side-w": sideOpen ? `${sideW}px` : "52px" } as React.CSSProperties}>
        {/* ───────── Collapsed sidebar: icon rail ───────── */}
        {!sideP.mounted && (
          <aside className="rail">
            <button className="rail-btn" onClick={() => setSideOpen(true)} title="Expandir barra lateral (Ctrl+B)"><IconSidebar size={17} /></button>
            <div className="rail-sep" />
            <button className="rail-btn" onClick={addChat} title="Nuevo chat (Ctrl+T)"><IconChatPlus size={17} /></button>
            <button className="rail-btn" onClick={() => setPalette("")} title="Ir a archivo (Ctrl+P)"><IconGoto size={17} /></button>
            <button className={`rail-btn ${termOpen ? "on" : ""}`} onClick={() => setTermOpen((o) => !o)} title="Terminal (Ctrl+J)"><IconTerminal size={17} /></button>
            <button className="rail-btn" onClick={() => openBrowser()} title="Navegador interno (Ctrl+Shift+B)"><IconGlobe size={17} /></button>
            <button className={`rail-btn ${notesOpen ? "on" : ""}`} onClick={() => setNotesOpen((o) => !o)} title="Notas (Ctrl+Shift+N)"><IconRightbar size={17} open={notesOpen} /></button>
            <div className="rail-sep" />
            <button className="rail-btn" onClick={() => showPanel("files")} title="Archivos (Ctrl+Shift+E)"><IconFolder size={17} /></button>
            <button className="rail-btn" onClick={() => showPanel("search")} title="Buscar (Ctrl+Shift+F)"><IconSearch size={17} /></button>
            <button className="rail-btn" onClick={() => showPanel("git")} title="Git (Ctrl+Shift+G)">
              <IconGit size={17} />
              {changesCount > 0 && <span className="rail-badge">{changesCount > 99 ? "99+" : changesCount}</span>}
            </button>
            <div className="rail-sep" />
            <div className="rail-chats">
              {chats.map((t) => (
                <button
                  key={t.id}
                  className={`rail-chat ${ck(t.id) === curKey ? "on" : panes.includes(ck(t.id)) ? "shown" : ""} ${activity[t.id] ?? "idle"} ${detached.has(t.id) ? "detached" : ""}`}
                  onClick={() => showChat(t.id)}
                  onContextMenu={(e) => openTabMenu(e, "chat", t.id, "side")}
                  title={t.label + (detached.has(t.id) ? " (en otra ventana)" : "")}
                >
                  {t.label.trim().charAt(0).toUpperCase() || "·"}
                </button>
              ))}
            </div>
            <span className="spacer" />
            <button className="rail-btn" onClick={() => setSettingsOpen(true)} title="Ajustes (Ctrl+,)"><IconGear size={17} /></button>
            <button className="rail-btn" onClick={() => api.openHomeWindow()} title="Inicio"><IconHome size={17} /></button>
          </aside>
        )}
        {/* ───────── Sidebar ───────── */}
        {sideP.mounted && (
          <aside
            className={`sb ${sideP.closing ? "anim-out" : sideIn ? "anim-in" : ""}`}
            style={{ width: sideW, "--w": `${sideW}px` } as React.CSSProperties}
            onAnimationEnd={(e) => { if (e.target === e.currentTarget) setSideIn(false); }}
          >
            <div className="sb-head">
              <button className="proj-switch" onClick={() => setSwitcher((s) => !s)}>
                <span className="proj-name">{project.name}</span>
                <span className="muted">⌄</span>
              </button>
              <button className="sb-collapse" onClick={() => setSideOpen(false)} title="Plegar barra lateral (Ctrl+B)"><IconSidebar size={16} open /></button>
              {switcher && (
                <div className="switcher" onMouseLeave={() => setSwitcher(false)}>
                  <button onClick={() => { setSwitcher(false); api.openHomeWindow(); }}>⌂ Inicio</button>
                  <div className="sw-sep" />
                  {projects.map((p) => (
                    <button key={p.id} className={p.id === projectId ? "on" : ""} onClick={() => { setSwitcher(false); if (p.id !== projectId) api.openProjectWindow(p.id); }}>
                      {p.name}
                    </button>
                  ))}
                  <div className="sw-sep" />
                  <button onClick={() => { setSwitcher(false); openPath(root); }}>📂 Abrir en el Explorador</button>
                </div>
              )}
            </div>

            <nav className="sb-nav">
              <button onClick={addChat}><span className="ni"><IconChatPlus /></span> Nuevo chat <kbd>Ctrl T</kbd></button>
              <button onClick={() => setPalette("")}><span className="ni">⌕</span> Ir a archivo <kbd>Ctrl P</kbd></button>
              <button onClick={() => setTermOpen((o) => !o)}><span className="ni">›_</span> Terminal <kbd>Ctrl J</kbd></button>
              <button onClick={() => openBrowser()}><span className="ni"><IconGlobe size={14} /></span> Navegador <kbd>Ctrl ⇧ B</kbd></button>
            </nav>

            <div className="seg">
              <button className={panel === "files" ? "on" : ""} onClick={() => showPanel("files")}>Archivos</button>
              <button className={panel === "search" ? "on" : ""} onClick={() => showPanel("search")}>Buscar</button>
              <button className={panel === "git" ? "on" : ""} onClick={() => showPanel("git")}>
                Git{changesCount > 0 && <span className="seg-badge">{changesCount}</span>}
              </button>
              <button className={`seg-icon ${panel === "history" ? "on" : ""}`} onClick={() => showPanel("history")} title="Historial de chats">
                <IconHistory size={13} />
              </button>
            </div>

            <div className="sb-panel">
              <div style={{ display: panel === "files" ? "block" : "none" }}><FileTree activePath={curFile?.path} /></div>
              {panel === "search" && <SearchPanel focusKey={searchFocus} />}
              {panel === "git" && <GitPanel />}
              {panel === "history" && <HistoryPanel root={root} chats={chats} onOpen={openSession} refreshKey={chats.length} />}
            </div>

            <div className="sb-section">
              <div className="sb-section-head">
                Chats <span className="count">{chats.length}</span>
                <span className="spacer" />
                <button onClick={addChat} title="Nuevo chat">＋</button>
              </div>
              <div className="chat-list">
                {chats.map((t) => (
                  <div
                    key={t.id}
                    className={`chat-item ${ck(t.id) === curKey ? "on" : ""} ${activity[t.id] ?? "idle"} ${detached.has(t.id) ? "detached" : ""}`}
                    onClick={() => showChat(t.id)}
                    onDoubleClick={() => setEditing("side:" + t.id)}
                    onContextMenu={(e) => openTabMenu(e, "chat", t.id, "side")}
                    title={detached.has(t.id) ? "Abierto en otra ventana" : undefined}
                  >
                    <span className="chat-dot" />
                    {editing === "side:" + t.id ? (
                      <RenameInput value={t.label} onDone={(v) => { patchChat(t.id, { label: v || t.label }); setEditing(null); }} />
                    ) : (
                      <span className="chat-label">{t.label}</span>
                    )}
                    <span className="chat-state">{detached.has(t.id) ? "↗ ventana" : activity[t.id] === "busy" ? "trabajando" : activity[t.id] === "attention" ? "espera" : ""}</span>
                    <button className="chat-x" onClick={(e) => { e.stopPropagation(); closeChat(t.id); }}>×</button>
                  </div>
                ))}
              </div>
            </div>

            <div className="sb-foot">
              <button onClick={() => api.openHomeWindow()} title="Inicio">⌂</button>
              <button className="foot-gear" onClick={() => setSettingsOpen(true)} title="Ajustes (Ctrl+,)"><IconGear size={15} /></button>
              {git?.isRepo && <span className="foot-branch" onClick={() => showPanel("git")}>⑂ {git.branch}</span>}
              <span className="spacer" />
              <span className="muted small">{project.path.length > 34 ? "…" + project.path.slice(-33) : project.path}</span>
            </div>
          </aside>
        )}
        {sideOpen && !sideP.closing && (
          <div
            className="vsplit"
            onMouseDown={drag(
              (e) => setSideW(Math.min(520, Math.max(220, e.clientX))),
              () => localStorage.setItem("celeste.sideW", String(sideW)),
            )}
          />
        )}

        {/* ───────── Main ───────── */}
        <main className="mainpane">
          <header className="topbar">
            <div className="pills" ref={pillsRef}>
              {visibleChats.map((t) => (
                <div
                  key={t.id}
                  data-tab-kind="chat"
                  data-tab-id={t.id}
                  className={`pill-tab pill-chat ${ck(t.id) === curKey ? "on" : ""} ${multi && panes.includes(ck(t.id)) ? "in-pane" : ""} ${tabDrag?.id === t.id ? "drag" : ""} ${activity[t.id] ?? "idle"}`}
                  onClick={() => { if (!justDragged.current) showChat(t.id); }}
                  onDoubleClick={() => setEditing("pill:" + t.id)}
                  onContextMenu={(e) => openTabMenu(e, "chat", t.id)}
                  onPointerDown={(e) => startTabDrag(e, "chat", t.id, t.label)}
                  onMouseDown={(e) => { if (e.button === 1) { e.preventDefault(); closeChat(t.id); } }}
                  title="Arrastra para mover · suelta a la derecha para dividir · fuera de la ventana para separarla"
                >
                  <span className="pill-dot" />
                  {groupOf(ck(t.id)) && <span className="pill-grp" title="Parte de una vista dividida"><IconSplit size={11} /></span>}
                  {editing === "pill:" + t.id ? (
                    <RenameInput value={t.label} onDone={(v) => { patchChat(t.id, { label: v || t.label }); setEditing(null); }} />
                  ) : (
                    <span className="pill-label">{t.label}</span>
                  )}
                  {editing !== "pill:" + t.id && (
                    <button className="pill-edit" title="Renombrar" onClick={(e) => { e.stopPropagation(); setEditing("pill:" + t.id); }}><IconPencil size={12} /></button>
                  )}
                  <button className="pill-x" onClick={(e) => { e.stopPropagation(); closeChat(t.id); }}>×</button>
                </div>
              ))}
              <button className="pill-add" onClick={addChat} title="Nueva pestaña (Ctrl+T)">＋</button>
              {files.length > 0 && <span className="pill-sep" />}
              {files.map((f) => (
                <div
                  key={f.key}
                  data-tab-kind="file"
                  data-tab-id={f.key}
                  className={`pill-tab file ${fk(f.key) === curKey ? "on" : ""} ${multi && panes.includes(fk(f.key)) ? "in-pane" : ""} ${tabDrag?.id === f.key ? "drag" : ""}`}
                  onClick={() => { if (!justDragged.current) show(fk(f.key)); }}
                  onContextMenu={(e) => openTabMenu(e, "file", f.key)}
                  onPointerDown={(e) => startTabDrag(e, "file", f.key, tabName(f))}
                  onMouseDown={(e) => { if (e.button === 1) { e.preventDefault(); closeFileTab(f.key); } }}
                  title={f.path || "Navegador"}
                >
                  {tabIcon(f)}
                  {groupOf(fk(f.key)) && <span className="pill-grp" title="Parte de una vista dividida"><IconSplit size={11} /></span>}
                  <span className="pill-label">{tabName(f)}{f.kind === "diff" && <span className="muted"> (cambios)</span>}</span>
                  {f.kind !== "browser" && isDirty(f.path) ? (
                    <button className="pill-x dirty" onClick={(e) => { e.stopPropagation(); closeFileTab(f.key); }}>●</button>
                  ) : (
                    <button className="pill-x" onClick={(e) => { e.stopPropagation(); closeFileTab(f.key); }}>×</button>
                  )}
                </div>
              ))}
            </div>
            <div className="tabs-more">
              <button className={`icon-btn ${tabsMenu ? "on" : ""}`} onClick={() => setTabsMenu((o) => !o)} title="Todas las pestañas">⌄</button>
              {tabsMenu && (
                <div className="tabs-menu" onMouseLeave={() => setTabsMenu(false)}>
                  <div className="tabs-menu-head">Chats</div>
                  {chats.map((t) => (
                    <button key={t.id} className={ck(t.id) === curKey ? "on" : ""} onClick={() => { showChat(t.id); setTabsMenu(false); }}>
                      <span className="pill-dot" />
                      <span className="pill-label">{t.label}</span>
                      {detached.has(t.id) && <span className="muted small">↗ ventana</span>}
                    </button>
                  ))}
                  {files.length > 0 && <div className="tabs-menu-head">Archivos</div>}
                  {files.map((f) => (
                    <button key={f.key} className={fk(f.key) === curKey ? "on" : ""} onClick={() => { show(fk(f.key)); setTabsMenu(false); }}>
                      {tabIcon(f)}
                      <span className="pill-label">{tabName(f)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="top-actions">
              <button className={`icon-btn split-btn ${multi ? "on" : ""}`} onClick={addPane} title={`Dividir: elegir otra pestaña para mostrar al lado — ${panes.length}/${MAX_PANES} (Ctrl+Shift+D)`}>
                <IconSplit size={16} />
                {multi && <span className="split-count">{panes.length}</span>}
              </button>
              <button className="icon-btn" onClick={() => openBrowser()} title="Navegador interno (Ctrl+Shift+B)"><IconGlobe size={15} /></button>
              <button className={`icon-btn ${termOpen ? "on" : ""}`} onClick={() => setTermOpen((o) => !o)} title="Terminal (Ctrl+J)">›_</button>
              <button className={`icon-btn ${notesOpen ? "on" : ""}`} onClick={() => setNotesOpen((o) => !o)} title="Notas (Ctrl+Shift+N)"><IconRightbar size={16} open={notesOpen} /></button>
            </div>
          </header>

          <div className="content" ref={contentRef}>
            {files.filter((f) => f.kind === "browser" || panes.includes(fk(f.key))).map((f) => {
              const k = fk(f.key);
              const i = panes.indexOf(k);
              return (
                <div
                  key={k}
                  className={`pane-col editor-col ${multi && k === curKey ? "focused" : ""}`}
                  style={{ order: i, display: i >= 0 ? undefined : "none" }}
                  onMouseDownCapture={() => { if (k !== curKey) { setCur(k); setActiveFile(f.key); } }}
                >
                  {multi && (
                    <div className="col-head">
                      {tabIcon(f)}
                      <span className="col-title" title={f.path}>{tabName(f)}{f.kind === "diff" && " (cambios)"}</span>
                      <span className="spacer" />
                      <button title="Quitar de la vista dividida (el archivo sigue abierto)" onClick={() => closePane(k)}>×</button>
                    </div>
                  )}
                  <div className="pane editor-pane">
                    {f.kind === "browser" ? (
                      <BrowserView url={f.path} onNavigate={(u) => setBrowserUrl(f.key, u)} />
                    ) : f.kind === "file" && docKind(f.path) ? (
                      <DocumentView path={f.path} root={root} onError={(m) => toast(m, "error")} />
                    ) : (
                      <EditorArea
                        target={{ kind: f.kind as "file" | "diff", path: f.path, reveal: k === curKey ? reveal : undefined }}
                        root={root}
                        onError={(m) => toast(m, "error")}
                      />
                    )}
                  </div>
                </div>
              );
            })}
            {visibleChats.map((t) => {
              const k = ck(t.id);
              const i = panes.indexOf(k);
              return (
                <div
                  key={t.id}
                  className={`pane-col chat-col ${multi && k === curKey ? "focused" : ""}`}
                  style={{ order: i, display: i >= 0 ? "flex" : "none" }}
                  onMouseDownCapture={() => { if (k !== curKey) { setCur(k); setActiveChat(t.id); } }}
                >
                  {multi && (
                    <div className="col-head">
                      <span className={`pill-dot ${activity[t.id] ?? "idle"}`} />
                      <span className="col-title">{t.label}</span>
                      <span className="spacer" />
                      <button title="Abrir en una ventana nueva" onClick={() => popOut(t.id)}>↗</button>
                      <button title="Quitar de la vista dividida (el chat sigue en las pestañas)" onClick={() => closePane(k)}>×</button>
                    </div>
                  )}
                  <ChatSlot tab={t} cwd={root} active={i >= 0} patchChat={patchChat} setActivity={setActivity} />
                </div>
              );
            })}
            {tabDrag && tabDrag.zone !== "tabs" && tabDrag.zone !== "out" && (
              <div className={`drop-split ${tabDrag.zone === "split" ? "hot" : ""}`}>
                <span>{panes.length >= MAX_PANES && !panes.includes((tabDrag.kind === "chat" ? "c:" : "f:") + tabDrag.id) ? `Ya hay ${MAX_PANES} paneles` : "Dividir a la derecha"}</span>
              </div>
            )}
          </div>

          {termOpen && (
            <div
              className="hsplit"
              onMouseDown={drag(
                (e) => setTermH(Math.min(window.innerHeight - 160, Math.max(120, window.innerHeight - e.clientY))),
                () => localStorage.setItem("celeste.termH", String(termH)),
              )}
            />
          )}
          <div
            className={`term-wrap ${termP.closing ? "anim-out" : termP.mounted ? "anim-in" : ""}`}
            style={{ height: termP.mounted ? termH : 0, display: termP.mounted ? "flex" : "none", flex: "0 1 auto", minHeight: termOpen ? 90 : 0, "--h": `${termH}px` } as React.CSSProperties}
          >
            <TerminalPanel cwd={root} visible={termOpen} onClose={() => setTermOpen(false)} newReq={newTerm} />
          </div>
          <UsageFooter activeChat={activeChat} />
        </main>

        {/* ───────── Notes (right sidebar) ───────── */}
        {notesP.mounted && (
          <>
            {!notesP.closing && <div
              className="vsplit"
              onMouseDown={drag(
                (e) => setNotesW(Math.min(720, Math.max(260, window.innerWidth - e.clientX))),
                () => {},
              )}
            />}
            <div
              className={`notes-wrap ${notesP.closing ? "anim-out" : notesIn ? "anim-in" : ""}`}
              style={{ width: notesW, "--w": `${notesW}px` } as React.CSSProperties}
              onAnimationEnd={(e) => { if (e.target === e.currentTarget) setNotesIn(false); }}
            >
              <NotesPanel onClose={() => setNotesOpen(false)} onSendToChat={sendNoteToChat} />
            </div>
          </>
        )}

        {settingsP.mounted && (
          <div className={`dlg ${settingsP.closing ? "anim-out" : ""}`}>
            <SettingsDialog root={root} isRepo={!!git?.isRepo} onClose={() => setSettingsOpen(false)} />
          </div>
        )}
        {newTabP.mounted && lastNewTab && (
          <div className={`dlg ${newTabP.closing ? "anim-out" : ""}`}>
          <NewTabDialog
            root={root}
            recent={recent}
            initialKind={lastNewTab}
            onChat={(o) => createChat(o)}
            onTerminal={(title, profile) => { setTermOpen(true); setNewTerm((t) => ({ n: t.n + 1, title: title || undefined, profile })); }}
            onFile={(path) => openFile(path)}
            onClose={() => setNewTab(null)}
          />
          </div>
        )}
        {tabDrag && (
          <>
            <div className={`tab-ghost ${tabDrag.zone}`} style={{ left: tabDrag.x + 14, top: tabDrag.y + 12 }}>
              {tabDrag.label}
              <span>{tabDrag.zone === "tabs" ? "Mover" : tabDrag.zone === "split" ? "Dividir a la derecha" : tabDrag.zone === "out" ? "Abrir en ventana nueva" : "Cancelar"}</span>
            </div>
            {tabDrag.kind === "chat" && <div className="drag-hint">Suelta en la mitad derecha para dividir · fuera de la ventana para abrirla aparte</div>}
          </>
        )}
        {tabMenu && (() => {
          const m = tabMenu;
          const pick = (fn: () => void) => () => { setTabMenu(null); fn(); };
          const t = chats.find((c) => c.id === m.id);
          return (
            <div className="ctx-menu" style={{ left: m.x, top: m.y }} onMouseDown={(e) => e.stopPropagation()}>
              {m.kind === "chat" && t ? (
                <>
                  {detached.has(t.id) ? (
                    <button onClick={pick(() => showChat(t.id))}>Ir a su ventana</button>
                  ) : (
                    <>
                      <button onClick={pick(() => setEditing((m.from === "side" ? "side:" : "pill:") + t.id))}>Renombrar</button>
                      <button onClick={pick(() => splitRight(ck(t.id)))}>Dividir a la derecha</button>
                      <button onClick={pick(() => popOut(t.id))}>Abrir en ventana nueva</button>
                      {multi && panes.includes(ck(t.id)) && <button onClick={pick(() => closePane(ck(t.id)))}>Quitar de la vista dividida</button>}
                    </>
                  )}
                  <button className="danger" onClick={pick(() => closeChat(t.id))}>Cerrar chat</button>
                </>
              ) : (
                <>
                  <button onClick={pick(() => splitRight(fk(m.id)))}>Dividir a la derecha</button>
                  {multi && panes.includes(fk(m.id)) && <button onClick={pick(() => closePane(fk(m.id)))}>Quitar de la vista dividida</button>}
                  <button onClick={pick(() => closeFileTab(m.id))}>Cerrar</button>
                  <button onClick={pick(() => closeOtherFiles(m.id))}>Cerrar los demás</button>
                </>
              )}
            </div>
          );
        })()}
        {splitP.mounted && (
          <div className={`dlg ${splitP.closing ? "anim-out" : ""}`}>
          <SplitPicker
            count={panes.length}
            max={MAX_PANES}
            items={[
              ...visibleChats.filter((c) => !panes.includes(ck(c.id))).map((c) => ({
                key: ck(c.id),
                label: c.label,
                hint: groupOf(ck(c.id)) ? "Chat · sale de su otra división" : activity[c.id] === "busy" ? "Chat · trabajando" : "Chat",
                icon: <span className={`pill-dot ${activity[c.id] ?? "idle"}`} />,
              })),
              ...files.filter((f) => !panes.includes(fk(f.key))).map((f) => ({
                key: fk(f.key),
                label: tabName(f) + (f.kind === "diff" ? " (cambios)" : ""),
                hint: (groupOf(fk(f.key)) ? "sale de su otra división · " : "") + (f.kind === "browser" ? f.path || "Navegador" : f.path.startsWith(root) ? f.path.slice(root.length + 1) : f.path),
                icon: tabIcon(f),
              })),
            ]}
            onPick={(k) => splitRight(k)}
            onNewChat={() => { const t = newChat(chats.length); setChats((ts) => [...ts, t]); splitRight(ck(t.id)); }}
            onUnsplit={multi ? unsplit : null}
            onClose={() => setSplitPick(false)}
          />
          </div>
        )}
        {paletteP.mounted && lastPalette !== null && (
          <div className={`dlg ${paletteP.closing ? "anim-out" : ""}`}>
            <Palette root={root} initial={lastPalette} commands={commands} onOpenFile={(p) => openFile(p)} onClose={() => setPalette(null)} />
          </div>
        )}
        <div className="toasts">
          {toasts.map((t) => <div key={t.id} className={`toast ${t.tone}`}>{t.msg}</div>)}
        </div>
      </div>
    </WorkspaceCtx.Provider>
  );
}

function RenameInput({ value, onDone }: { value: string; onDone: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const since = useRef(Date.now());
  const done = useRef(false);
  useEffect(() => {
    // Opening a chat focuses its composer; take the focus back right after.
    const t = setTimeout(() => { ref.current?.focus(); ref.current?.select(); }, 30);
    return () => clearTimeout(t);
  }, []);
  const finish = (v: string) => {
    if (done.current) return;
    done.current = true;
    onDone(v);
  };
  return (
    <input
      ref={ref}
      className="rename-input"
      defaultValue={value}
      size={Math.max(8, value.length + 2)}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
      onBlur={(e) => {
        // Ignore the blur caused by the composer grabbing focus as the chat opens.
        if (Date.now() - since.current < 300) { setTimeout(() => ref.current?.focus(), 0); return; }
        finish(e.target.value.trim());
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish((e.target as HTMLInputElement).value.trim());
        if (e.key === "Escape") finish(value);
      }}
    />
  );
}

/** Binds per-tab callbacks once so ChatPanel effects stay stable. */
function ChatSlot({
  tab, cwd, active, patchChat, setActivity,
}: {
  tab: TabMeta;
  cwd: string;
  active: boolean;
  patchChat: (id: string, p: Partial<TabMeta>) => void;
  setActivity: React.Dispatch<React.SetStateAction<Record<string, TabActivity>>>;
}) {
  const id = tab.id;
  const labelRef = useRef(tab.label);
  labelRef.current = tab.label;
  const onMeta = useCallback((p: Partial<TabMeta>) => patchChat(id, p), [id, patchChat]);
  const onActivity = useCallback(
    (a: TabActivity) => setActivity((s) => (s[id] === a ? s : { ...s, [id]: a })),
    [id, setActivity],
  );
  const onFirstMessage = useCallback(
    (text: string) => {
      if (/^(Nuevo chat|Nueva pestaña)/.test(labelRef.current) && text) {
        const short = text.replace(/\s+/g, " ").slice(0, 28);
        patchChat(id, { label: short + (text.length > 28 ? "…" : "") });
      }
    },
    [id, patchChat],
  );
  return <ChatPanel tab={tab} cwd={cwd} active={active} onMeta={onMeta} onActivity={onActivity} onFirstMessage={onFirstMessage} />;
}
