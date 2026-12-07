// Local activity log for the home heatmap: how many times each project was opened and
// how many minutes its window was in use, per day. Stored in localStorage (shared by
// every window of the app).

export interface DayStat { opens: number; minutes: number }
/** projectId → "YYYY-MM-DD" → stats */
export type Activity = Record<string, Record<string, DayStat>>;

const KEY = "celeste.activity";

export const dayKey = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function loadActivity(): Activity {
  try { return JSON.parse(localStorage.getItem(KEY) || "{}"); } catch { return {}; }
}

function bump(projectId: string, patch: Partial<DayStat>) {
  const all = loadActivity();
  const day = dayKey();
  const p = (all[projectId] ??= {});
  const s = (p[day] ??= { opens: 0, minutes: 0 });
  s.opens += patch.opens ?? 0;
  s.minutes += patch.minutes ?? 0;
  localStorage.setItem(KEY, JSON.stringify(all));
}

/**
 * Counts one open per project window (reloads of the same window don't count) and adds a
 * minute of use for every minute the window is visible and focused.
 */
export function trackProject(projectId: string): () => void {
  const flag = `celeste.opened.${projectId}`;
  if (!sessionStorage.getItem(flag)) {
    sessionStorage.setItem(flag, "1");
    bump(projectId, { opens: 1 });
  }
  const t = setInterval(() => {
    if (document.visibilityState === "visible" && document.hasFocus()) bump(projectId, { minutes: 1 });
  }, 60_000);
  return () => clearInterval(t);
}

export function minutesText(m: number) {
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}
