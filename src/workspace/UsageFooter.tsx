import { useEffect, useRef, useState } from "react";
import { effortName, modelName } from "../lib/models";
import { toneOf, untilText, useUsage, type UsageWindow } from "../lib/usage";
import { UsageDetails, UsagePopover } from "../ui/UsagePanel";

/** Per-chat numbers the active ChatPanel broadcasts. */
export interface ChatStats { tabId: string; model?: string | null; effort?: string | null; contextTokens?: number; cost: number }

// Latest stats per chat, kept here so the footer sees chats that reported before it mounted.
const latest: Record<string, ChatStats> = {};
export function publishChatStats(s: ChatStats) {
  latest[s.tabId] = s;
  window.dispatchEvent(new CustomEvent("celeste-chat-stats", { detail: s }));
}

export function Meter({ label, w }: { label: string; w?: UsageWindow }) {
  if (!w) return null;
  const pct = Math.round(w.utilization * 100);
  return (
    <span className="uf-meter">
      <span className="uf-label">{label}</span>
      <span className={`uf-bar ${toneOf(pct)}`}><span style={{ width: `${Math.min(100, pct)}%` }} /></span>
      <span className="uf-pct">{pct}%</span>
      <span className="uf-reset">{untilText(w.resetsAt)}</span>
    </span>
  );
}

export function UsageFooter({ activeChat }: { activeChat: string | null }) {
  const { rate, loading, refresh } = useUsage();
  const [stats, setStats] = useState<Record<string, ChatStats>>(() => ({ ...latest }));
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const onStats = (e: Event) => { const s = (e as CustomEvent<ChatStats>).detail; setStats((m) => ({ ...m, [s.tabId]: s })); };
    setStats({ ...latest });
    window.addEventListener("celeste-chat-stats", onStats);
    return () => window.removeEventListener("celeste-chat-stats", onStats);
  }, []);

  const s = activeChat ? stats[activeChat] : undefined;
  const ctx = s?.contextTokens ? Math.min(100, Math.round((s.contextTokens / 200_000) * 100)) : null;

  return (
    <footer className="usage-footer">
      <button ref={btn} className={`uf-toggle ${open ? "open" : ""}`} onClick={() => setOpen((o) => !o)} title="Ver detalles del uso">
        {rate ? (
          <>
            <Meter label="Sesión" w={rate.fiveHour} />
            <Meter label="Semana" w={rate.sevenDay} />
          </>
        ) : (
          <span className="uf-muted">Consultando el uso de tu cuenta…</span>
        )}
        <span className="uf-caret">▴</span>
      </button>
      {open && btn.current && (
        <UsagePopover anchor={btn.current} place="above" onClose={() => setOpen(false)}>
          <UsageDetails rate={rate} loading={loading} onRefresh={refresh} />
        </UsagePopover>
      )}
      <span className="spacer" />
      {s && (
        <>
          <span className="uf-item">
            {[modelName(s.model) ?? (s.model && s.model !== "default" ? s.model[0].toUpperCase() + s.model.slice(1) : "Modelo predeterminado"), effortName(s.effort)].filter(Boolean).join(" · ")}
          </span>
          {ctx != null && <span className="uf-item" title={`${s.contextTokens?.toLocaleString()} tokens`}>Contexto {ctx}%</span>}
          {s.cost > 0 && <span className="uf-item" title="Costo equivalente en API de este chat (con tu suscripción no se cobra aparte)">Chat ${s.cost.toFixed(2)}</span>}
        </>
      )}
    </footer>
  );
}
