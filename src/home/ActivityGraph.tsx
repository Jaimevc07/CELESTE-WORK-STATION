import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Project } from "../lib/api";
import { dayKey, loadActivity, minutesText, type Activity } from "../lib/activity";

const CELL = 11, GAP = 3;
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const WEEKDAYS = ["Lun", "", "Mié", "", "Vie", "", ""];

/** Commits per day authored by this repo's configured user (last year). */
async function commitDays(path: string): Promise<Record<string, number>> {
  const email = await api.git(path, ["config", "user.email"]).then((o) => (o.ok ? o.stdout.trim() : "")).catch(() => "");
  const args = ["log", "--all", "--since=1 year ago", "--format=%ad", "--date=short"];
  if (email) args.push(`--author=${email}`);
  const out = await api.git(path, args).catch(() => null);
  const days: Record<string, number> = {};
  if (out?.ok) for (const d of out.stdout.split("\n").map((x) => x.trim()).filter(Boolean)) days[d] = (days[d] ?? 0) + 1;
  return days;
}

interface Day { key: string; date: Date; opens: number; minutes: number; commits: number; future: boolean }

/**
 * GitHub-style activity grid for the home screen: green = projects opened / time in use,
 * purple = days with commits.
 */
export function ActivityGraph({ projects }: { projects: Project[] }) {
  const [activity, setActivity] = useState<Activity>(loadActivity);
  const [commits, setCommits] = useState<Record<string, Record<string, number>>>({});
  const [filter, setFilter] = useState<string>("all");
  const [weeks, setWeeks] = useState(53);
  const [tip, setTip] = useState<{ d: Day; x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);

  // Usage is recorded by project windows; refresh when they write or when Home regains focus.
  useEffect(() => {
    const reload = () => setActivity(loadActivity());
    const onStorage = (e: StorageEvent) => e.key === "celeste.activity" && reload();
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", reload);
    return () => { window.removeEventListener("storage", onStorage); window.removeEventListener("focus", reload); };
  }, []);

  const pathsKey = projects.map((p) => p.id + p.path).join("|");
  useEffect(() => {
    let alive = true;
    (async () => {
      const res: Record<string, Record<string, number>> = {};
      for (const p of projects) res[p.id] = await commitDays(p.path);
      if (alive) setCommits(res);
    })();
    return () => { alive = false; };
  }, [pathsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // As many weeks as fit (GitHub shows 53).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWeeks(Math.max(12, Math.min(53, Math.floor((el.clientWidth - 32 - 30 + GAP) / (CELL + GAP))))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const { cols, totals, monthLabels } = useMemo(() => {
    const ids = filter === "all" ? projects.map((p) => p.id) : [filter];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    // Columns are weeks starting on Monday; the last one holds today.
    const dow = (today.getDay() + 6) % 7;
    const start = new Date(today);
    start.setDate(today.getDate() - dow - (weeks - 1) * 7);
    const cols: Day[][] = [];
    const totals = { opens: 0, minutes: 0, commits: 0, days: 0 };
    const monthLabels: { col: number; label: string }[] = [];
    for (let w = 0; w < weeks; w++) {
      const col: Day[] = [];
      for (let r = 0; r < 7; r++) {
        const date = new Date(start);
        date.setDate(start.getDate() + w * 7 + r);
        const key = dayKey(date);
        let opens = 0, minutes = 0, c = 0;
        for (const id of ids) {
          const a = activity[id]?.[key];
          if (a) { opens += a.opens; minutes += a.minutes; }
          c += commits[id]?.[key] ?? 0;
        }
        const future = date > today;
        if (!future) {
          totals.opens += opens; totals.minutes += minutes; totals.commits += c;
          if (opens || minutes || c) totals.days++;
        }
        col.push({ key, date, opens, minutes, commits: c, future });
        if (date.getDate() === 1 || (w === 0 && r === 0)) monthLabels.push({ col: w, label: MONTHS[date.getMonth()] });
      }
      cols.push(col);
    }
    // Drop a label squeezed against the next one.
    const labels = monthLabels.filter((m, i, a) => !a[i + 1] || a[i + 1].col - m.col >= 3);
    return { cols, totals, monthLabels: labels };
  }, [activity, commits, filter, weeks, projects]);

  const level = (d: Day) => {
    if (d.commits) return `c${Math.min(4, d.commits >= 6 ? 4 : d.commits >= 3 ? 3 : d.commits >= 2 ? 2 : 1)}`;
    if (!d.opens && !d.minutes) return "l0";
    const m = d.minutes;
    return m >= 180 ? "l4" : m >= 60 ? "l3" : m >= 15 ? "l2" : "l1";
  };

  return (
    <div className="act" ref={box}>
      <div className="act-head">
        <span className="act-title">Actividad</span>
        <span className="act-sum">
          {totals.opens} {totals.opens === 1 ? "apertura" : "aperturas"} · {minutesText(totals.minutes)} de uso · {totals.commits} commits
        </span>
        <span className="spacer" />
        <ProjectFilter projects={projects} value={filter} onChange={setFilter} activity={activity} commits={commits} />
      </div>
      <div className="act-grid-wrap">
        <div className="act-months" style={{ paddingLeft: 30 }}>
          {monthLabels.map((m) => <span key={m.col} style={{ left: 30 + m.col * (CELL + GAP) }}>{m.label}</span>)}
        </div>
        <div className="act-body">
          <div className="act-wd">{WEEKDAYS.map((w, i) => <span key={i}>{w}</span>)}</div>
          <div className="act-grid" onMouseLeave={() => setTip(null)}>
            {cols.map((col, w) => (
              <div key={w} className="act-col">
                {col.map((d) => (
                  <span
                    key={d.key}
                    className={`act-cell ${d.future ? "future" : level(d)}`}
                    onMouseEnter={(e) => {
                      if (d.future) return setTip(null);
                      const r = e.currentTarget.getBoundingClientRect(), b = box.current!.getBoundingClientRect();
                      setTip({ d, x: r.left - b.left + CELL / 2, y: r.top - b.top });
                    }}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
        {tip && (
          <div className="act-tip" style={{ left: tip.x, top: tip.y }}>
            <b>{tip.d.date.toLocaleDateString("es", { weekday: "long", day: "numeric", month: "long" })}</b>
            {tip.d.opens || tip.d.minutes || tip.d.commits ? (
              <span>
                {[
                  tip.d.opens ? `${tip.d.opens} ${tip.d.opens === 1 ? "apertura" : "aperturas"}` : "",
                  tip.d.minutes ? `${minutesText(tip.d.minutes)} de uso` : "",
                  tip.d.commits ? `${tip.d.commits} ${tip.d.commits === 1 ? "commit" : "commits"}` : "",
                ].filter(Boolean).join(" · ")}
              </span>
            ) : <span>Sin actividad</span>}
          </div>
        )}
      </div>
      <div className="act-legend">
        <span>{totals.days} días activos</span>
        <span className="spacer" />
        <span>Menos</span>
        {["l0", "l1", "l2", "l3", "l4"].map((l) => <span key={l} className={`act-cell ${l}`} />)}
        <span>Más</span>
        <span className="act-sep" />
        <span className="act-cell c3" />
        <span>Commit</span>
      </div>
    </div>
  );
}

/** Project picker styled like the app's menus (instead of the native select). */
function ProjectFilter({ projects, value, onChange, activity, commits }: {
  projects: Project[];
  value: string;
  onChange: (v: string) => void;
  activity: Activity;
  commits: Record<string, Record<string, number>>;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("mousedown", down);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("mousedown", down); window.removeEventListener("keydown", key); };
  }, [open]);

  const stats = (id: string) => {
    const c = Object.values(commits[id] ?? {}).reduce((a, b) => a + b, 0);
    const m = Object.values(activity[id] ?? {}).reduce((a, d) => a + d.minutes, 0);
    return [m ? `${minutesText(m)} de uso` : "", c ? `${c} commits` : ""].filter(Boolean).join(" · ") || "Sin actividad";
  };
  const current = value === "all" ? "Todos los proyectos" : projects.find((p) => p.id === value)?.name ?? "Todos los proyectos";
  const items = [{ id: "all", name: "Todos los proyectos" }, ...projects.map((p) => ({ id: p.id, name: p.name }))];

  return (
    <div className="act-filter" ref={ref}>
      <button className={`act-filter-btn${open ? " open" : ""}`} onClick={() => setOpen((o) => !o)}>
        <span className={`act-dot${value === "all" ? " all" : ""}`} />
        <span className="act-filter-name">{current}</span>
        <svg viewBox="0 0 16 16" width="12" height="12" className="act-chev"><path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (
        <div className="act-menu" role="listbox">
          {items.map((it, i) => (
            <button
              key={it.id}
              role="option"
              aria-selected={it.id === value}
              className={`act-opt${it.id === value ? " sel" : ""}${i === 0 ? " first" : ""}`}
              onClick={() => { onChange(it.id); setOpen(false); }}
            >
              <span className={`act-dot${it.id === "all" ? " all" : ""}`} />
              <span className="act-opt-txt">
                <b>{it.name}</b>
                <small>{it.id === "all" ? `${projects.length} proyectos` : stats(it.id)}</small>
              </span>
              {it.id === value && (
                <svg viewBox="0 0 16 16" width="14" height="14" className="act-check"><path d="M3.5 8.5l3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
