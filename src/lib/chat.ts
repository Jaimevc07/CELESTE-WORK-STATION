// Turns the Claude Code stream-json protocol (live events and saved transcripts)
// into a flat list of renderable entries.

export interface ToolResult {
  content: unknown;
  isError: boolean;
  meta?: any;
}

export type Entry =
  | { kind: "user"; id: string; text: string; images?: string[]; parent?: string | null }
  | { kind: "text"; id: string; text: string; streaming?: boolean; msgId?: string; parent?: string | null }
  | { kind: "thinking"; id: string; text: string; streaming?: boolean; msgId?: string; parent?: string | null }
  | { kind: "tool"; id: string; name: string; input: any; result?: ToolResult; parent?: string | null }
  | { kind: "notice"; id: string; text: string; tone: NoticeTone; parent?: string | null }
  | { kind: "divider"; id: string; text: string; parent?: string | null };

export type NoticeTone = "info" | "error" | "success" | "paused";

/** Shown when the user stops Claude mid-answer. */
export const PAUSED_TEXT = "Pregunta pausada";

export interface PermissionRequest {
  requestId: string;
  toolName: string;
  displayName?: string;
  input: any;
  toolUseId?: string;
  description?: string;
  title?: string;
  suggestions?: any[];
  blockedPath?: string;
  decisionReason?: string;
}

export interface SlashCommand {
  name: string;
  description: string;
  argumentHint?: string;
}

export interface ModelInfo {
  value: string;
  displayName: string;
  description?: string;
}

export interface ResultInfo {
  costUsd?: number;
  durationMs?: number;
  numTurns?: number;
  inputTokens?: number;
  outputTokens?: number;
  contextTokens?: number;
}

export interface ChatState {
  entries: Entry[];
  busy: boolean;
  status: "idle" | "starting" | "ready" | "exited" | "error";
  error?: string;
  permissions: PermissionRequest[];
  model?: string;
  permissionMode?: string;
  sessionCost: number;
  lastResult?: ResultInfo;
  thinking: boolean;
  /** The user asked to stop the current answer. */
  interrupting?: boolean;
  /** Current streaming message id per parent (null = main thread). */
  streamMsg: Record<string, string>;
}

export const initialChat: ChatState = {
  entries: [],
  busy: false,
  status: "idle",
  permissions: [],
  sessionCost: 0,
  thinking: false,
  streamMsg: {},
};

let seq = 0;
const nid = (p: string) => `${p}-${Date.now().toString(36)}-${(seq++).toString(36)}`;

export type ChatAction =
  | { type: "event"; data: any }
  | { type: "history"; lines: any[] }
  | { type: "userSend"; text: string; images?: string[] }
  | { type: "status"; status: ChatState["status"]; error?: string }
  | { type: "resolvePermission"; requestId: string }
  | { type: "notice"; text: string; tone: NoticeTone }
  | { type: "interrupt" }
  /** Drop the entry `id` and everything after it (rewind to edit a message). */
  | { type: "truncate"; id: string }
  | { type: "setMode"; mode: string }
  | { type: "setModel"; model: string }
  | { type: "clear" };

function finalizeStreaming(entries: Entry[]): Entry[] {
  if (!entries.some((e) => (e.kind === "text" || e.kind === "thinking") && e.streaming)) return entries;
  return entries.map((e) =>
    (e.kind === "text" || e.kind === "thinking") && e.streaming ? { ...e, streaming: false } : e,
  );
}

const INTERRUPT_RE = /^\[Request interrupted by user/;
const DIAG_RE = /^\[ede_diagnostic\]/;

const pausedNotice = (): Entry => ({ kind: "notice", id: nid("n"), text: PAUSED_TEXT, tone: "paused" });

/** Adds the "paused" notice unless the current turn already shows one. */
function addPaused(entries: Entry[]): Entry[] {
  for (let i = entries.length - 1; i >= 0; i--) {
    const e = entries[i];
    if (e.kind === "notice" && e.tone === "paused" && !e.parent) return entries;
    if (e.kind === "user" && !e.parent) break;
  }
  return [...entries, pausedNotice()];
}

/** Strips the XML-ish wrappers Claude Code stores around slash commands. */
function cleanUserText(text: string): { text: string; notice?: string } | null {
  const cmd = text.match(/<command-name>([\s\S]*?)<\/command-name>/);
  if (cmd) {
    const args = text.match(/<command-args>([\s\S]*?)<\/command-args>/)?.[1]?.trim();
    return { text: `${cmd[1].trim()}${args ? " " + args : ""}` };
  }
  const out = text.match(/<local-command-stdout>([\s\S]*?)<\/local-command-stdout>/);
  if (out) return out[1].trim() ? { text: "", notice: out[1].trim() } : null;
  if (/^<(local-command-caveat|system-reminder)>/.test(text.trim())) return null;
  return { text };
}

function applyAssistant(entries: Entry[], msg: any, parent: string | null): Entry[] {
  const m = msg.message;
  if (!m || !Array.isArray(m.content)) return entries;
  let out = entries;
  for (const block of m.content) {
    if (block.type === "text" || block.type === "thinking") {
      const kind = block.type as "text" | "thinking";
      const text: string = kind === "text" ? block.text ?? "" : block.thinking ?? "";
      const idx = out.findIndex(
        (e) => e.kind === kind && (e as any).streaming && (e as any).msgId === m.id,
      );
      if (idx >= 0) {
        out = out.slice();
        const prev = out[idx] as any;
        out[idx] = { ...prev, text: text || prev.text, streaming: false };
      } else if (text.trim()) {
        out = [...out, { kind, id: nid(kind), text, msgId: m.id, parent }];
      }
    } else if (block.type === "tool_use" || block.type === "server_tool_use") {
      const idx = out.findIndex((e) => e.kind === "tool" && e.id === block.id);
      const entry: Entry = { kind: "tool", id: block.id, name: block.name, input: block.input ?? {}, parent };
      if (idx >= 0) {
        out = out.slice();
        out[idx] = { ...(out[idx] as any), input: block.input ?? {} };
      } else out = [...out, entry];
    }
  }
  return out;
}

function applyUser(entries: Entry[], msg: any, fromHistory: boolean): Entry[] {
  const m = msg.message;
  if (!m) return entries;
  const parent = msg.parent_tool_use_id ?? null;
  let out = entries;
  const content = m.content;
  if (typeof content === "string") {
    if (!fromHistory || msg.isMeta) return out;
    if (INTERRUPT_RE.test(content)) return [...out, pausedNotice()];
    const c = cleanUserText(content);
    if (!c) return out;
    if (c.notice) out = [...out, { kind: "notice", id: nid("n"), text: c.notice, tone: "info" }];
    if (c.text) out = [...out, { kind: "user", id: msg.uuid ?? nid("u"), text: c.text, parent }];
    return out;
  }
  if (!Array.isArray(content)) return out;
  const texts: string[] = [];
  const images: string[] = [];
  for (const b of content) {
    if (b.type === "tool_result") {
      const idx = out.findIndex((e) => e.kind === "tool" && e.id === b.tool_use_id);
      if (idx >= 0) {
        out = out.slice();
        out[idx] = {
          ...(out[idx] as any),
          result: { content: b.content, isError: !!b.is_error, meta: msg.tool_use_result ?? msg.toolUseResult },
        };
      }
    } else if (b.type === "text" && !fromHistory && INTERRUPT_RE.test(b.text)) {
      out = [...out, pausedNotice()];
    } else if (b.type === "text" && fromHistory && !msg.isMeta) {
      if (INTERRUPT_RE.test(b.text)) {
        out = [...out, pausedNotice()];
      } else if (!/^\[Imagen adjunta: [^\]]*\]$/.test(b.text.trim())) {
        // (the per-image labels Celeste adds are skipped: the images themselves are shown)
        const c = cleanUserText(b.text);
        if (c?.text) texts.push(c.text);
      }
    } else if (b.type === "image" && fromHistory && b.source?.type === "base64") {
      images.push(`data:${b.source.media_type};base64,${b.source.data}`);
    }
  }
  if (texts.length || images.length)
    out = [...out, { kind: "user", id: msg.uuid ?? nid("u"), text: texts.join("\n"), images, parent }];
  return out;
}

function applyStream(state: ChatState, msg: any): ChatState {
  const ev = msg.event;
  const parent: string | null = msg.parent_tool_use_id ?? null;
  const key = parent ?? "_";
  if (!ev) return state;
  switch (ev.type) {
    case "message_start":
      return { ...state, streamMsg: { ...state.streamMsg, [key]: ev.message?.id }, thinking: true };
    case "content_block_start": {
      const t = ev.content_block?.type;
      if (t !== "text" && t !== "thinking") return state;
      const msgId = state.streamMsg[key];
      const id = `s-${msgId}-${ev.index}`;
      if (state.entries.some((e) => e.id === id)) return state;
      return {
        ...state,
        entries: [...state.entries, { kind: t, id, text: "", streaming: true, msgId, parent }],
      };
    }
    case "content_block_delta": {
      const d = ev.delta;
      const piece = d?.type === "text_delta" ? d.text : d?.type === "thinking_delta" ? d.thinking : null;
      if (!piece) return state;
      const id = `s-${state.streamMsg[key]}-${ev.index}`;
      const idx = state.entries.findIndex((e) => e.id === id);
      if (idx < 0) return state;
      const entries = state.entries.slice();
      const e = entries[idx] as any;
      entries[idx] = { ...e, text: e.text + piece };
      return { ...state, entries, thinking: false };
    }
    default:
      return state;
  }
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "clear":
      // Keep what was said; mark where Claude's context starts over.
      return {
        ...initialChat,
        status: state.status,
        model: state.model,
        permissionMode: state.permissionMode,
        entries: [...finalizeStreaming(state.entries), { kind: "divider", id: nid("d"), text: "Contexto reiniciado (/clear)" }],
      };
    case "status":
      return {
        ...state,
        status: action.status,
        error: action.error,
        busy: action.status === "exited" || action.status === "error" ? false : state.busy,
        permissions: action.status === "exited" || action.status === "error" ? [] : state.permissions,
        entries: action.status === "exited" ? finalizeStreaming(state.entries) : state.entries,
      };
    case "notice":
      return { ...state, entries: [...state.entries, { kind: "notice", id: nid("n"), text: action.text, tone: action.tone }] };
    case "interrupt":
      return state.busy ? { ...state, interrupting: true } : state;
    case "truncate": {
      const idx = state.entries.findIndex((e) => e.id === action.id);
      return idx < 0 ? state : { ...state, entries: state.entries.slice(0, idx), permissions: [], busy: false, thinking: false, interrupting: false };
    }
    case "userSend":
      return {
        ...state,
        interrupting: false,
        busy: true,
        thinking: true,
        entries: [...state.entries, { kind: "user", id: nid("u"), text: action.text, images: action.images }],
      };
    case "resolvePermission":
      return { ...state, permissions: state.permissions.filter((p) => p.requestId !== action.requestId) };
    case "setMode":
      return { ...state, permissionMode: action.mode };
    case "setModel":
      return { ...state, model: action.model };
    case "history": {
      let entries: Entry[] = [];
      for (const line of action.lines) {
        if (line.isSidechain) continue;
        if (line.type === "celeste_divider") entries = [...entries, { kind: "divider", id: nid("d"), text: "Contexto reiniciado (/clear)" }];
        else if (line.type === "assistant") entries = applyAssistant(entries, line, line.parent_tool_use_id ?? null);
        else if (line.type === "user") entries = applyUser(entries, line, true);
        else if (line.type === "system" && line.subtype === "compact_boundary")
          entries = [...entries, { kind: "notice", id: nid("n"), text: "Conversación compactada", tone: "info" }];
      }
      return { ...state, entries };
    }
    case "event":
      return applyEvent(state, action.data);
  }
}

function applyEvent(state: ChatState, msg: any): ChatState {
  switch (msg.type) {
    case "system":
      if (msg.subtype === "init")
        return { ...state, status: "ready", model: msg.model ?? state.model, permissionMode: msg.permissionMode ?? state.permissionMode };
      if (msg.subtype === "compact_boundary")
        return { ...state, entries: [...state.entries, { kind: "notice", id: nid("n"), text: "Conversación compactada", tone: "info" }] };
      if (msg.subtype === "api_retry")
        return {
          ...state,
          entries: [...state.entries, { kind: "notice", id: nid("n"), text: `Reintentando la API (intento ${msg.attempt ?? "?"})…`, tone: "info" }],
        };
      if (msg.subtype === "status" && msg.permissionMode) return { ...state, permissionMode: msg.permissionMode };
      return state;
    case "stream_event":
      return applyStream(state, msg);
    case "assistant":
      return { ...state, thinking: false, entries: applyAssistant(state.entries, msg, msg.parent_tool_use_id ?? null) };
    case "user":
      return { ...state, thinking: true, entries: applyUser(state.entries, msg, false) };
    case "result": {
      const u = msg.usage ?? {};
      const lastIter = Array.isArray(u.iterations) && u.iterations.length ? u.iterations[u.iterations.length - 1] : null;
      const ctx = lastIter
        ? (lastIter.input_tokens ?? 0) + (lastIter.cache_read_input_tokens ?? 0) + (lastIter.cache_creation_input_tokens ?? 0)
        : undefined;
      let entries = finalizeStreaming(state.entries);
      // Claude Code may attach an internal "[ede_diagnostic] ..." line to an aborted turn: never show it raw.
      const errors: string[] = Array.isArray(msg.errors) ? msg.errors.filter((x: unknown) => typeof x === "string" && !DIAG_RE.test(x)) : [];
      const failed = msg.is_error || (msg.subtype && msg.subtype !== "success");
      const interrupted = state.interrupting || (msg.subtype === "error_during_execution" && !errors.length);
      if (failed && interrupted) entries = addPaused(entries);
      else if (failed) {
        const text =
          msg.subtype === "error_max_turns"
            ? "Se alcanzó el máximo de turnos"
            : errors.join("\n") || (typeof msg.result === "string" && !DIAG_RE.test(msg.result) && msg.result) || "Ocurrió un error";
        entries = [...entries, { kind: "notice", id: nid("n"), text, tone: "error" }];
      } else if (state.interrupting) entries = addPaused(entries);
      return {
        ...state,
        busy: false,
        thinking: false,
        interrupting: false,
        entries,
        sessionCost: typeof msg.total_cost_usd === "number" ? msg.total_cost_usd : state.sessionCost,
        lastResult: {
          costUsd: msg.total_cost_usd,
          durationMs: msg.duration_ms,
          numTurns: msg.num_turns,
          inputTokens: u.input_tokens,
          outputTokens: u.output_tokens,
          contextTokens: ctx,
        },
      };
    }
    case "control_request":
      if (msg.request?.subtype === "can_use_tool") {
        const r = msg.request;
        return {
          ...state,
          permissions: [
            ...state.permissions,
            {
              requestId: msg.request_id,
              toolName: r.tool_name,
              displayName: r.display_name,
              input: r.input ?? {},
              toolUseId: r.tool_use_id,
              description: r.description,
              title: r.title,
              suggestions: r.permission_suggestions,
              blockedPath: r.blocked_path,
              decisionReason: r.decision_reason,
            },
          ],
        };
      }
      return state;
    case "control_cancel_request":
      return { ...state, permissions: state.permissions.filter((p) => p.requestId !== msg.request_id) };
    default:
      return state;
  }
}
