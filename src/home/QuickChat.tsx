import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { openPath } from "@tauri-apps/plugin-opener";
import { ChatPanel, type TabActivity } from "../chat/ChatPanel";
import { api, timeAgo, type Project, type QuickChat, type TabMeta } from "../lib/api";
import { chatTitle, suggestProjectName } from "../lib/quick";
import { WorkspaceCtx, type WorkspaceApi } from "../workspace/ctx";
import { HomeAsk } from "./HomeAsk";
import { ModalShell, pickFolder, useDefaultParent } from "./shared";

/** Quick chats list, kept in sync with the backend. */
export function useQuickChats() {
  const [chats, setChats] = useState<QuickChat[]>([]);
  const refresh = useCallback(() => api.quickList().then(setChats).catch(() => {}), []);
  useEffect(() => {
    refresh();
    const un = listen("quick-chats-changed", refresh);
    return () => void un.then((f) => f());
  }, [refresh]);
  return { chats, setChats, refresh };
}

interface Props {
  open: boolean;
  chats: QuickChat[];
  setChats: React.Dispatch<React.SetStateAction<QuickChat[]>>;
  /** Selected chat; null shows the "new chat" pane. */
  activeId: string | null;
  onSelect: (id: string | null) => void;
  /** Questions typed on a bar, delivered once their chat's session is ready. */
  prompts: Record<string, string>;
  onAsk: (text: string) => void;
  onHome: () => void;
  asking: boolean;
}

/** Home's chat view: quick chats on the left, the selected conversation on the right. */
export function QuickChatView({ open, chats, setChats, activeId, onSelect, prompts, onAsk, onHome, asking }: Props) {
  // Chats stay mounted (and their Claude process alive) once opened, like project tabs.
  const [mounted, setMounted] = useState<string[]>([]);
  const [activity, setActivity] = useState<Record<string, TabActivity>>({});
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [converting, setConverting] = useState<QuickChat | null>(null);

  useEffect(() => {
    if (activeId && !mounted.includes(activeId)) setMounted((m) => [...m, activeId]);
  }, [activeId, mounted]);
  // Forget chats that were deleted or converted.
  useEffect(() => {
    setMounted((m) => m.filter((id) => chats.some((c) => c.id === id)));
  }, [chats]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("mousedown", close);
    window.addEventListener("resize", close);
    return () => { window.removeEventListener("mousedown", close); window.removeEventListener("resize", close); };
  }, [menu]);

  const patch = useCallback((id: string, p: Partial<TabMeta>) => {
    setChats((cs) => cs.map((c) => {
      if (c.id !== id) return c;
      const tab = { ...c.tab, ...p };
      api.quickSave(id, tab).catch(() => {});
      return { ...c, tab, lastUsed: Date.now() };
    }));
  }, [setChats]);

  const remove = async (c: QuickChat) => {
    if (!confirm(`¿Eliminar el chat "${c.tab.label}"? Se borran la conversación y los archivos que Claude haya creado en él.`)) return;
    await api.quickDelete(c.id).catch((e) => alert(String(e)));
    if (activeId === c.id) onSelect(null);
  };

  const active = chats.find((c) => c.id === activeId) ?? null;

  return (
    <div className={`qc ${open ? "on" : ""}`} aria-hidden={!open}>
      <aside className="qc-side">
        <button className="qc-home" onClick={onHome} title="Volver al inicio">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6" /></svg>
          Inicio
        </button>
        <button className={`qc-new ${activeId === null ? "sel" : ""}`} onClick={() => onSelect(null)}>
          <span>✦</span> Nuevo chat
        </button>
        <div className="qc-label">Chats rápidos</div>
        <div className="qc-list">
          {chats.map((c) => (
            <div
              key={c.id}
              className={`qc-item ${c.id === activeId ? "sel" : ""}`}
              onClick={() => onSelect(c.id)}
              onContextMenu={(e) => { e.preventDefault(); setMenu({ id: c.id, x: Math.min(e.clientX, window.innerWidth - 220), y: Math.min(e.clientY, window.innerHeight - 120) }); }}
              title={`${c.tab.label}\nClic derecho para más opciones`}
            >
              <span className={`pill-dot cw-dot ${activity[c.id] ?? "idle"}`} />
              {renaming === c.id ? (
                <input
                  className="qc-rename"
                  autoFocus
                  defaultValue={c.tab.label}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => { const v = e.target.value.trim(); if (v) patch(c.id, { label: v }); setRenaming(null); }}
                  onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape") setRenaming(null); }}
                />
              ) : (
                <span className="qc-name">{c.tab.label}</span>
              )}
              <span className="qc-time">{timeAgo(c.lastUsed)}</span>
            </div>
          ))}
          {!chats.length && <div className="qc-empty">Aún no hay chats.</div>}
        </div>
      </aside>

      <main className="qc-main">
        {active && (
          <header className="qc-head">
            <span className={`pill-dot cw-dot ${activity[active.id] ?? "idle"}`} />
            <span className="cw-title">{active.tab.label}</span>
            <span className="cw-proj">Chat rápido</span>
            <span className="spacer" />
            <button className="cw-btn" onClick={() => setConverting(active)} title="Mover este chat y sus archivos a un proyecto">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><path d="M12 11v6M9 14h6" /></svg>
              Convertir en proyecto
            </button>
          </header>
        )}
        <div className="qc-body">
          {mounted.map((id) => {
            const c = chats.find((x) => x.id === id);
            return c ? (
              <QuickChatPane
                key={id}
                chat={c}
                active={open && id === activeId}
                prompt={prompts[id]}
                onPatch={patch}
                onActivity={(a) => setActivity((m) => (m[id] === a ? m : { ...m, [id]: a }))}
              />
            ) : null;
          })}
          {activeId === null && (
            <div className="qc-draft">
              <h2>¿En qué te ayudo?</h2>
              <p>Una pregunta rápida, sin crear un proyecto. Si crece, conviértela en proyecto cuando quieras.</p>
              <HomeAsk onAsk={onAsk} autoFocus={open} busy={asking} />
            </div>
          )}
        </div>
      </main>

      {menu && (() => {
        const c = chats.find((x) => x.id === menu.id);
        if (!c) return null;
        return (
          <div className="ctx-menu" style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()}>
            <button onClick={() => { setMenu(null); setRenaming(c.id); }}>Renombrar</button>
            <button onClick={() => { setMenu(null); setConverting(c); }}>Convertir en proyecto…</button>
            <button className="danger" onClick={() => { setMenu(null); remove(c); }}>Eliminar</button>
          </div>
        );
      })()}
      {converting && <ConvertModal chat={converting} onClose={() => setConverting(null)} />}
    </div>
  );
}

function QuickChatPane({ chat, active, prompt, onPatch, onActivity }: {
  chat: QuickChat;
  active: boolean;
  prompt?: string;
  onPatch: (id: string, p: Partial<TabMeta>) => void;
  onActivity: (a: TabActivity) => void;
}) {
  const onMeta = useCallback((p: Partial<TabMeta>) => onPatch(chat.id, p), [onPatch, chat.id]);
  const onFirstMessage = useCallback((text: string) => {
    if (/^Nuevo chat/.test(chat.tab.label) && text) onPatch(chat.id, { label: chatTitle(text) });
  }, [onPatch, chat.id, chat.tab.label]);

  // No editor here: files Claude mentions open with the system's default app.
  const ws: WorkspaceApi = useMemo(() => ({
    root: chat.path,
    openFile: (p) => { openPath(p).catch(() => {}); },
    openDiff: (p) => { openPath(p).catch(() => {}); },
    git: null,
    refreshGit: () => {},
    fsVersion: 0,
    changedDirs: new Set<string>(),
    insertInChat: (text) => window.dispatchEvent(new CustomEvent("celeste-insert", { detail: { tabId: chat.tab.id, text } })),
    toast: (msg) => console.info(msg),
  }), [chat.path, chat.tab.id]);

  return (
    <WorkspaceCtx.Provider value={ws}>
      <ChatPanel
        tab={chat.tab}
        cwd={chat.path}
        cwdLabel="Chat rápido"
        active={active}
        onMeta={onMeta}
        onActivity={onActivity}
        onFirstMessage={onFirstMessage}
        initialPrompt={prompt}
      />
    </WorkspaceCtx.Provider>
  );
}

/** Moves the chat (conversation + files) into a new project folder and opens it. */
function ConvertModal({ chat, onClose }: { chat: QuickChat; onClose: () => void }) {
  const [name, setName] = useState(() => suggestProjectName(chat.tab.label));
  const [parent, setParent] = useDefaultParent();
  const [git, setGit] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const convert = async () => {
    setBusy(true);
    setErr("");
    try {
      const p: Project = await api.quickToProject(chat.id, parent, name.trim(), git);
      onClose();
      await api.openProjectWindow(p.id);
    } catch (e) {
      setErr(String(e));
      setBusy(false);
    }
  };

  return (
    <ModalShell title="Convertir en proyecto" onClose={onClose}>
      <p className="muted small">La conversación sigue como pestaña del proyecto y los archivos que Claude haya creado se mueven a la nueva carpeta.</p>
      <label className="field">
        <span>Nombre</span>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && name.trim() && parent && !busy && convert()} />
      </label>
      <label className="field">
        <span>Ubicación</span>
        <div className="row">
          <input value={parent} onChange={(e) => setParent(e.target.value)} />
          <button className="ghost" onClick={async () => { const f = await pickFolder(); if (f) setParent(f); }}>Elegir…</button>
        </div>
      </label>
      {name.trim() && <div className="muted small">Se creará: {parent.replace(/[\\/]$/, "")}\{name.trim()}</div>}
      <label className="check">
        <input type="checkbox" checked={git} onChange={(e) => setGit(e.target.checked)} /> Inicializar repositorio Git
      </label>
      {err && <div className="notice error">{err}</div>}
      <div className="modal-foot">
        <button className="ghost" onClick={onClose}>Cancelar</button>
        <button className="primary" disabled={!name.trim() || !parent || busy} onClick={convert}>{busy ? "Convirtiendo…" : "Convertir y abrir"}</button>
      </div>
    </ModalShell>
  );
}
