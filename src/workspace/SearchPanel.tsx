import { useEffect, useMemo, useRef, useState } from "react";
import { api, relativeTo, type SearchHit } from "../lib/api";
import { useWorkspace } from "./ctx";
import { fileIcon } from "./icons";

export function SearchPanel({ focusKey }: { focusKey: number }) {
  const ws = useWorkspace()!;
  const [q, setQ] = useState("");
  const [regex, setRegex] = useState(false);
  const [cs, setCs] = useState(false);
  const [word, setWord] = useState(false);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const input = useRef<HTMLInputElement>(null);
  const seq = useRef(0);

  useEffect(() => input.current?.focus(), [focusKey]);

  useEffect(() => {
    if (!q.trim()) {
      setHits([]);
      setErr("");
      return;
    }
    const my = ++seq.current;
    const t = setTimeout(() => {
      setBusy(true);
      api
        .search(ws.root, q, regex, cs, word)
        .then((h) => { if (my === seq.current) { setHits(h); setErr(""); } })
        .catch((e) => { if (my === seq.current) { setHits([]); setErr(String(e)); } })
        .finally(() => my === seq.current && setBusy(false));
    }, 250);
    return () => clearTimeout(t);
  }, [q, regex, cs, word, ws.root]);

  const groups = useMemo(() => {
    const m = new Map<string, SearchHit[]>();
    for (const h of hits) {
      const arr = m.get(h.path) ?? [];
      arr.push(h);
      m.set(h.path, arr);
    }
    return [...m.entries()];
  }, [hits]);

  return (
    <div className="search-panel">
      <div className="search-box">
        <input ref={input} placeholder="Buscar en el proyecto" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="search-toggles">
          <button className={cs ? "on" : ""} onClick={() => setCs(!cs)} title="Distinguir mayúsculas">Aa</button>
          <button className={word ? "on" : ""} onClick={() => setWord(!word)} title="Palabra completa">ab</button>
          <button className={regex ? "on" : ""} onClick={() => setRegex(!regex)} title="Expresión regular">.*</button>
        </div>
      </div>
      <div className="search-meta muted small">
        {busy ? "Buscando…" : err ? <span className="err-text">{err}</span> : q ? `${hits.length}${hits.length >= 3000 ? "+" : ""} resultados en ${groups.length} archivos` : ""}
      </div>
      <div className="search-results">
        {groups.map(([path, hs]) => {
          const rel = relativeTo(ws.root, path);
          const name = rel.split("/").pop()!;
          const open = !collapsed.has(path);
          return (
            <div key={path}>
              <div className="sr-file" onClick={() => setCollapsed((c) => { const n = new Set(c); open ? n.add(path) : n.delete(path); return n; })}>
                <span className="tree-icon">{open ? "▾" : "▸"}</span>
                {fileIcon(name)}
                <span className="sr-name">{name}</span>
                <span className="sr-dir">{rel.slice(0, -name.length)}</span>
                <span className="count">{hs.length}</span>
              </div>
              {open && hs.map((h, i) => {
                const lead = Math.max(0, h.col - 1 - 24);
                const pre = h.text.slice(lead, h.col - 1);
                const mid = h.text.slice(h.col - 1, h.col - 1 + h.len);
                const post = h.text.slice(h.col - 1 + h.len, h.col - 1 + h.len + 80);
                return (
                  <div key={i} className="sr-hit" onClick={() => ws.openFile(path, h.line, h.col)}>
                    <span className="sr-line">{h.line}</span>
                    <span className="sr-text">{lead > 0 && "…"}{pre}<mark>{mid}</mark>{post}</span>
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
    </div>
  );
}
