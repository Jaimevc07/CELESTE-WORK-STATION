import { useEffect, useState } from "react";
import type { PermissionRequest } from "../lib/chat";
import { DiffView, relPath } from "./ToolCard";
import { Markdown } from "./Markdown";

export type PermissionDecision =
  | { behavior: "allow"; updatedInput: any; updatedPermissions?: any[] }
  | { behavior: "deny"; message: string; interrupt?: boolean };

interface Props {
  req: PermissionRequest;
  cwd: string;
  onDecide: (d: PermissionDecision, newMode?: string) => void;
}

export function PermissionCard(props: Props) {
  if (props.req.toolName === "AskUserQuestion") return <QuestionCard {...props} />;
  if (props.req.toolName === "ExitPlanMode") return <PlanCard {...props} />;
  return <ToolPermission {...props} />;
}

function suggestionLabel(s: any[] | undefined, cwd: string): string {
  if (!s?.length) return "";
  const first = s[0];
  if (first.type === "setMode" && first.mode === "acceptEdits") return "Sí, y aceptar ediciones automáticamente en esta sesión";
  if (first.type === "addRules") {
    const r = first.rules?.[0];
    const what = r?.ruleContent ? `${r.toolName}(${r.ruleContent})` : r?.toolName;
    return `Sí, y no volver a preguntar por ${what ?? "esto"}`;
  }
  if (first.type === "addDirectories") return `Sí, y permitir acceso a ${relPath(first.directories?.[0], cwd)}`;
  return "Sí, y no volver a preguntar";
}

function ToolPermission({ req, cwd, onDecide }: Props) {
  const [feedback, setFeedback] = useState("");
  const [showFeedback, setShowFeedback] = useState(false);
  const always = suggestionLabel(req.suggestions, cwd);
  const i = req.input ?? {};

  const allow = () => onDecide({ behavior: "allow", updatedInput: i });
  const allowAlways = () => {
    const mode = req.suggestions?.find((s) => s.type === "setMode")?.mode;
    onDecide({ behavior: "allow", updatedInput: i, updatedPermissions: req.suggestions }, mode);
  };
  const deny = () =>
    feedback.trim()
      ? onDecide({ behavior: "deny", message: feedback.trim() })
      : onDecide({ behavior: "deny", message: "El usuario rechazó esta acción.", interrupt: true });

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (showFeedback || (e.target as HTMLElement)?.tagName === "TEXTAREA" || (e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "1") allow();
      else if (e.key === "2" && always) allowAlways();
      else if (e.key === "3") setShowFeedback(true);
      else if (e.key === "Escape") deny();
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  let preview: React.ReactNode = null;
  const name = req.toolName;
  if (name === "Bash" || name === "PowerShell")
    preview = <div className="cmd"><span className="prompt">{name === "Bash" ? "$" : "PS>"}</span> {i.command}</div>;
  else if (name === "Edit") preview = <DiffView oldText={i.old_string ?? ""} newText={i.new_string ?? ""} />;
  else if (name === "Write") preview = <DiffView oldText="" newText={i.content ?? ""} />;
  else if (name === "MultiEdit") preview = (i.edits ?? []).map((e: any, k: number) => <DiffView key={k} oldText={e.old_string} newText={e.new_string} />);
  else if (name === "WebFetch") preview = <div className="cmd">{i.url}</div>;
  else preview = <pre className="json">{JSON.stringify(i, null, 2)}</pre>;

  const target = i.file_path ? relPath(i.file_path, cwd) : req.description;

  return (
    <div className="perm-card">
      <div className="perm-title">
        {req.title ?? (
          <>¿Permitir <b>{req.displayName ?? name}</b>{target ? <> en <code>{target}</code></> : null}?</>
        )}
      </div>
      {req.decisionReason && <div className="muted small">{req.decisionReason}</div>}
      <div className="perm-preview">{preview}</div>
      <div className="perm-actions">
        <button className="opt" onClick={allow}><kbd>1</kbd> Sí</button>
        {always && <button className="opt" onClick={allowAlways}><kbd>2</kbd> {always}</button>}
        {!showFeedback ? (
          <button className="opt" onClick={() => setShowFeedback(true)}><kbd>3</kbd> No, y decirle a Claude qué hacer diferente</button>
        ) : (
          <div className="feedback">
            <input
              autoFocus
              placeholder="Dile a Claude qué hacer en su lugar… (Enter para enviar, Esc para cancelar)"
              value={feedback}
              onChange={(e) => setFeedback(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") deny();
                if (e.key === "Escape") onDecide({ behavior: "deny", message: "El usuario rechazó esta acción.", interrupt: true });
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

function QuestionCard({ req, onDecide }: Props) {
  const questions: any[] = req.input?.questions ?? [];
  const [answers, setAnswers] = useState<Record<string, string[]>>({});
  const [other, setOther] = useState<Record<string, string>>({});

  const toggle = (q: any, label: string) =>
    setAnswers((a) => {
      const cur = a[q.question] ?? [];
      if (q.multiSelect) return { ...a, [q.question]: cur.includes(label) ? cur.filter((x) => x !== label) : [...cur, label] };
      return { ...a, [q.question]: [label] };
    });

  const final: Record<string, string> = {};
  for (const q of questions) {
    const picked = [...(answers[q.question] ?? [])];
    if (other[q.question]?.trim()) picked.push(other[q.question].trim());
    if (picked.length) final[q.question] = picked.join(", ");
  }
  const complete = questions.every((q) => final[q.question]);

  return (
    <div className="perm-card question">
      {questions.map((q) => (
        <div key={q.question} className="q">
          {q.header && <span className="chip">{q.header}</span>}
          <div className="perm-title">{q.question}</div>
          <div className="q-options">
            {q.options?.map((o: any) => {
              const sel = (answers[q.question] ?? []).includes(o.label);
              return (
                <button key={o.label} className={`q-opt ${sel ? "sel" : ""}`} onClick={() => toggle(q, o.label)}>
                  <span className="q-mark">{q.multiSelect ? (sel ? "☑" : "☐") : sel ? "●" : "○"}</span>
                  <span>
                    <b>{o.label}</b>
                    {o.description && <span className="muted small"> — {o.description}</span>}
                  </span>
                </button>
              );
            })}
            <input
              className="q-other"
              placeholder="Otra respuesta…"
              value={other[q.question] ?? ""}
              onChange={(e) => {
                const v = e.target.value;
                setOther((o) => ({ ...o, [q.question]: v }));
                if (!q.multiSelect && v) setAnswers((a) => ({ ...a, [q.question]: [] }));
              }}
            />
          </div>
        </div>
      ))}
      <div className="perm-actions row">
        <button className="primary" disabled={!complete} onClick={() => onDecide({ behavior: "allow", updatedInput: { ...req.input, answers: final } })}>
          Enviar respuestas
        </button>
        <button className="ghost" onClick={() => onDecide({ behavior: "deny", message: "El usuario no quiso responder.", interrupt: true })}>
          Omitir
        </button>
      </div>
    </div>
  );
}

function PlanCard({ req, onDecide }: Props) {
  const [feedback, setFeedback] = useState("");
  const setMode = (mode: string) => [{ type: "setMode", mode, destination: "session" }];
  return (
    <div className="perm-card plan">
      <div className="perm-title">Claude terminó de planificar. ¿Quieres continuar?</div>
      <div className="plan-body"><Markdown text={req.input?.plan ?? ""} /></div>
      <div className="perm-actions">
        <button className="opt" onClick={() => onDecide({ behavior: "allow", updatedInput: req.input, updatedPermissions: setMode("acceptEdits") }, "acceptEdits")}>
          <kbd>1</kbd> Sí, y aceptar ediciones automáticamente
        </button>
        <button className="opt" onClick={() => onDecide({ behavior: "allow", updatedInput: req.input, updatedPermissions: setMode("default") }, "default")}>
          <kbd>2</kbd> Sí, y aprobar cada edición manualmente
        </button>
        <div className="feedback">
          <input
            placeholder="No, seguir planificando: dile a Claude qué cambiar…"
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter")
                onDecide({ behavior: "deny", message: feedback.trim() || "El usuario quiere seguir planificando." });
            }}
          />
        </div>
      </div>
    </div>
  );
}
