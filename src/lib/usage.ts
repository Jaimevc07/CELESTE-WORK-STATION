// Claude account usage (plan limits), shared by the project footer and the home screen.
// Sources: live `rate_limit_event`s from chats, and `claude -p /usage` (no model call).
import { useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { api } from "./api";

export interface UsageWindow { utilization: number; resetsAt: number; status?: string }
export interface UsageTip { pct: number; text: string }
export interface UsagePeriod { title: string; tips: UsageTip[]; extra: string[] }
export interface RateInfo {
  fiveHour?: UsageWindow;
  sevenDay?: UsageWindow;
  /** Weekly limits per model family, e.g. { name: "Fable", ... }. */
  models?: ({ name: string } & UsageWindow)[];
  periods?: UsagePeriod[];
  at: number;
}

const KEY = "celeste.rateLimit";
const FETCH_KEY = "celeste.usageFetchAt";
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export const loadUsage = (): RateInfo | null => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };
function save(info: RateInfo) {
  // Live events only carry the two main windows: keep the details from the last /usage.
  const prev = loadUsage();
  const merged = { ...prev, ...info, models: info.models ?? prev?.models, periods: info.periods ?? prev?.periods };
  localStorage.setItem(KEY, JSON.stringify(merged));
  window.dispatchEvent(new CustomEvent("celeste-usage"));
  return merged;
}

/** "Dec 4, 6:09pm" / "Dec 6, 3pm" → epoch seconds (local time, next occurrence). */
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

const LINE = /Current (session|week \(([^)]+)\)):\s*(\d+)%\s*used\W*resets\s+([^\n(]+)/gi;

/** Parses the text of `/usage`. */
export function parseUsage(text: string): RateInfo | null {
  const info: RateInfo = { at: Date.now(), models: [] };
  for (const m of text.matchAll(LINE)) {
    const resetsAt = parseReset(m[4]);
    if (!resetsAt) continue;
    const w = { utilization: Number(m[3]) / 100, resetsAt };
    if (m[1].toLowerCase() === "session") info.fiveHour = w;
    else if (/all models/i.test(m[2])) info.sevenDay = w;
    else info.models!.push({ name: m[2].trim(), ...w });
  }
  // "Last 24h · 840 requests · 4 sessions" followed by "  86%  Tip" and "  Top skills: …" lines.
  const periods: UsagePeriod[] = [];
  let cur: UsagePeriod | null = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (/^Last \d+\s*[hd]\b/i.test(line)) { cur = { title: line, tips: [], extra: [] }; periods.push(cur); continue; }
    if (!cur || !line) continue;
    const tip = /^(\d+)%\s+(.*)$/.exec(line);
    if (tip) cur.tips.push({ pct: Number(tip[1]), text: tip[2] });
    else if (/^Top /i.test(line)) cur.extra.push(line);
  }
  if (periods.length) info.periods = periods;
  return info.fiveHour || info.sevenDay ? info : null;
}

/** Asks Claude Code for the account usage (≈2 s); throttled to once a minute unless forced. */
export async function refreshUsage(force = false): Promise<RateInfo | null> {
  const last = Number(localStorage.getItem(FETCH_KEY) || 0);
  if (!force && Date.now() - last < 60_000) return null;
  localStorage.setItem(FETCH_KEY, String(Date.now()));
  try {
    const info = parseUsage(await api.claudeUsage());
    return info ? save(info) : null;
  } catch {
    return null;
  }
}

/** Live usage: listens to chats' rate-limit events, other windows, and polls every 5 min. */
export function useUsage() {
  const [rate, setRate] = useState<RateInfo | null>(loadUsage);
  const [loading, setLoading] = useState(false);
  const [, tick] = useState(0);

  useEffect(() => {
    const un = listen<{ tabId: string; data: any }>("claude-event", (e) => {
      const d = e.payload.data;
      if (d?.type !== "rate_limit_event") return;
      const w = d.rate_limit_info?.unifiedWindows ?? {};
      if (w.five_hour || w.seven_day) setRate(save({ fiveHour: w.five_hour, sevenDay: w.seven_day, at: Date.now() }));
    });
    const reload = () => setRate(loadUsage());
    const onStorage = (e: StorageEvent) => e.key === KEY && reload();
    window.addEventListener("storage", onStorage);
    window.addEventListener("celeste-usage", reload);
    const t = setInterval(() => tick((n) => n + 1), 30_000);
    const cached = loadUsage();
    if (!cached || Date.now() - cached.at > 2 * 60_000 || !cached.models) refreshUsage(true);
    const poll = setInterval(() => refreshUsage(), 5 * 60_000);
    return () => {
      un.then((f) => f());
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("celeste-usage", reload);
      clearInterval(t);
      clearInterval(poll);
    };
  }, []);

  const refresh = async () => {
    setLoading(true);
    try { await refreshUsage(true); } finally { setLoading(false); }
  };
  return { rate, loading, refresh };
}

export function untilText(sec: number, short = false) {
  const ms = sec * 1000 - Date.now();
  if (ms <= 0) return "ya se reinició";
  const d = Math.floor(ms / 86_400_000), h = Math.floor((ms % 86_400_000) / 3_600_000), m = Math.round((ms % 3_600_000) / 60_000);
  if (short) return d ? `${d} d ${h} h` : h ? `${h} h ${m} min` : `${m} min`;
  if (d >= 1) return "se reinicia el " + new Date(sec * 1000).toLocaleString("es", { weekday: "short", hour: "2-digit", minute: "2-digit" });
  return `se reinicia en ${h ? `${h} h ` : ""}${m} min`;
}

export const toneOf = (pct: number) => (pct >= 90 ? "red" : pct >= 70 ? "yellow" : "ok");

export function agoText(ms: number) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return "hace un momento";
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  return `hace ${Math.round(s / 3600)} h`;
}
