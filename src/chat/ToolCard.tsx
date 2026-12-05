import { useMemo, useState } from "react";
import { diffLines } from "diff";
import type { Entry, ToolResult } from "../lib/chat";
import { Markdown } from "./Markdown";
import { useWorkspace } from "../workspace/ctx";

type ToolEntry = Extract<Entry, { kind: "tool" }>;

export function relPath(p: string | undefined, cwd: string) {
  if (!p) return "";
  const norm = (s: string) => s.replace(/\\/g, "/");
  const a = norm(p);
  const b = norm(cwd).replace(/\/$/, "");
  return a.toLowerCase().startsWith(b.toLowerCase() + "/") ? a.slice(b.length + 1) : a;
}

export function resultText(r?: ToolResult): string {
  if (!r) return "";
  const c = r.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c))
    return c
      .map((b: any) => (b?.type === "text" ? b.text : b?.type === "image" ? "[imagen]" : ""))
      .join("\n");
  return c == null ? "" : JSON.stringify(c, null, 2);
}

const TOOL_LABEL: Record<string, string> = {
  Read: "Leer",
  Write: "Escribir",
  Edit: "Editar",
  MultiEdit: "Editar",
  NotebookEdit: "Editar notebook",
  Bash: "Bash",
  PowerShell: "PowerShell",
  Glob: "Buscar archivos",
  Grep: "Buscar",
  WebFetch: "Web",
  WebSearch: "Buscar en la web",
  TodoWrite: "Tareas",
  Task: "Agente",
  Agent: "Agente",
  ExitPlanMode: "Plan",
  AskUserQuestion: "Pregunta",
  Skill: "Skill",
};

export function toolSummary(name: string, input: any, cwd: string): string {
  if (!input) return "";
  switch (name) {
    case "Read":
    case "Write":
    case "Edit":
    case "MultiEdit":
      return relPath(input.file_path, cwd);
    case "NotebookEdit":
      return relPath(input.notebook_path, cwd);
    case "Bash":
    case "PowerShell":
      return input.description || input.command || "";
    case "Glob":
      return input.pattern ?? "";
    case "Grep":
      return `"${input.pattern ?? ""}"${input.path ? " en " + relPath(input.path, cwd) : ""}`;
    case "WebFetch":
      return input.url ?? "";
    case "WebSearch":
      return input.query ?? "";
    case "Task":
    case "Agent":
      return input.description ?? "";
    case "Skill":
      return input.skill ?? "";
    default: {
      const first = Object.values(input).find((v) => typeof v === "string") as string | undefined;
      return first ? first.slice(0, 80) : "";
    }
  }
}

export function DiffView({ oldText, newText }: { oldText: string; newText: string }) {
  const parts = useMemo(() => diffLines(oldText ?? "", newText ?? ""), [oldText, newText]);
  return (
    <div className="diff">
      {parts.map((p, i) => {
        const lines = p.value.replace(/\n$/, "").split("\n");
        const cls = p.added ? "add" : p.removed ? "del" : "ctx";
        const sign = p.added ? "+" : p.removed ? "-" : " ";
        // Collapse long unchanged regions.
        const shown = cls === "ctx" && lines.length > 6 ? [...lines.slice(0, 2), "⋯", ...lines.slice(-2)] : lines;
        return shown.map((l, j) => (
          <div key={`${i}-${j}`} className={`diff-line ${cls}`}>
            <span className="sign">{l === "⋯" && cls === "ctx" ? "" : sign}</span>
            <span>{l || " "}</span>
          </div>
        ));
      })}
    </div>
  );
}

function stats(oldText: string, newText: string) {
  let add = 0, del = 0;
  for (const p of diffLines(oldText ?? "", newText ?? "")) {
    const n = p.value.replace(/\n$/, "").split("\n").length;
    if (p.added) add += n;
    else if (p.removed) del += n;
  }
  return { add, del };
}

export function TodoList({ todos }: { todos: any[] }) {
  return (
    <ul className="todos">
      {todos.map((t, i) => (
        <li key={i} className={t.status}>
          <span className="box">{t.status === "completed" ? "✓" : t.status === "in_progress" ? "◐" : ""}</span>
          <span>{t.status === "in_progress" ? t.activeForm || t.content : t.content}</span>
        </li>
      ))}
    </ul>
  );
}

interface Props {
  entry: ToolEntry;
  cwd: string;
  children?: React.ReactNode;
  childCount?: number;
  running: boolean;
}

export function ToolCard({ entry, cwd, children, childCount, running }: Props) {
  const { name, input, result } = entry;
  const isAgent = name === "Task" || name === "Agent";
  const isTodo = name === "TodoWrite";
  const [open, setOpen] = useState(isTodo);
  const ws = useWorkspace();
  const filePath: string | undefined = input?.file_path ?? input?.notebook_path;
  const state = result ? (result.isError ? "error" : "ok") : running ? "running" : "stopped";
  const summary = toolSummary(name, input, cwd);
  const label = TOOL_LABEL[name] ?? name.replace(/^mcp__([^_]+)__/, "$1 · ");

  let badge: React.ReactNode = null;
  if (name === "Edit" && input?.old_string != null) {
    const s = stats(input.old_string, input.new_string);
    badge = <span className="diffstat"><b className="a">+{s.add}</b> <b className="d">-{s.del}</b></span>;
  } else if (name === "MultiEdit" && Array.isArray(input?.edits)) {
    let a = 0, d = 0;
    for (const e of input.edits) { const s = stats(e.old_string, e.new_string); a += s.add; d += s.del; }
    badge = <span className="diffstat"><b className="a">+{a}</b> <b className="d">-{d}</b></span>;
  } else if (name === "Write" && typeof input?.content === "string") {
    badge = <span className="diffstat"><b className="a">+{input.content.split("\n").length}</b></span>;
  } else if (name === "Read" && result && !result.isError) {
    const n = resultText(result).split("\n").length;
    badge = <span className="muted small">{n} líneas</span>;
  } else if (isAgent && childCount) {
    badge = <span className="muted small">{childCount} pasos</span>;
  }

  return (
    <div className={`tool-card ${state} ${open ? "open" : ""}`}>
      <button className="tool-head" onClick={() => setOpen((o) => !o)}>
        <span className={`dot ${state}`} />
        <span className="tool-name">{label}</span>
        <span className="tool-sum" title={summary}>{summary}</span>
        {badge}
        {ws && filePath && (
          <span className="tool-links" onClick={(e) => e.stopPropagation()}>
            <span className="tool-link" title="Abrir en el editor" onClick={() => ws.openFile(filePath)}>Abrir</span>
            {(name === "Edit" || name === "MultiEdit" || name === "Write") && (
              <span className="tool-link" title="Ver cambios frente a Git" onClick={() => ws.openDiff(filePath)}>Diff</span>
            )}
          </span>
        )}
        <span className="chev">{open ? "▾" : "▸"}</span>
      </button>
      {open && <div className="tool-body">{renderBody(name, input, result, children)}</div>}
    </div>
  );
}

function Output({ text, error }: { text: string; error?: boolean }) {
  const [all, setAll] = useState(false);
  if (!text) return null;
  const lines = text.split("\n");
  const long = lines.length > 30;
  return (
    <div className={`output ${error ? "err" : ""}`}>
      <pre>{long && !all ? lines.slice(0, 30).join("\n") : text}</pre>
      {long && (
        <button className="ghost tiny" onClick={() => setAll((a) => !a)}>
          {all ? "Mostrar menos" : `Mostrar ${lines.length - 30} líneas más`}
        </button>
      )}
    </div>
  );
}

function renderBody(name: string, input: any, result: ToolResult | undefined, children: React.ReactNode) {
  const out = resultText(result);
  switch (name) {
    case "Edit":
      return (
        <>
          <DiffView oldText={input.old_string ?? ""} newText={input.new_string ?? ""} />
          {result?.isError && <Output text={out} error />}
        </>
      );
    case "MultiEdit":
      return (
        <>
          {(input.edits ?? []).map((e: any, i: number) => <DiffView key={i} oldText={e.old_string} newText={e.new_string} />)}
          {result?.isError && <Output text={out} error />}
        </>
      );
    case "Write":
      return (
        <>
          <DiffView oldText="" newText={input.content ?? ""} />
          {result?.isError && <Output text={out} error />}
        </>
      );
    case "Bash":
    case "PowerShell":
      return (
        <>
          <div className="cmd"><span className="prompt">{name === "Bash" ? "$" : "PS>"}</span> {input.command}</div>
          <Output text={out} error={result?.isError} />
        </>
      );
    case "TodoWrite":
      return <TodoList todos={input.todos ?? []} />;
    case "Task":
    case "Agent":
      return (
        <>
          {input.prompt && <details className="agent-prompt"><summary>Instrucciones</summary><Markdown text={input.prompt} /></details>}
          <div className="agent-children">{children}</div>
          {result && <div className="agent-result"><Markdown text={out} /></div>}
        </>
      );
    case "ExitPlanMode":
      return <Markdown text={input.plan ?? ""} />;
    case "Read":
      return <Output text={out} error={result?.isError} />;
    default:
      return (
        <>
          <Output text={JSON.stringify(input, null, 2)} />
          <Output text={out} error={result?.isError} />
        </>
      );
  }
}
