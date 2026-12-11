import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, baseName, joinPath, sep, uid } from "../lib/api";
import { chatReducer, initialChat, type Entry } from "../lib/chat";
import { listNotes } from "../lib/notes";
import { NOTES_AI_MODELS, NOTES_SYSTEM_PROMPT, buildPrompt, decideTool, stripContext } from "../lib/notesAssistant";
import { Markdown } from "../chat/Markdown";
import { useWorkspace } from "./ctx";
import { IconSend } from "../ui/icons";
import { AgentOrb, type OrbMood } from "../ui/AgentOrb";

const WRITE_TOOLS = new Set(["Edit", "Write", "MultiEdit"]);

/** Floating "ask Claude about my notes" button + mini chat, bottom-right of the notes panel. */
const SUGGESTIONS = [
  "Resume esta nota en 5 puntos",
  "Ordena el listado por prioridad",
  "Crea una nota con las tareas pendientes de todas mis notas",
];

export function NotesAssistant({ currentPath, onOpenNote }: { currentPath: string | null; onOpenNote: (path: string) => void }) {
  const ws = useWorkspace()!;
  const root = ws.root;
  const tabId = `notes-${root}`;
  const sessKey = `celeste.notesAi.session.${root}`;
  const modelKey = `celeste.notesAi.model.${root}`;

  const [open, setOpen] = useState(false);
  const [state, dispatch] = useReducer(chatReducer, initialChat);
  const [text, setText] = useState("");
  const [model, setModel] = useState(() => localStorage.getItem(modelKey) || "sonnet");
  const [dismissed, setDismissed] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const sessionRef = useRef<string>(localStorage.getItem(sessKey) || "");
  const running = useRef(false);
  const loaded = useRef(false);
  /** Set when the panel unmounts, so a start still in flight does not leave a process behind. */
  const disposed = useRef(false);
  const pending = useRef(new Map<string, (r: any) => void>());
  const msgs = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const [happy, setHappy] = useState(false);
  const wasBusy = useRef(false);

  const send = useCallback((msg: unknown) => api.claudeSend(tabId, msg), [tabId]);
  const request = useCallback(
    (req: Record<string, unknown>) =>
      new Promise<any>((resolve) => {
        const id = uid();
        pending.current.set(id, resolve);
        send({ type: "control_request", request_id: id, request: req }).catch(() => resolve(null));
        setTimeout(() => { if (pending.current.delete(id)) resolve(null); }, 60_000);
      }),
    [send],
  );

  // Events from this assistant's own Claude process.
  useEffect(() => {
    const un1 = listen<{ tabId: string; data: any }>("claude-event", ({ payload }) => {
      if (payload.tabId !== tabId) return;
      const d = payload.data;
      if (d.type === "control_response") {
        const id = d.response?.request_id;
        const cb = id && pending.current.get(id);
        if (cb) { pending.current.delete(id); cb(d.response); }
        return;
      }
      if (d.type === "control_request") {
        const r = d.request;
        const response = r?.subtype === "can_use_tool"
          ? { subtype: "success", request_id: d.request_id, response: decideTool(root, r.tool_name, r.input ?? {}) }
          : { subtype: "error", request_id: d.request_id, error: "No soportado por Celeste" };
        send({ type: "control_response", response }).catch(() => {});
        return;
      }
      dispatch({ type: "event", data: d });
    });
    const un2 = listen<{ tabId: string; code: number | null; stderr: string }>("claude-exit", ({ payload }) => {
      if (payload.tabId !== tabId) return;
      running.current = false;
      pending.current.forEach((cb) => cb(null));
      pending.current.clear();
      dispatch({ type: "status", status: "exited" });
      if (payload.code !== 0 && payload.code !== null)
        dispatch({ type: "notice", tone: "error", text: `El asistente se detuvo (código ${payload.code}).${payload.stderr ? "\n" + payload.stderr.slice(-600) : ""}` });
    });
    return () => { un1.then((f) => f()); un2.then((f) => f()); };
  }, [tabId, root, send]);

  // Stop the process when the notes panel (or the project) goes away.
  useEffect(() => {
    disposed.current = false;
    return () => { disposed.current = true; running.current = false; void api.claudeStop(tabId); };
  }, [tabId]);

  // First time the window opens: show the saved conversation (without starting Claude).
  useEffect(() => {
    if (!open || loaded.current) return;
    loaded.current = true;
    const sid = sessionRef.current;
    if (sid) api.claudeHistory(sid).then((lines) => lines.length && dispatch({ type: "history", lines })).catch(() => {});
  }, [open]);

  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 30);
  }, [open]);
  useEffect(() => {
    const el = msgs.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [state.entries, state.busy, open]);

  useEffect(() => {
    if (wasBusy.current && !state.busy) {
      const last = state.entries[state.entries.length - 1];
      if (!(last?.kind === "notice" && last.tone === "error")) {
        setHappy(true);
        const t = setTimeout(() => setHappy(false), 1400);
        wasBusy.current = state.busy;
        return () => clearTimeout(t);
      }
    }
    wasBusy.current = state.busy;
  }, [state.busy, state.entries]);

  const ensureStarted = async () => {
    if (running.current) return true;
    setStarting(true);
    try {
      let sid = sessionRef.current;
      let resume = false;
      if (sid) resume = (await api.claudeHistory(sid).catch(() => [])).length > 0;
      else {
        sid = uid();
        sessionRef.current = sid;
        localStorage.setItem(sessKey, sid);
      }
      if (disposed.current) return false;
      await api.claudeStart({ tabId, cwd: root, sessionId: sid, resume, model, permissionMode: "default", appendSystemPrompt: NOTES_SYSTEM_PROMPT, restricted: true });
      if (disposed.current) { void api.claudeStop(tabId); return false; }
      running.current = true;
      await request({ subtype: "initialize", hooks: null });
      return true;
    } catch (e) {
      dispatch({ type: "notice", tone: "error", text: String(e) });
      return false;
    } finally {
      setStarting(false);
    }
  };

  const chipRel = currentPath && dismissed !== currentPath ? currentPath.slice(root.length + 1).replace(/\\/g, "/") : null;

  const submit = async () => {
    const t = text.trim();
    if (!t || state.busy || starting) return;
    setText("");
    dispatch({ type: "userSend", text: t });
    if (!(await ensureStarted())) {
      if (disposed.current) return;
      dispatch({ type: "status", status: "error" });
      return;
    }
    const notes = await listNotes(root).catch(() => []);
    if (disposed.current) return;
    send({
      type: "user",
      message: { role: "user", content: buildPrompt(t, chipRel, notes) },
      parent_tool_use_id: null,
      session_id: sessionRef.current,
    }).catch((e) => {
      dispatch({ type: "notice", tone: "error", text: String(e) });
      dispatch({ type: "status", status: "error" });
    });
  };

  const stop = () => {
    dispatch({ type: "interrupt" });
    request({ subtype: "interrupt" });
  };

  const restart = async () => {
    running.current = false;
    await api.claudeStop(tabId).catch(() => {});
    dispatch({ type: "status", status: "exited" });
  };

  const changeModel = async (m: string) => {
    setModel(m);
    localStorage.setItem(modelKey, m);
    if (running.current) await restart(); // next message starts with the new model, same conversation
  };

  const newConversation = async () => {
    await restart();
    const sid = uid();
    sessionRef.current = sid;
    localStorage.setItem(sessKey, sid);
    dispatch({ type: "history", lines: [] });
    setText("");
    input.current?.focus();
  };

  const visible = state.entries.filter((e) => e.kind === "user" || e.kind === "text" || e.kind === "notice" || (e.kind === "tool" && WRITE_TOOLS.has(e.name)));
  const mood: OrbMood = state.busy || starting ? "busy" : happy ? "happy" : "idle";
  const noteName = (p: unknown) => baseName(String(p ?? "")).replace(/\.md$/i, "");
  const status = (() => {
    if (starting) return "Despertando…";
    if (!state.busy) return null;
    const last = state.entries[state.entries.length - 1];
    if (last?.kind === "tool" && !last.result) {
      if (WRITE_TOOLS.has(last.name)) return `Editando ${noteName(last.input?.file_path)}…`;
      return "Leyendo tus notas…";
    }
    if (last?.kind === "text") return "Escribiendo…";
    return "Pensando…";
  })();
  const openTool = (p: string) => {
    const abs = /^([a-zA-Z]:[\\/]|\/)/.test(p) ? p.replace(/[\\/]/g, sep(root)) : joinPath(root, p);
    onOpenNote(abs);
  };
  const pick = (t: string) => { setText(t); input.current?.focus(); };

  return (
    <>
      {open && (
        <div className="na-pop" role="dialog" aria-label="Asistente de notas" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } }}>
          <div className="na-head">
            <AgentOrb size={26} mood={mood} />
            <div className="na-id">
              <span className="na-title">Asistente</span>
              <span className={`na-status ${status ? "on" : ""}`}>{status ?? "Trabaja sobre tus notas"}</span>
            </div>
            <span className="spacer" />
            <div className="na-seg" role="radiogroup" aria-label="Modelo">
              {NOTES_AI_MODELS.map((m) => (
                <button key={m.value} role="radio" aria-checked={model === m.value} className={model === m.value ? "on" : ""} disabled={state.busy} onClick={() => model !== m.value && changeModel(m.value)}>{m.label}</button>
              ))}
            </div>
            <button className="na-icon" title="Nueva conversación" aria-label="Nueva conversación" onClick={newConversation} disabled={state.busy || !visible.length}>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 20h8M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
            </button>
            <button className="na-icon" title="Cerrar (Esc)" aria-label="Cerrar" onClick={() => setOpen(false)}>×</button>
          </div>
          <div className="na-msgs" ref={msgs}>
            {!visible.length && (
              <div className="na-empty">
                <AgentOrb size={92} mood={mood} />
                <p className="na-hello">¿Qué hago en tus notas?</p>
                <p className="na-sub">Agrego, ordeno y reescribo. Solo toco las notas, nunca el código.</p>
                <div className="na-sugs">
                  {SUGGESTIONS.map((t) => <button key={t} onClick={() => pick(t)}>{t}</button>)}
                </div>
              </div>
            )}
            {visible.map((e) => <Message key={e.id} e={e} onOpen={openTool} />)}
          </div>
          <div className="na-composer">
            {chipRel && (
              <span className="na-ctx" title={chipRel}>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 3.5H7.5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V8Z" /><path d="M14 3.5V8h4.5" /></svg>
                {noteName(chipRel)}
                <button title="Trabajar sobre todas las notas" aria-label="Quitar nota actual" onClick={() => setDismissed(currentPath)}>×</button>
              </span>
            )}
            <div className="na-row">
              <textarea
                ref={input}
                rows={Math.min(6, Math.max(1, text.split("\n").length))}
                value={text}
                placeholder={chipRel ? `Pide algo sobre ${noteName(chipRel)}…` : "Pide algo sobre tus notas…"}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); }
                }}
              />
              {state.busy ? (
                <button className="na-send stop" title="Detener" aria-label="Detener" onClick={stop}><span /></button>
              ) : (
                <button className="na-send" title="Enviar (Enter)" aria-label="Enviar" disabled={!text.trim() || starting} onClick={submit}><IconSend size={14} /></button>
              )}
            </div>
          </div>
        </div>
      )}
      <button className={`na-fab ${open ? "on" : ""}`} title="Asistente de notas" aria-label="Asistente de notas" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <AgentOrb size={50} mood={mood} />
      </button>
    </>
  );
}

function Message({ e, onOpen }: { e: Entry; onOpen: (path: string) => void }) {
  if (e.kind === "user") return <div className="na-msg user">{stripContext(e.text)}</div>;
  if (e.kind === "text") return <div className="na-msg bot"><Markdown text={e.text} /></div>;
  if (e.kind === "notice") return <div className={`na-note ${e.tone}`}>{e.text}</div>;
  if (e.kind === "tool") {
    const path = String(e.input?.file_path ?? "");
    const name = baseName(path).replace(/\.md$/i, "");
    if (e.result?.isError) return <div className="na-tool blocked">No pudo editar {name}</div>;
    return (
      <button className="na-tool" onClick={() => onOpen(path)} title="Abrir la nota">
        {e.name === "Write" ? "Escribió" : "Editó"} <b>{name}</b>
      </button>
    );
  }
  return null;
}
