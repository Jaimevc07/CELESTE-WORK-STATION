import { useCallback, useEffect, useMemo, useState } from "react";
import { emitTo } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ChatPanel, type TabActivity } from "../chat/ChatPanel";
import { api, type GitStatus, type Project, type TabMeta } from "../lib/api";
import { WorkspaceCtx, type WorkspaceApi } from "./ctx";
import { UsageFooter } from "./UsageFooter";

/** Key under which the project window hands a tab over before popping it out. */
export const handoffKey = (tabId: string) => `celeste.handoff.${tabId}`;

/**
 * A single chat popped out of its project window. The project window still owns the tab list:
 * meta changes are sent back to it, and closing this window gives the tab back.
 */
export function ChatWindow({ projectId, tabId }: { projectId: string; tabId: string }) {
  const owner = `project-${projectId}`;
  const [project, setProject] = useState<Project | null>(null);
  const [tab, setTab] = useState<TabMeta | null>(() => {
    try { return JSON.parse(localStorage.getItem(handoffKey(tabId)) || "null"); } catch { return null; }
  });
  const [activity, setActivity] = useState<TabActivity>("idle");
  const [git, setGit] = useState<GitStatus | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.getProject(projectId).then((p) => {
      setProject(p);
      setTab((t) => t ?? p.tabs.find((x) => x.id === tabId) ?? null);
      api.gitStatus(p.path).then(setGit).catch(() => {});
    }).catch((e) => setError(String(e)));
  }, [projectId, tabId]);

  useEffect(() => {
    if (tab && project) getCurrentWindow().setTitle(`${tab.label} — ${project.name}`);
  }, [tab?.label, project?.name]);

  // Closing the window returns the tab to the project window.
  useEffect(() => {
    const un = getCurrentWindow().onCloseRequested(async () => {
      localStorage.removeItem(handoffKey(tabId));
      await emitTo(owner, "chat-reattach", { tabId }).catch(() => {});
    });
    return () => void un.then((f) => f());
  }, [owner, tabId]);

  const onMeta = useCallback((patch: Partial<TabMeta>) => {
    setTab((t) => (t ? { ...t, ...patch } : t));
    emitTo(owner, "chat-meta", { tabId, patch }).catch(() => {});
  }, [owner, tabId]);

  const onFirstMessage = useCallback((text: string) => {
    setTab((t) => {
      if (!t || !/^(Nuevo chat|Nueva pestaña)/.test(t.label) || !text) return t;
      const short = text.replace(/\s+/g, " ").slice(0, 28) + (text.length > 28 ? "…" : "");
      emitTo(owner, "chat-meta", { tabId, patch: { label: short } }).catch(() => {});
      return { ...t, label: short };
    });
  }, [owner, tabId]);

  const root = project?.path ?? "";
  const toOwner = useCallback((path: string, line?: number, col?: number, kind: "file" | "diff" = "file") => {
    emitTo(owner, "celeste-open-file", { path, line, col, kind }).catch(() => {});
    api.openProjectWindow(projectId).catch(() => {});
  }, [owner, projectId]);

  const wsApi: WorkspaceApi = useMemo(() => ({
    root,
    openFile: (p, l, c) => toOwner(p, l, c),
    openDiff: (p) => toOwner(p, undefined, undefined, "diff"),
    git,
    refreshGit: () => { if (root) api.gitStatus(root).then(setGit).catch(() => {}); },
    fsVersion: 0,
    changedDirs: new Set<string>(),
    insertInChat: (text) => window.dispatchEvent(new CustomEvent("celeste-insert", { detail: { tabId, text } })),
    toast: (msg) => console.info(msg),
  }), [root, git, toOwner, tabId]);

  const reattach = async () => {
    localStorage.removeItem(handoffKey(tabId));
    await emitTo(owner, "chat-reattach", { tabId }).catch(() => {});
    await api.openProjectWindow(projectId).catch(() => {});
    getCurrentWindow().destroy();
  };

  if (error) return <div className="fatal">No se pudo abrir el chat: {error}</div>;
  if (!project || !tab) return <div className="fatal muted">{project ? "Este chat ya no existe." : "Cargando…"}</div>;

  return (
    <WorkspaceCtx.Provider value={wsApi}>
      <div className="chat-window">
        <header className="cw-head">
          <span className={`pill-dot cw-dot ${activity}`} />
          <span className="cw-title">{tab.label}</span>
          <span className="cw-proj">{project.name}</span>
          <span className="spacer" />
          <button className="cw-btn" onClick={reattach} title="Devolver esta pestaña a la ventana del proyecto">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></svg>
            Devolver al proyecto
          </button>
        </header>
        <div className="cw-body">
          <ChatPanel tab={tab} cwd={root} active onMeta={onMeta} onActivity={setActivity} onFirstMessage={onFirstMessage} />
        </div>
        <UsageFooter activeChat={tab.id} />
      </div>
    </WorkspaceCtx.Provider>
  );
}
