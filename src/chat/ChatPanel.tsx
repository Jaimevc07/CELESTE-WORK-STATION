import { effortName } from "../lib/models";
import { listNotes } from "../lib/notes";
import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { publishChatStats } from "../workspace/UsageFooter";
import { AsciiSphere } from "../ui/AsciiSphere";
import { listen } from "@tauri-apps/api/event";
import { api, uid, type TabMeta } from "../lib/api";
import { chatReducer, initialChat, PAUSED_TEXT, type Entry, type ModelInfo, type SlashCommand } from "../lib/chat";
import { Markdown } from "./Markdown";
import { ToolCard } from "./ToolCard";
import { PermissionCard, type PermissionDecision } from "./PermissionCard";
import { Composer, type Attachment } from "./Composer";
import { useWorkspace } from "../workspace/ctx";
import { baseName } from "../lib/api";
import { fileIcon } from "../workspace/icons";
import { publishMcp } from "../lib/mcp";
import { Lightbox } from "../ui/Lightbox";

export type TabActivity = "idle" | "busy" | "attention" | "error";

interface Props {
  tab: TabMeta;
  cwd: string;
  active: boolean;
  onMeta: (patch: Partial<TabMeta>) => void;
  onActivity: (a: TabActivity) => void;
  onFirstMessage: (text: string) => void;
  /** Sent once as the first message as soon as the session is ready (quick chats from home). */
  initialPrompt?: string;
  /** Label for the folder chip under the composer (defaults to the folder name). */
  cwdLabel?: string;
}

const FALLBACK_MODELS: ModelInfo[] = [
  { value: "default", displayName: "Predeterminado" },
  { value: "opus", displayName: "Opus" },
  { value: "sonnet", displayName: "Sonnet" },
  { value: "haiku", displayName: "Haiku" },
];

const THINKING_WORDS = ["Pensando", "Analizando", "Trabajando", "Razonando", "Explorando", "Tejiendo ideas", "Cocinando"];

export function ChatPanel({ tab, cwd, active, onMeta, onActivity, onFirstMessage, initialPrompt, cwdLabel }: Props) {
  const [state, dispatch] = useReducer(chatReducer, initialChat);
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  const [models, setModels] = useState<ModelInfo[]>(FALLBACK_MODELS);
  const startedRef = useRef(false);
  const [focusKey, setFocusKey] = useState(0);
  const pending = useRef(new Map<string, (r: any) => void>());
  const sessionRef = useRef<string | null>(tab.sessionId ?? null);
  const pastRef = useRef<string[]>(tab.pastSessions ?? []);
  const [preview, setPreview] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const chatEl = useRef<HTMLDivElement>(null);
  const bottomEl = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const sentAny = useRef(false);
  const filesCache = useRef<Promise<string[]> | null>(null);
  const ws = useWorkspace();
  const [inject, setInject] = useState<{ text: string; file?: string; nonce: number } | null>(null);

  // Feed the window footer with this chat's numbers.
  useEffect(() => {
    publishChatStats({ tabId: tab.id, model: tab.model, effort: tab.effort, contextTokens: state.lastResult?.contextTokens, cost: state.sessionCost });
  }, [tab.id, tab.model, tab.effort, state.lastResult?.contextTokens, state.sessionCost, active]);

  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d?.tabId === tab.id) setInject({ text: d.text ?? "", file: d.file, nonce: Date.now() });
    };
    window.addEventListener("celeste-insert", h);
    return () => window.removeEventListener("celeste-insert", h);
  }, [tab.id]);

  const send = useCallback((msg: unknown) => api.claudeSend(tab.id, msg).catch((e) => dispatch({ type: "notice", text: String(e), tone: "error" })), [tab.id]);

  const request = useCallback(
    (request: Record<string, unknown>) =>
      new Promise<any>((resolve) => {
        const id = uid();
        pending.current.set(id, resolve);
        send({ type: "control_request", request_id: id, request });
        setTimeout(() => {
          if (pending.current.delete(id)) resolve(null);
        }, 60_000);
      }),
    [send],
  );

  // Event subscription for this tab.
  useEffect(() => {
    const un1 = listen<{ tabId: string; data: any }>("claude-event", ({ payload }) => {
      if (payload.tabId !== tab.id) return;
      const d = payload.data;
      if (d.type === "control_response") {
        const id = d.response?.request_id;
        const cb = id && pending.current.get(id);
        if (cb) {
          pending.current.delete(id);
          cb(d.response);
        }
        return;
      }
      if (d.type === "control_request" && d.request?.subtype !== "can_use_tool") {
        send({ type: "control_response", response: { subtype: "error", request_id: d.request_id, error: "No soportado por Celeste" } });
        return;
      }
      if (d.type === "system" && d.subtype === "init" && Array.isArray(d.mcp_servers)) publishMcp(cwd, d.mcp_servers);
      if (d.type === "system" && d.subtype === "init" && d.session_id && d.session_id !== sessionRef.current) {
        sessionRef.current = d.session_id;
        onMeta({ sessionId: d.session_id });
      }
      dispatch({ type: "event", data: d });
    });
    const un2 = listen<{ tabId: string; code: number | null; stderr: string }>("claude-exit", ({ payload }) => {
      if (payload.tabId !== tab.id) return;
      pending.current.forEach((cb) => cb(null));
      pending.current.clear();
      dispatch({ type: "status", status: "exited" });
      if (payload.code !== 0)
        dispatch({
          type: "notice",
          tone: "error",
          text: `Claude terminó inesperadamente (código ${payload.code ?? "?"}).${payload.stderr ? "\n" + payload.stderr.slice(-1500) : ""}`,
        });
    });
    return () => {
      un1.then((f) => f());
      un2.then((f) => f());
    };
  }, [tab.id, send, onMeta]);

  /** Start (or restart) the Claude process. `effort` overrides the tab's; `keepTranscript` skips reloading history. */
  const start = useCallback(async (opts?: { effort?: string; keepTranscript?: boolean; fork?: { from: string; at: string } }) => {
    dispatch({ type: "status", status: "starting" });
    let sid = sessionRef.current;
    let resume = false;
    // Sessions before a /clear come first, each followed by a divider.
    const past: any[] = [];
    if (!opts?.keepTranscript)
      for (const p of pastRef.current) {
        const ls = await api.claudeHistory(p);
        if (ls.length) past.push(...ls, { type: "celeste_divider" });
      }
    const lines = sid ? await api.claudeHistory(sid) : [];
    if (lines.length) {
      resume = true;
      sentAny.current = true;
    }
    if (!opts?.keepTranscript && (past.length || lines.length)) dispatch({ type: "history", lines: [...past, ...lines] });
    if (!sid) {
      sid = uid();
      sessionRef.current = sid;
      onMeta({ sessionId: sid });
    }
    try {
      await api.claudeStart({
        tabId: tab.id,
        cwd,
        sessionId: sid,
        resume,
        model: tab.model,
        permissionMode: tab.permissionMode ?? "acceptEdits",
        effort: opts?.effort ?? tab.effort,
        forkFrom: opts?.fork?.from,
        resumeAt: opts?.fork?.at,
      });
    } catch (e) {
      dispatch({ type: "status", status: "error", error: String(e) });
      dispatch({ type: "notice", tone: "error", text: String(e) });
      return;
    }
    const init = await request({ subtype: "initialize", hooks: null });
    const r = init?.response;
    if (r?.commands) setCommands(r.commands);
    if (r?.models?.length) setModels([{ value: "default", displayName: "Predeterminado" }, ...r.models.filter((m: ModelInfo) => m.value !== "default")]);
    dispatch({ type: "status", status: "ready" });
  }, [tab.id, tab.model, tab.permissionMode, tab.effort, cwd, request, onMeta]);

  // Start lazily the first time the tab becomes visible.
  useEffect(() => {
    if (active && !startedRef.current) {
      startedRef.current = true;
      api.claudeIsRunning(tab.id).then((running) => (running ? api.claudeStop(tab.id) : null)).then(() => start());
    }
    if (active) setFocusKey((k) => k + 1);
  }, [active, start, tab.id]);

  // Stop the process when the tab is closed.
  useEffect(() => () => void api.claudeStop(tab.id), [tab.id]);

  // Report activity to the tab bar.
  useEffect(() => {
    onActivity(state.permissions.length ? "attention" : state.busy ? "busy" : state.status === "error" ? "error" : "idle");
  }, [state.permissions.length, state.busy, state.status, onActivity]);

  // The composer floats (translucent) over the transcript: reserve its height at the end of the scroll area.
  useEffect(() => {
    const b = bottomEl.current, c = chatEl.current;
    if (!b || !c) return;
    const ro = new ResizeObserver(() => {
      c.style.setProperty("--bottom-h", `${b.offsetHeight}px`);
      const el = scroller.current;
      if (el && stick.current) el.scrollTop = el.scrollHeight;
    });
    ro.observe(b);
    return () => ro.disconnect();
  }, []);

  // Auto-scroll while the user is at the bottom.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [state.entries, state.permissions, state.thinking]);

  const onSend = (text: string, attachments: Attachment[]) => {
    const images = attachments.map((a) => a.src);
    if (state.status === "exited" || state.status === "error") {
      dispatch({ type: "notice", tone: "info", text: "La sesión estaba detenida. Reiniciando…" });
      start().then(() => onSend(text, attachments));
      return;
    }
    if (text === "/clear" && !images.length) {
      dispatch({ type: "clear" });
      if (sessionRef.current && sentAny.current) pastRef.current = [...pastRef.current.filter((x) => x !== sessionRef.current), sessionRef.current];
      sessionRef.current = null;
      sentAny.current = false;
      onMeta({ sessionId: null, pastSessions: pastRef.current });
      start();
      return;
    }
    deliver(text, attachments);
  };

  /** Sends a user message to the running process. */
  const deliver = (text: string, attachments: Attachment[]) => {
    const images = attachments.map((a) => a.src);
    // Each image goes right after a label with its name, so "imagen1.png" in the text maps to it.
    const content = attachments.length
      ? [
          ...attachments.flatMap((a) => {
            const [, mt, data] = /^data:([^;]+);base64,(.*)$/.exec(a.src) ?? [];
            return [
              { type: "text", text: `[Imagen adjunta: ${a.name}]` },
              { type: "image", source: { type: "base64", media_type: mt, data } },
            ];
          }),
          ...(text ? [{ type: "text", text }] : []),
        ]
      : text;
    dispatch({ type: "userSend", text, images });
    stick.current = true;
    send({ type: "user", message: { role: "user", content }, parent_tool_use_id: null, session_id: sessionRef.current ?? "" });
    if (!sentAny.current) {
      sentAny.current = true;
      onFirstMessage(text);
    }
  };

  // Quick chats from home: deliver the question typed on the home bar once the session is up.
  const initialSent = useRef(false);
  useEffect(() => {
    if (!initialPrompt || initialSent.current || state.status !== "ready") return;
    initialSent.current = true;
    deliver(initialPrompt, []);
  }, [initialPrompt, state.status]);

  // Effort is a launch flag (--effort): changing it restarts the process on the same session.
  const pendingEffort = useRef<string | null>(null);
  const applyEffort = useCallback(
    (effort: string) => {
      pendingEffort.current = null;
      api.claudeStop(tab.id).then(() => start({ effort, keepTranscript: true }));
      dispatch({ type: "notice", tone: "info", text: `Nivel de razonamiento: ${effortName(effort) ?? effort}` });
    },
    [tab.id, start],
  );
  const onEffortChange = (effort: string) => {
    if (effort === tab.effort) return;
    onMeta({ effort });
    if (state.busy) {
      pendingEffort.current = effort;
      dispatch({ type: "notice", tone: "info", text: `Se aplicará el nivel ${effortName(effort) ?? effort} cuando Claude termine esta respuesta.` });
    } else applyEffort(effort);
  };
  useEffect(() => {
    if (!state.busy && pendingEffort.current) applyEffort(pendingEffort.current);
  }, [state.busy, applyEffort]);

  const onInterrupt = () => {
    dispatch({ type: "interrupt" });
    request({ subtype: "interrupt" });
  };

  // ── Edit a sent message and continue the conversation from there ──
  const [editing, setEditing] = useState<string | null>(null);
  const rewinding = useRef(false);

  /** Messages that can be edited: those of the current session (after the last /clear). */
  const editable = useMemo(() => {
    const ids = new Set<string>();
    for (let i = state.entries.length - 1; i >= 0; i--) {
      const e = state.entries[i];
      if (e.kind === "divider") break;
      if (e.kind === "user" && !e.parent) ids.add(e.id);
    }
    return ids;
  }, [state.entries]);

  const resendEdited = async (entry: Extract<Entry, { kind: "user" }>, text: string, attachments: Attachment[]) => {
    if (rewinding.current) return;
    const sid = sessionRef.current;
    if (!sid) return;
    rewinding.current = true;
    try {
      // Locate the message in the saved transcript: the entry right before it is where the new branch starts.
      const mine = state.entries.filter((e) => e.kind === "user" && !e.parent && editable.has(e.id));
      const k = mine.findIndex((e) => e.id === entry.id);
      const lines = await api.claudeHistory(sid);
      const saved = chatReducer(initialChat, { type: "history", lines }).entries.filter(
        (e): e is Extract<Entry, { kind: "user" }> => e.kind === "user" && !e.parent,
      );
      const same = (a: string, b: string) => a === b || a.endsWith(b) || b.endsWith(a);
      let target: Entry | undefined = lines.some((l) => l.uuid === entry.id) ? entry : saved[k];
      if (!target || (target !== entry && !same((target as any).text, entry.text)))
        target = [...saved].reverse().find((e) => same(e.text, entry.text));
      const line = target && lines.find((l) => l.uuid === target!.id);
      if (lines.length && !line) {
        dispatch({ type: "notice", tone: "error", text: "No se encontró ese mensaje en el historial guardado; no se puede retomar desde ahí." });
        return;
      }
      const at: string | null = line?.parentUuid ?? null;
      setEditing(null);
      await api.claudeStop(tab.id);
      dispatch({ type: "truncate", id: entry.id });
      const next = uid();
      sessionRef.current = next;
      onMeta({ sessionId: next });
      stick.current = true;
      await start({ keepTranscript: true, fork: at ? { from: sid, at } : undefined });
      sentAny.current = true;
      deliver(text, attachments);
    } finally {
      rewinding.current = false;
    }
  };

  const decide = (requestId: string, d: PermissionDecision, newMode?: string) => {
    send({ type: "control_response", response: { subtype: "success", request_id: requestId, response: d } });
    dispatch({ type: "resolvePermission", requestId });
    if (newMode) {
      dispatch({ type: "setMode", mode: newMode });
      onMeta({ permissionMode: newMode });
    }
  };

  const onModeChange = (mode: string) => {
    dispatch({ type: "setMode", mode });
    onMeta({ permissionMode: mode });
    request({ subtype: "set_permission_mode", mode });
  };

  const onModelChange = (model: string) => {
    dispatch({ type: "setModel", model });
    onMeta({ model });
    request({ subtype: "set_model", model: model === "default" ? undefined : model });
  };

  const loadFiles = () => (filesCache.current ??= api.listFiles(cwd));

  // Group subagent entries under their Task/Agent card.
  const { top, children } = useMemo(() => {
    const children = new Map<string, Entry[]>();
    const top: Entry[] = [];
    for (const e of state.entries) {
      if (e.parent) {
        const arr = children.get(e.parent) ?? [];
        arr.push(e);
        children.set(e.parent, arr);
      } else top.push(e);
    }
    return { top, children };
  }, [state.entries]);

  const renderEntry = (e: Entry): React.ReactNode => {
    switch (e.kind) {
      case "user": {
        if (editing === e.id)
          return (
            <UserEdit
              key={e.id}
              entry={e}
              onCancel={() => setEditing(null)}
              onSubmit={(text, atts) => resendEdited(e, text, atts)}
            />
          );
        const canEdit = !e.parent && editable.has(e.id) && !state.busy && state.status === "ready";
        return (
          <div key={e.id} className="msg-user-wrap">
            <div className="msg user">
              {e.images?.map((src, i) => <img key={i} src={src} className="msg-img" onClick={() => setPreview(src)} title="Ver imagen" />)}
              {e.text && <UserText text={e.text} />}
            </div>
            {canEdit && (
              <button className="msg-edit" title="Editar y retomar desde aquí" onClick={() => setEditing(e.id)}>
                ✎ Editar
              </button>
            )}
          </div>
        );
      }
      case "text":
        return (
          <div key={e.id} className={`msg assistant ${e.streaming ? "streaming" : ""}`}>
            <Markdown text={e.text} />
          </div>
        );
      case "thinking":
        if (!e.text.trim()) return null;
        return (
          <details key={e.id} className="thinking">
            <summary>Pensamiento</summary>
            <div className="thinking-body">{e.text}</div>
          </details>
        );
      case "tool": {
        const kids = children.get(e.id);
        return (
          <ToolCard key={e.id} entry={e} cwd={cwd} running={state.busy} childCount={kids?.length}>
            {kids?.map(renderEntry)}
          </ToolCard>
        );
      }
      case "notice":
        if (e.tone === "paused")
          return (
            <div key={e.id} className="notice paused">
              <span className="paused-icon">❚❚</span>
              <span>
                <b>{PAUSED_TEXT}</b>
                <span className="muted"> · escribe para continuar o edita tu pregunta</span>
              </span>
            </div>
          );
        return <div key={e.id} className={`notice ${e.tone}`}>{e.text}</div>;
      case "divider":
        return <div key={e.id} className="clear-divider"><span>{e.text}</span></div>;
    }
  };

  const latestTodos = useMemo(() => {
    for (let i = state.entries.length - 1; i >= 0; i--) {
      const e = state.entries[i];
      if (e.kind === "tool" && e.name === "TodoWrite" && !e.parent) return e.input?.todos as any[];
    }
    return null;
  }, [state.entries]);
  const todoProgress = latestTodos?.length
    ? `${latestTodos.filter((t) => t.status === "completed").length}/${latestTodos.length}`
    : null;

  const word = useMemo(() => THINKING_WORDS[Math.floor(Math.random() * THINKING_WORDS.length)], [state.busy]);

  return (
    <div className="chat" ref={chatEl} style={{ display: active ? "flex" : "none" }}>
      {preview && <Lightbox src={preview} onClose={() => setPreview(null)} />}
      <div
        className="transcript"
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
        }}
      >
        <div className="transcript-inner">
          {top.length === 0 && state.status !== "starting" && (
            <div className="empty-chat">
              <div className="sphere-wrap"><AsciiSphere /></div>
              <h2>¿En qué trabajamos hoy?</h2>
              <p className="ec-sub">Pídele a Claude que lea, edite o explique el código de este proyecto.</p>
            </div>
          )}
          {top.map(renderEntry)}
          {state.status === "starting" && <div className="notice info">Iniciando Claude…</div>}
          {state.busy && state.permissions.length === 0 && (
            <div className="working">
              <span className="spark">✳</span> {word}…{" "}
              <span className="muted small">Esc para interrumpir{todoProgress ? ` · tareas ${todoProgress}` : ""}</span>
            </div>
          )}
          {(state.status === "exited" || state.status === "error") && (
            <div className="notice info row">
              Sesión detenida.
              <button className="ghost tiny" onClick={() => start()}>Reanudar sesión</button>
            </div>
          )}
        </div>
      </div>
      <div className="bottom" ref={bottomEl}>
        {state.permissions.map((p) => (
          <PermissionCard key={p.requestId} req={p} cwd={cwd} onDecide={(d, m) => decide(p.requestId, d, m)} />
        ))}
        <Composer
          busy={state.busy}
          disabled={state.status === "starting" || state.status === "idle"}
          commands={commands}
          models={models}
          model={tab.model ?? "default"}
          effort={tab.effort}
          mode={state.permissionMode ?? tab.permissionMode ?? "acceptEdits"}
          contextTokens={state.lastResult?.contextTokens}
          loadFiles={loadFiles}
          loadNotes={() => listNotes(cwd)}
          onSend={onSend}
          onInterrupt={onInterrupt}
          onModeChange={onModeChange}
          onModelChange={onModelChange}
          onEffortChange={onEffortChange}
          focusKey={focusKey}
          inject={inject}
          chips={[{ icon: "▣", label: cwdLabel ?? baseName(cwd), title: cwd }, ...(ws?.git?.isRepo && ws.git.branch ? [{ icon: "⑂", label: ws.git.branch, title: "Rama actual" }] : [])]}
        />
      </div>
    </div>
  );
}

/** Inline editor for a sent message: keeps its images and file references. */
function UserEdit({
  entry,
  onCancel,
  onSubmit,
}: {
  entry: Extract<Entry, { kind: "user" }>;
  onCancel: () => void;
  onSubmit: (text: string, attachments: Attachment[]) => void;
}) {
  const { body } = splitFileContext(entry.text);
  const prefix = entry.text.slice(0, entry.text.length - body.length);
  const [value, setValue] = useState(body);
  const ta = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 320)}px`;
  }, [value]);
  useEffect(() => {
    const el = ta.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);
  const images = entry.images ?? [];
  const submit = () => {
    if (!value.trim() && !images.length) return;
    onSubmit(prefix + value.trim(), images.map((src, i) => ({ src, name: `imagen${i + 1}.png` })));
  };
  return (
    <div className="msg user editing">
      {images.map((src, i) => <img key={i} src={src} className="msg-img" />)}
      <textarea
        ref={ta}
        value={value}
        onChange={(ev) => setValue(ev.target.value)}
        onKeyDown={(ev) => {
          if (ev.key === "Escape") onCancel();
          else if (ev.key === "Enter" && !ev.shiftKey) {
            ev.preventDefault();
            submit();
          }
        }}
      />
      <div className="msg-edit-bar">
        <span className="muted small">La conversación se retoma desde aquí; las respuestas posteriores se descartan (los cambios en archivos no se revierten).</span>
        <button className="ghost tiny" onClick={onCancel}>Cancelar</button>
        <button className="primary tiny" onClick={submit} disabled={!value.trim() && !images.length}>Enviar</button>
      </div>
    </div>
  );
}

/** Splits the "[Archivo en el que estoy trabajando: …]" prefix off a user message. */
function splitFileContext(text: string): { files: string[]; body: string } {
  const m = /^\[Archivos? en (?:el|los) que estoy trabajando: (.*?)\]\n\n?/.exec(text);
  if (!m) return { files: [], body: text };
  const files = m[1].match(/"[^"]+"|@\S+/g)?.map((f) => f.replace(/^"|"$/g, "").replace(/^@/, "").replace(/,$/, "")) ?? [];
  return { files, body: text.slice(m[0].length) };
}

function UserText({ text }: { text: string }) {
  const { files, body } = splitFileContext(text);
  return (
    <>
      {files.length > 0 && (
        <div className="cx-files in-msg">
          {files.map((f) => (
            <span key={f} className="cx-file" title={f}>
              {fileIcon(f.split("/").pop() ?? f)}
              <span className="cx-file-name">{f.split("/").pop()}</span>
            </span>
          ))}
        </div>
      )}
      {body && <div className="user-text">{highlightImages(body)}</div>}
    </>
  );
}

/** Color image file names (e.g. "imagen1.png") inside a sent message. */
function highlightImages(text: string): React.ReactNode {
  const parts = text.split(/(\S+\.(?:png|jpe?g|gif|webp|bmp))(?=$|[\s.,;:!?)])/gi);
  return parts.map((p, i) => (i % 2 ? <span key={i} className="hl-image">{p}</span> : p));
}
