import { useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react";
import { publishChatStats } from "../workspace/UsageFooter";
import { AsciiSphere } from "../ui/AsciiSphere";
import { listen } from "@tauri-apps/api/event";
import { api, uid, type TabMeta } from "../lib/api";
import { chatReducer, initialChat, type Entry, type ModelInfo, type SlashCommand } from "../lib/chat";
import { Markdown } from "./Markdown";
import { ToolCard } from "./ToolCard";
import { PermissionCard, type PermissionDecision } from "./PermissionCard";
import { Composer } from "./Composer";
import { useWorkspace } from "../workspace/ctx";
import { baseName } from "../lib/api";

export type TabActivity = "idle" | "busy" | "attention" | "error";

interface Props {
  tab: TabMeta;
  cwd: string;
  active: boolean;
  onMeta: (patch: Partial<TabMeta>) => void;
  onActivity: (a: TabActivity) => void;
  onFirstMessage: (text: string) => void;
}

const FALLBACK_MODELS: ModelInfo[] = [
  { value: "default", displayName: "Predeterminado" },
  { value: "opus", displayName: "Opus" },
  { value: "sonnet", displayName: "Sonnet" },
  { value: "haiku", displayName: "Haiku" },
];

const THINKING_WORDS = ["Pensando", "Analizando", "Trabajando", "Razonando", "Explorando", "Tejiendo ideas", "Cocinando"];

export function ChatPanel({ tab, cwd, active, onMeta, onActivity, onFirstMessage }: Props) {
  const [state, dispatch] = useReducer(chatReducer, initialChat);
  const [commands, setCommands] = useState<SlashCommand[]>([]);
  const [models, setModels] = useState<ModelInfo[]>(FALLBACK_MODELS);
  const startedRef = useRef(false);
  const [focusKey, setFocusKey] = useState(0);
  const pending = useRef(new Map<string, (r: any) => void>());
  const sessionRef = useRef<string | null>(tab.sessionId ?? null);
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const sentAny = useRef(false);
  const filesCache = useRef<Promise<string[]> | null>(null);
  const ws = useWorkspace();
  const [inject, setInject] = useState<{ text: string; nonce: number } | null>(null);

  // Feed the window footer with this chat's numbers.
  useEffect(() => {
    publishChatStats({ tabId: tab.id, model: tab.model, effort: tab.effort, contextTokens: state.lastResult?.contextTokens, cost: state.sessionCost });
  }, [tab.id, tab.model, tab.effort, state.lastResult?.contextTokens, state.sessionCost, active]);

  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent).detail;
      if (d?.tabId === tab.id) setInject({ text: d.text, nonce: Date.now() });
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

  const start = useCallback(async () => {
    dispatch({ type: "status", status: "starting" });
    let sid = sessionRef.current;
    let resume = false;
    if (sid) {
      const lines = await api.claudeHistory(sid);
      if (lines.length) {
        dispatch({ type: "history", lines });
        resume = true;
        sentAny.current = true;
      }
    }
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
        permissionMode: tab.permissionMode ?? "default",
        effort: tab.effort,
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
      api.claudeIsRunning(tab.id).then((running) => (running ? api.claudeStop(tab.id) : null)).then(start);
    }
    if (active) setFocusKey((k) => k + 1);
  }, [active, start, tab.id]);

  // Stop the process when the tab is closed.
  useEffect(() => () => void api.claudeStop(tab.id), [tab.id]);

  // Report activity to the tab bar.
  useEffect(() => {
    onActivity(state.permissions.length ? "attention" : state.busy ? "busy" : state.status === "error" ? "error" : "idle");
  }, [state.permissions.length, state.busy, state.status, onActivity]);

  // Auto-scroll while the user is at the bottom.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [state.entries, state.permissions, state.thinking]);

  const onSend = (text: string, images: string[]) => {
    if (state.status === "exited" || state.status === "error") {
      dispatch({ type: "notice", tone: "info", text: "La sesión estaba detenida. Reiniciando…" });
      start().then(() => onSend(text, images));
      return;
    }
    if (text === "/clear" && !images.length) {
      dispatch({ type: "clear" });
      sessionRef.current = null;
      onMeta({ sessionId: null });
      start();
      return;
    }
    const content = images.length
      ? [
          ...images.map((src) => {
            const [, mt, data] = /^data:([^;]+);base64,(.*)$/.exec(src) ?? [];
            return { type: "image", source: { type: "base64", media_type: mt, data } };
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

  const onInterrupt = () => {
    request({ subtype: "interrupt" });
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
      case "user":
        return (
          <div key={e.id} className="msg user">
            {e.images?.map((src, i) => <img key={i} src={src} className="msg-img" />)}
            {e.text && <div className="user-text">{e.text}</div>}
          </div>
        );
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
        return <div key={e.id} className={`notice ${e.tone}`}>{e.text}</div>;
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
    <div className="chat" style={{ display: active ? "flex" : "none" }}>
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
              <button className="ghost tiny" onClick={start}>Reanudar sesión</button>
            </div>
          )}
        </div>
      </div>
      <div className="bottom">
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
          mode={state.permissionMode ?? tab.permissionMode ?? "default"}
          contextTokens={state.lastResult?.contextTokens}
          loadFiles={loadFiles}
          onSend={onSend}
          onInterrupt={onInterrupt}
          onModeChange={onModeChange}
          onModelChange={onModelChange}
          focusKey={focusKey}
          inject={inject}
          chips={[{ icon: "▣", label: baseName(cwd), title: cwd }, ...(ws?.git?.isRepo && ws.git.branch ? [{ icon: "⑂", label: ws.git.branch, title: "Rama actual" }] : [])]}
        />
      </div>
    </div>
  );
}
