import { useEffect, useMemo, useRef, useState } from "react";
import { api, joinPath } from "../lib/api";
import { fileIcon } from "./icons";

export interface Command { id: string; label: string; hint?: string; run: () => void }

/** Ctrl+P: quick open files. Typing ">" (or Ctrl+Shift+P) switches to commands. */
export function Palette({
  root, initial, commands, onOpenFile, onClose,
}: {
  root: string;
  initial: string;
  commands: Command[];
  onOpenFile: (path: string) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState(initial);
  const [sel, setSel] = useState(0);
  const [files, setFiles] = useState<string[] | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const cmdMode = q.startsWith(">");

  useEffect(() => {
    api.listFiles(root).then((f) => setFiles(f.filter((x) => !x.endsWith("/"))));
  }, [root]);

  const items = useMemo(() => {
    if (cmdMode) {
      const s = q.slice(1).trim().toLowerCase();
      return commands
        .filter((c) => c.label.toLowerCase().includes(s))
        .map((c) => ({ key: c.id, label: c.label, hint: c.hint ?? "", run: c.run, file: null as string | null }));
    }
    if (!files) return [];
    const s = q.trim().toLowerCase().replace(/\\/g, "/");
    const scored: { f: string; score: number }[] = [];
    for (const f of files) {
      const score = s ? fuzzy(f.toLowerCase(), s) : 1;
      if (score > 0) scored.push({ f, score });
    }
    scored.sort((a, b) => b.score - a.score || a.f.length - b.f.length);
    return scored.slice(0, 60).map(({ f }) => ({
      key: f,
      label: f.split("/").pop()!,
      hint: f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : "",
      run: () => onOpenFile(joinPath(root, f)),
      file: f,
    }));
  }, [q, files, commands, cmdMode, root, onOpenFile]);

  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    list.current?.children[sel]?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const choose = (i: number) => {
    const it = items[i];
    if (!it) return;
    onClose();
    it.run();
  };

  return (
    <div className="palette-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette">
        <input
          autoFocus
          value={q}
          placeholder="Buscar archivos por nombre · escribe > para comandos"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(s + 1, items.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
            else if (e.key === "Enter") { e.preventDefault(); choose(sel); }
            else if (e.key === "Escape") onClose();
          }}
        />
        <div className="palette-list" ref={list}>
          {items.map((it, i) => (
            <div key={it.key} className={`palette-item ${i === sel ? "sel" : ""}`} onMouseEnter={() => setSel(i)} onMouseDown={(e) => { e.preventDefault(); choose(i); }}>
              {it.file ? fileIcon(it.label) : <span className="ficon">›</span>}
              <span className="pi-label">{it.label}</span>
              <span className="pi-hint">{it.hint}</span>
            </div>
          ))}
          {!items.length && <div className="palette-empty">{files || cmdMode ? "Sin resultados" : "Indexando archivos…"}</div>}
        </div>
      </div>
    </div>
  );
}

/** Subsequence match with bonuses for basename hits and consecutive characters. */
function fuzzy(text: string, q: string): number {
  const base = text.slice(text.lastIndexOf("/") + 1);
  if (base.startsWith(q)) return 1000 - base.length;
  if (base.includes(q)) return 800 - base.length;
  if (text.includes(q)) return 600 - text.length;
  let ti = 0, score = 0, streak = 0;
  for (const ch of q) {
    const idx = text.indexOf(ch, ti);
    if (idx < 0) return 0;
    streak = idx === ti ? streak + 1 : 0;
    score += 1 + streak * 2;
    ti = idx + 1;
  }
  return score;
}
