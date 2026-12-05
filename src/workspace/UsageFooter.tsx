import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { effortName, modelName } from "../lib/models";
import { api } from "../lib/api";

/** Account plan limits as reported by Claude Code (`rate_limit_event`). */
interface Window_ { utilization: number; resetsAt: number; status?: string }
interface RateInfo { fiveHour?: Window_; sevenDay?: Window_; at: number }

/** Per-chat numbers the active ChatPanel broadcasts. */
export interface ChatStats { tabId: string; model?: string | null; effort?: string | null; contextTokens?: number; cost: number }

const KEY = "celeste.rateLimit";

// Latest stats per chat, kept here so the footer sees chats that reported before it mounted.
const latest: Record<string, ChatStats> = {};
export function publishChatStats(s: ChatStats) {
  latest[s.tabId] = s;
  window.dispatchEvent(new CustomEvent("celeste-chat-stats", { detail: s }));
}
const load = (): RateInfo | null => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };

const FETCH_KEY = "celeste.usageFetchAt";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** "Dec 4, 6:09pm" → epoch seconds (local time, next occurrence). */
function parseReset(t: string): number | undefined {
  const m = t.match(/([A-Za-z]{3})\w*\s+(\d{1,2}),?\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i);
  if (!m) return undefined;
  const mon = MONTHS.indexOf(m[1].toLowerCase());
  if (mon < 0) return undefined;
  let h = Number(m[3]) % 12;
  if (m[5].toLowerCase() === "pm") h += 12;
  const now = new Date();
  const d = new Date(now.getFullYear(), mon, Number(m[2]), h, Number(m[4] ?? 0));
  if (d.getTime() < now.getTime() - 86_400_000 * 30) d.setFullYear(d.getFullYear() + 1);
  return Math.floor(d.getTime() / 1000);
}

/** Reads "Current session: 12% used · resets Dec 4, 6:09pm" style lines from `/usage`. */
function parseUsage(text: string): RateInfo | null {
  const line = (label: RegExp): Window_ | undefined => {
    const m = text.match(label);
    if (!m) return undefined;
    const resetsAt = parseReset(m[2]);
    return resetsAt ? { utilization: Number(m[1]) / 100, resetsAt } : undefined;
  };
  const fiveHour = line(/Current session:\s*(\d+)%\s*used\W*resets\s+([^\n(]+)/i);
  const sevenDay = line(/Current week \(all models\):\s*(\d+)%\s*used\W*resets\s+([^\n(]+)/i);
  return fiveHour || sevenDay ? { fiveHour, sevenDay, at: Date.now() } : null;
}

/** Asks Claude Code for the account usage (≈2 s, no model call); one window at a time. */
async function refreshUsage(force = false): Promise<RateInfo | null> {
  const last = Number(localStorage.getItem(FETCH_KEY) || 0);
  if (!force && Date.now() - last < 60_000) return null;
  localStorage.setItem(FETCH_KEY, String(Date.now()));
  try {
    const info = parseUsage(await api.claudeUsage());
    if (info) localStorage.setItem(KEY, JSON.stringify(info));
    return info;
  } catch {
    return null;
  }
}

function untilText(sec: number) {
  const ms = sec * 1000 - Date.now();
  if (ms <= 0) return "ya se reinició";
  const h = Math.floor(ms / 3_600_000), m = Math.round((ms % 3_600_000) / 60_000);
  if (h >= 24) return "se reinicia el " + new Date(sec * 1000).toLocaleString("es", { weekday: "short", hour: "2-digit", minute: "2-digit" });
  return `se reinicia en ${h ? `${h} h ` : ""}${m} min`;
}

function Meter({ label, w }: { label: string; w?: Window_ }) {
  if (!w) return null;
  const pct = Math.round(w.utilization * 100);
  const tone = pct >= 90 ? "red" : pct >= 70 ? "yellow" : "ok";
  return (
    <span className="uf-meter" title={`${label}: ${pct}% usado · ${untilText(w.resetsAt)}`}>
      <span className="uf-label">{label}</span>
      <span className={`uf-bar ${tone}`}><span style={{ width: `${Math.min(100, pct)}%` }} /></span>
      <span className="uf-pct">{pct}%</span>
      <span className="uf-reset">{untilText(w.resetsAt)}</span>
    </span>
  );
}

export function UsageFooter({ activeChat }: { activeChat: string | null }) {
  const [rate, setRate] = useState<RateInfo | null>(load);
  const [stats, setStats] = useState<Record<string, ChatStats>>(() => ({ ...latest }));
  const [, tick] = useState(0);

  useEffect(() => {
    const un = listen<{ tabId: string; data: any }>("claude-event", (e) => {
      const d = e.payload.data;
      if (d?.type !== "rate_limit_event") return;
      const w = d.rate_limit_info?.unifiedWindows ?? {};
      const next: RateInfo = { fiveHour: w.five_hour, sevenDay: w.seven_day, at: Date.now() };
      localStorage.setItem(KEY, JSON.stringify(next));
      setRate(next);
    });
    // Other project windows update the same account limits.
    const onStorage = (e: StorageEvent) => e.key === KEY && setRate(load());
    const onStats = (e: Event) => { const s = (e as CustomEvent<ChatStats>).detail; setStats((m) => ({ ...m, [s.tabId]: s })); };
    setStats({ ...latest });
    window.addEventListener("storage", onStorage);
    window.addEventListener("celeste-chat-stats", onStats);
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    // Usage without sending messages: on open (if the cache is stale) and every 5 minutes.
    const cached = load();
    const pull = (force?: boolean) => refreshUsage(force).then((i) => i && setRate(i));
    if (!cached || Date.now() - cached.at > 2 * 60_000) pull(true);
    const poll = setInterval(() => pull(), 5 * 60_000);
    return () => { un.then((f) => f()); window.removeEventListener("storage", onStorage); window.removeEventListener("celeste-chat-stats", onStats); clearInterval(t); clearInterval(poll); };
  }, []);

  const s = activeChat ? stats[activeChat] : undefined;
  const ctx = s?.contextTokens ? Math.min(100, Math.round((s.contextTokens / 200_000) * 100)) : null;

  return (
    <footer className="usage-footer">
      {rate ? (
        <>
          <Meter label="Sesión" w={rate.fiveHour} />
          <Meter label="Semana" w={rate.sevenDay} />
        </>
      ) : (
        <span className="uf-muted">Consultando el uso de tu cuenta…</span>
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
