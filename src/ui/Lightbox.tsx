import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

const MIN = 0.1, MAX = 20;

/**
 * Full-window image preview. Wheel zooms toward the cursor, drag pans, double-click
 * toggles between fit and 2×, Esc or a click on the backdrop closes.
 */
export function Lightbox({ src, name, onClose }: { src: string; name?: string; onClose: () => void }) {
  const stage = useRef<HTMLDivElement>(null);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [box, setBox] = useState({ w: 800, h: 600 });
  // View: scale and offset of the image center from the stage center (px).
  const [v, setV] = useState({ s: 1, x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null);

  const fitScale = nat ? Math.min(1, (box.w - 48) / nat.w, (box.h - 48) / nat.h) : 1;
  const fit = () => setV({ s: fitScale, x: 0, y: 0 });

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") { e.stopPropagation(); onClose(); }
      else if (e.key === "+" || e.key === "=") zoomBy(1.25);
      else if (e.key === "-") zoomBy(1 / 1.25);
      else if (e.key === "0") fit();
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  });

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Start fitted once the size is known.
  useEffect(() => { if (nat) fit(); }, [nat]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Zoom by factor k keeping the point (px, py) — relative to the stage center — still. */
  const zoomBy = (k: number, px = 0, py = 0) =>
    setV((o) => {
      const s = Math.min(MAX, Math.max(MIN, o.s * k));
      const r = s / o.s;
      return { s, x: px - (px - o.x) * r, y: py - (py - o.y) * r };
    });

  const center = (e: { clientX: number; clientY: number }) => {
    const r = stage.current!.getBoundingClientRect();
    return [e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2] as const;
  };

  // Native listener: React's onWheel is passive and can't preventDefault.
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const w = (e: WheelEvent) => {
      e.preventDefault();
      const [px, py] = center(e);
      zoomBy(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), px, py);
    };
    el.addEventListener("wheel", w, { passive: false });
    return () => el.removeEventListener("wheel", w);
  }, []);

  const pct = Math.round(v.s * 100);

  return createPortal(
    <div className="lightbox" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="lb-bar">
        {name && <span className="lb-name">{name}</span>}
        {nat && <span className="lb-dim">{nat.w} × {nat.h}</span>}
        <span className="spacer" />
        <button onClick={() => zoomBy(1 / 1.25)} title="Alejar (−)">−</button>
        <button className="lb-pct" onClick={() => setV({ s: 1, x: 0, y: 0 })} title="Tamaño real">{pct}%</button>
        <button onClick={() => zoomBy(1.25)} title="Acercar (+)">+</button>
        <button onClick={fit} title="Ajustar (0)">Ajustar</button>
        <button onClick={onClose} title="Cerrar (Esc)">×</button>
      </div>
      <div
        ref={stage}
        className="lb-stage"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          drag.current = { x: e.clientX, y: e.clientY, vx: v.x, vy: v.y, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x, dy = e.clientY - d.y;
          if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
          if (d.moved) setV((o) => ({ ...o, x: d.vx + dx, y: d.vy + dy }));
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          drag.current = null;
          // A plain click on the empty backdrop closes.
          if (d && !d.moved && e.target === e.currentTarget) onClose();
        }}
        onDoubleClick={(e) => {
          const [px, py] = center(e);
          if (v.s > fitScale * 1.05) fit();
          else zoomBy(Math.max(2, 2 / v.s) , px, py);
        }}
      >
        <img
          src={src}
          alt={name ?? ""}
          draggable={false}
          onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth || 300, h: e.currentTarget.naturalHeight || 200 })}
          style={nat ? {
            width: nat.w, height: nat.h,
            transform: `translate(-50%, -50%) translate(${v.x}px, ${v.y}px) scale(${v.s})`,
            imageRendering: v.s > 2 ? "pixelated" : "auto",
          } : { visibility: "hidden" }}
        />
      </div>
      <div className="lb-hint">Rueda para acercar · arrastra para mover · doble clic para alternar</div>
    </div>,
    document.body,
  );
}
