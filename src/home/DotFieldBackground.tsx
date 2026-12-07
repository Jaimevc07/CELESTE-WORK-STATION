import { useEffect, useRef } from "react";

const CELL_W = 8; // px between dots in a row
const CELL_H = 10; // px between rows
const FPS = 30;

/** Smoothstep-ish ease between 0 and 1. */
const ease = (x: number) => x * x * (3 - 2 * x);

/** Cheap deterministic hash per cell (stable raggedness on the edges). */
const hash = (x: number, y: number) => {
  const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return h - Math.floor(h);
};

/**
 * Light-theme home backdrop: a black dot-matrix (rows of dots and dashes on white).
 * Two masses enter from the left and right edges, keep the center clear for the content,
 * and slowly morph: they stretch toward each other as if reaching, then melt into wide cloud bands.
 */
export function DotFieldBackground() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = canvas.current!;
    const ctx = cv.getContext("2d")!;
    let cols = 0, rows = 0, W = 0, H = 0;
    let raf = 0, last = 0, alive = true;
    const mouse = { x: -1e4, y: -1e4 };
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      W = cv.clientWidth; H = cv.clientHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cols = Math.ceil(W / CELL_W) + 1;
      rows = Math.ceil(H / CELL_H) + 1;
    };

    /**
     * Density field in normalized coords (x 0..1, y 0..1, aspect-corrected via ax).
     * Each side is a set of stretched blobs; `m` blends "reach" (long arm + fingertip toward
     * the center) with "cloud" (flat, wide, layered bands).
     */
    const field = (x: number, y: number, t: number, m: number) => {
      let v = 0;
      for (const side of [-1, 1]) {
        // mirror so both sides share one description: u = distance from that side's edge
        const u = side < 0 ? x : 1 - x;
        const ph = side < 0 ? 0 : 1.7;
        const wob = (k: number) => Math.sin(t * (0.35 + k * 0.07) + ph + k * 1.3);
        // Arm: an elongated body reaching toward the center, its tip tilting down a bit.
        const reach = 0.3 + 0.08 * m + 0.015 * wob(1);
        const armY = 0.5 + 0.03 * wob(2) + (u / reach) * 0.06 * (1 - m);
        const blobs: [number, number, number, number][] = [
          // [cu, cy, rx, ry]
          [0.04, 0.47 + 0.02 * wob(3), 0.17, 0.15 - 0.05 * m],
          [reach * 0.6, armY - 0.02, 0.16 + 0.04 * (1 - m), 0.06 + 0.04 * m],
          [reach, armY + 0.035 * (1 - m), 0.06 + 0.06 * m, 0.05 + 0.03 * m],
          // fingertip / lower lobe
          [reach * 0.82, armY + 0.11 * (1 - m) + 0.03 * wob(4), 0.07 + 0.08 * m, 0.045 + 0.02 * m],
          // cloud layers appear as m → 1
          [0.18 + 0.03 * wob(5), 0.37 + 0.02 * wob(6), 0.24 * m + 0.01, 0.05 * m + 0.001],
          [0.22 + 0.03 * wob(7), 0.62 + 0.02 * wob(8), 0.26 * m + 0.01, 0.06 * m + 0.001],
        ];
        for (const [cu, cy, rx, ry] of blobs) {
          const dx = (u - cu) / rx, dy = (y - cy) / ry;
          v += Math.exp(-(dx * dx + dy * dy));
        }
      }
      return v;
    };

    const draw = (now: number) => {
      if (!alive) return;
      raf = requestAnimationFrame(draw);
      if (now - last < 1000 / FPS) return;
      last = now;
      const t = reduce ? 0 : now / 1000;
      ctx.clearRect(0, 0, W, H);
      // reach ⇄ cloud, ~24 s per cycle, lingering at both ends
      const m = ease(0.5 - 0.5 * Math.cos(t * 0.26));
      const drift = t * 6; // rows slide sideways a little, like a scan

      ctx.fillStyle = "#14151c";
      for (let r = 0; r < rows; r++) {
        const y = r * CELL_H + CELL_H / 2;
        const ny = y / H;
        const rowShift = ((r % 2) * CELL_W) / 2;
        for (let c = 0; c < cols; c++) {
          const x = c * CELL_W + rowShift;
          const nx = x / W;
          // fade out toward the center column so text stays clean
          const centerFade = Math.min(1, Math.abs(nx - 0.5) / 0.16);
          if (centerFade <= 0.02) continue;
          let v = (field(nx, ny, t, m) - 0.5) * 1.05;
          // ragged edges + slow shimmer
          // halftone texture: some rows/cells thin out, others swell, so the mass never looks solid
          v *= 0.72 + 0.28 * Math.sin(c * 0.23 + r * 1.7 + drift * 0.15) * Math.cos(r * 0.6 - t * 0.4);
          v += (hash(c, r) - 0.5) * 0.34;
          // pointer: dots swell around the cursor
          const ddx = x - mouse.x, ddy = y - mouse.y;
          const d2 = ddx * ddx + ddy * ddy;
          if (d2 < 120 * 120) v += (1 - Math.sqrt(d2) / 120) * 0.35;
          v *= centerFade;
          if (v < 0.05) continue;
          if (v < 0.24) {
            // faint dash
            ctx.globalAlpha = 0.35 + v;
            ctx.fillRect(x - 2, y - 0.75, 4, 1.5);
          } else {
            const rad = Math.min(2.7, 0.8 + v * 2.1);
            ctx.globalAlpha = Math.min(1, 0.6 + v * 0.5);
            ctx.beginPath();
            ctx.arc(x, y, rad, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.globalAlpha = 1;
    };

    const onMove = (e: MouseEvent) => {
      const r = cv.getBoundingClientRect();
      mouse.x = e.clientX - r.left; mouse.y = e.clientY - r.top;
    };
    const onLeave = () => { mouse.x = mouse.y = -1e4; };
    const onVis = () => {
      if (document.hidden) cancelAnimationFrame(raf);
      else raf = requestAnimationFrame(draw);
    };

    resize();
    raf = requestAnimationFrame(draw);
    const ro = new ResizeObserver(resize);
    ro.observe(cv);
    window.addEventListener("mousemove", onMove);
    document.addEventListener("mouseleave", onLeave);
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseleave", onLeave);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, []);

  return <canvas ref={canvas} className="dot-bg" aria-hidden />;
}
