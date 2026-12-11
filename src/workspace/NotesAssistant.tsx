import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api, baseName, uid } from "../lib/api";
import { chatReducer, initialChat, type Entry } from "../lib/chat";
import { listNotes } from "../lib/notes";
import { NOTES_AI_MODELS, NOTES_SYSTEM_PROMPT, buildPrompt, decideTool, stripContext } from "../lib/notesAssistant";
import { Markdown } from "../chat/Markdown";
import { useWorkspace } from "./ctx";
import { IconSend, IconSmile } from "../ui/icons";

const WRITE_TOOLS = new Set(["Edit", "Write", "MultiEdit"]);

/** Floating "ask Claude about my notes" button + mini chat, bottom-right of the notes panel. */
export function NotesAssistant({ currentPath }: { currentPath: string | null }) {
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

  return (
    <>
      {open && (
        <div className="na-pop" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); } }}>
          <div className="na-head">
            <span className="na-face"><IconSmile size={15} /></span>
            <span className="na-title">Asistente</span>
            <span className="spacer" />
            <select value={model} onChange={(e) => changeModel(e.target.value)} title="Modelo del asistente" disabled={state.busy}>
              {NOTES_AI_MODELS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
            </select>
            <button title="Nueva conversación" onClick={newConversation} disabled={state.busy}>＋</button>
            <button title="Cerrar (Esc)" onClick={() => setOpen(false)}>×</button>
          </div>
          <div className="na-msgs" ref={msgs}>
            {!visible.length && (
              <div className="na-empty">
                <p>Pídeme cambios en tus notas.</p>
                <p className="muted small">«Del listado de la nota Plan agrega y organiza esto…» · «En Ventas, la sección 3 afecta a la 4: actualízala»</p>
              </div>
            )}
            {visible.map((e) => <Message key={e.id} e={e} />)}
            {(state.busy || starting) && (
              <div className="na-working"><span className="na-dots"><i /><i /><i /></span>{starting ? "Iniciando…" : "Trabajando…"}</div>
            )}
          </div>
          {chipRel && (
            <div className="na-chip" title={chipRel}>
              📄 {baseName(chipRel).replace(/\.md$/i, "")}
              <button title="No usar la nota actual" onClick={() => setDismissed(currentPath)}>×</button>
            </div>
          )}
          <div className="na-input">
            <textarea
              ref={input}
              rows={Math.min(5, Math.max(1, text.split("\n").length))}
              value={text}
              placeholder={chipRel ? "¿Qué hago con esta nota?" : "¿Qué hago en tus notas?"}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); }
              }}
            />
            {state.busy ? (
              <button className="na-send stop" title="Detener" onClick={stop}>■</button>
            ) : (
              <button className="na-send" title="Enviar (Enter)" disabled={!text.trim() || starting} onClick={submit}><IconSend size={14} /></button>
            )}
          </div>
        </div>
      )}
      <button className={`na-fab ${open ? "on" : ""} ${state.busy ? "busy" : ""}`} title="Asistente de notas" onClick={() => setOpen((o) => !o)}>
        <IconSmile size={22} />
      </button>
    </>
  );
}

function Message({ e }: { e: Entry }) {
  if (e.kind === "user") return <div className="na-msg user">{stripContext(e.text)}</div>;
  if (e.kind === "text") return <div className="na-msg bot"><Markdown text={e.text} /></div>;
  if (e.kind === "notice") return <div className={`na-note ${e.tone}`}>{e.text}</div>;
  if (e.kind === "tool") {
    const name = baseName(String(e.input?.file_path ?? "")).replace(/\.md$/i, "");
    const blocked = e.result?.isError;
    return <div className={`na-tool ${blocked ? "blocked" : ""}`}>{blocked ? "✕ No se pudo editar" : "✎ Editó"} {name}</div>;
  }
  return null;
}
