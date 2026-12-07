import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { agoText, toneOf, untilText, type RateInfo, type UsageWindow } from "../lib/usage";

function LimitCard({ title, w }: { title: string; w: UsageWindow }) {
  const used = Math.round(w.utilization * 100);
  return (
    <div className="up-card">
      <div className="up-row">
        <b>{title}</b>
        <span className="up-left">{Math.max(0, 100 - used)}% disponible</span>
      </div>
      <div className={`up-bar ${toneOf(used)}`}><span style={{ width: `${Math.min(100, used)}%` }} /></div>
      <div className="up-row sub">
        <span>{used}% usado</span>
        <span>Se reinicia en {untilText(w.resetsAt, true)}</span>
      </div>
    </div>
  );
}

/** Detailed plan usage: 5-hour and weekly limits, per-model weekly limits and what used them. */
export function UsageDetails({ rate, loading, onRefresh }: { rate: RateInfo | null; loading: boolean; onRefresh: () => void }) {
  const [tips, setTips] = useState(false);
  return (
    <div className="up">
      <div className="up-head">
        <span className="up-logo">✳</span>
        <div className="up-title">
          <b>Uso de Claude</b>
          <span>{rate ? `Actualizado ${agoText(rate.at)}` : "Sin datos todavía"}</span>
        </div>
        <button className={`up-refresh ${loading ? "spin" : ""}`} onClick={onRefresh} disabled={loading} title="Actualizar">↻</button>
      </div>
      {!rate ? (
        <div className="up-empty">{loading ? "Consultando…" : "Pulsa ↻ para consultar el uso de tu cuenta."}</div>
      ) : (
        <>
          {rate.fiveHour && <LimitCard title="Límite de 5 horas" w={rate.fiveHour} />}
          {rate.sevenDay && <LimitCard title="Límite semanal" w={rate.sevenDay} />}
          {rate.models?.map((m) => <LimitCard key={m.name} title={`Semanal · ${m.name}`} w={m} />)}
          {!!rate.periods?.length && (
            <div className="up-tips">
              <button className="up-tips-toggle" onClick={() => setTips((t) => !t)}>
                <span className={`up-caret ${tips ? "open" : ""}`}>›</span>¿Qué está consumiendo tu uso?
              </button>
              {tips && rate.periods.map((p) => (
                <div key={p.title} className="up-period">
                  <div className="up-period-title">{p.title.replace(/^Last 24h/i, "Últimas 24 h").replace(/^Last 7d/i, "Últimos 7 días").replace(/requests/i, "solicitudes").replace(/sessions/i, "sesiones")}</div>
                  {p.tips.map((t, i) => (
                    <div key={i} className="up-tip"><span className="up-tip-pct">{t.pct}%</span><span>{t.text}</span></div>
                  ))}
                  {p.extra.map((x, i) => <div key={i} className="up-extra">{x}</div>)}
                </div>
              ))}
              {tips && <div className="up-note">Aproximado · solo sesiones de este equipo</div>}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** Floating dropdown anchored to an element; opens above or below depending on `place`. */
export function UsagePopover({ anchor, place, onClose, children }: {
  anchor: HTMLElement; place: "above" | "below"; onClose: () => void; children: React.ReactNode;
}) {
  const el = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<React.CSSProperties>({ visibility: "hidden" });
  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect();
    const w = Math.min(340, window.innerWidth - 16);
    const left = Math.max(8, Math.min(place === "below" ? r.right - w : r.left, window.innerWidth - w - 8));
    setPos(place === "above"
      ? { left, width: w, bottom: window.innerHeight - r.top + 8, maxHeight: r.top - 16 }
      : { left, width: w, top: r.bottom + 8, maxHeight: window.innerHeight - r.bottom - 16 });
  }, [anchor, place]);
  useEffect(() => {
    const down = (e: MouseEvent) => { if (!el.current?.contains(e.target as Node) && !anchor.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("mousedown", down);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("mousedown", down); window.removeEventListener("keydown", key); };
  }, [anchor, onClose]);
  return createPortal(<div ref={el} className={`up-pop ${place}`} style={pos}>{children}</div>, document.body);
}
