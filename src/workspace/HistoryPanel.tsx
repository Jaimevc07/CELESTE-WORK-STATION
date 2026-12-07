import { useEffect, useMemo, useState } from "react";
import { api, timeAgo, type SessionInfo, type TabMeta } from "../lib/api";

/** Every Claude conversation held in this folder, newest first; click to reopen one. */
export function HistoryPanel({ root, chats, onOpen, refreshKey }: {
  root: string;
  chats: TabMeta[];
  onOpen: (s: SessionInfo) => void;
  refreshKey: number;
}) {
  const [list, setList] = useState<SessionInfo[] | null>(null);
  const [q, setQ] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let alive = true;
    api.claudeSessions(root).then((l) => alive && setList(l)).catch(() => alive && setList([]));
    return () => { alive = false; };
  }, [root, refreshKey, tick]);

  // Which tab (if any) holds each session, current or before a /clear.
  const owner = useMemo(() => {
    const m = new Map<string, TabMeta>();
    for (const c of chats) {
      if (c.sessionId) m.set(c.sessionId, c);
      c.pastSessions?.forEach((s) => m.set(s, c));
    }
    return m;
  }, [chats]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (list ?? []).filter((s) => !t || s.title.toLowerCase().includes(t));
  }, [list, q]);

  return (
    <div className="hist">
      <div className="hist-search">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en el historial…" />
        <button onClick={() => setTick((x) => x + 1)} title="Actualizar">↻</button>
      </div>
      {list === null ? (
        <div className="hist-empty">Cargando…</div>
      ) : !shown.length ? (
        <div className="hist-empty">{list.length ? "Sin resultados" : "Todavía no hay conversaciones guardadas en este proyecto."}</div>
      ) : (
        shown.map((s) => {
          const tab = owner.get(s.id);
          return (
            <button key={s.id} className={`hist-item ${tab ? "open" : ""}`} onClick={() => onOpen(s)} title={s.title}>
              <span className="hist-title">{s.title}</span>
              <span className="hist-meta">
                {timeAgo(s.modified)} · {s.messages} {s.messages === 1 ? "mensaje" : "mensajes"}
                {tab && <span className="hist-tag">en “{tab.label}”</span>}
              </span>
            </button>
          );
        })
      )}
    </div>
  );
}
