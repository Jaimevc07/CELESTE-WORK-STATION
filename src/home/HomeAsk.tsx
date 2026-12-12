import { useEffect, useRef, useState } from "react";

const CODE_LINES = [
  'const idea = await claude.ask("¿qué construimos hoy?");',
  "git commit -m \"feat: algo increíble\"",
  "npm run dev   # localhost:5173 listo",
  "fn main() { println!(\"Hola, Sol&Cielo\"); }",
  "SELECT * FROM proyectos WHERE estado = 'activo';",
  "claude \"refactoriza el módulo de pagos\"",
  "export default function App() { return <Celeste /> }",
];

/** Types a line of code, pauses, erases it and moves on to the next one. */
function useTypewriter(running: boolean) {
  const [text, setText] = useState("");
  useEffect(() => {
    if (!running) return;
    let line = 0, i = 0, deleting = false;
    let t: number;
    const step = () => {
      const full = CODE_LINES[line];
      if (!deleting) {
        i++;
        setText(full.slice(0, i));
        if (i === full.length) { deleting = true; t = window.setTimeout(step, 1700); return; }
        t = window.setTimeout(step, 38 + Math.random() * 55);
      } else {
        i--;
        setText(full.slice(0, i));
        if (i === 0) { deleting = false; line = (line + 1) % CODE_LINES.length; t = window.setTimeout(step, 400); return; }
        t = window.setTimeout(step, 18);
      }
    };
    t = window.setTimeout(step, 500);
    return () => clearTimeout(t);
  }, [running]);
  return text;
}

/**
 * The home bar: a real input for quick questions to Claude. While empty and unfocused it keeps
 * typing lines of code as a placeholder; Enter sends the question.
 */
export function HomeAsk({ onAsk, autoFocus, busy }: { onAsk: (text: string) => void; autoFocus?: boolean; busy?: boolean }) {
  const [value, setValue] = useState("");
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const idle = !value && !focused;
  const typed = useTypewriter(idle);

  useEffect(() => { if (autoFocus) input.current?.focus(); }, [autoFocus]);

  const submit = () => {
    const t = value.trim();
    if (!t || busy) return;
    onAsk(t);
    setValue("");
  };

  return (
    <div className={`typewriter ask ${focused ? "focus" : ""} ${value.trim() ? "has-text" : ""}`} onMouseDown={(e) => { if (e.target !== input.current) { e.preventDefault(); input.current?.focus(); } }}>
      <span className="tw-prompt">›</span>
      <span className="ask-field">
        {idle && (
          <span className="ask-ghost" aria-hidden>
            <span className="tw-text">{typed}</span>
            <span className="tw-caret" />
          </span>
        )}
        <input
          ref={input}
          value={value}
          spellCheck={false}
          aria-label="Pregúntale algo a Claude"
          placeholder={focused ? "Pregúntale algo a Claude…" : ""}
          onChange={(e) => setValue(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
            else if (e.key === "Escape") { setValue(""); input.current?.blur(); }
          }}
        />
      </span>
      <button className="ask-go" tabIndex={-1} disabled={!value.trim() || busy} onClick={submit} title="Consultar (Enter)">
        {busy ? "…" : "↵"}
      </button>
    </div>
  );
}
