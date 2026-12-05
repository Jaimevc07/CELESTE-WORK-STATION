import { useEffect, useRef } from "react";

/** Characters from faint to dense. */
const RAMP = " .·:;+=*xX#%@";
const COLS = 34;
const ROWS = 19; // cells are ~1.8× taller than wide at this font, so fewer rows keeps it round
const FPS = 24;

/** Points on a unit sphere, with extra density near the poles (the bright caps of the logo). */
function makePoints(): [number, number, number][] {
  const pts: [number, number, number][] = [];
  const rnd = (seed => () => ((seed = (seed * 16807) % 2147483647) / 2147483647))(42);
  const on = (y: number) => {
    const t = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    pts.push([r * Math.cos(t), y, r * Math.sin(t)]);
  };
  for (let i = 0; i < 380; i++) on(rnd() * 2 - 1);
  for (let i = 0; i < 640; i++) on((0.82 + rnd() * 0.17) * (rnd() < 0.5 ? 1 : -1));
  return pts;
}

/** Rotating particle sphere drawn with ASCII characters (replaces the static chat logo). */
export function AsciiSphere({ className = "" }: { className?: string }) {
  const pre = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const pts = makePoints();
    const grid = new Float32Array(COLS * ROWS);
    const tilt = 0.32, ct = Math.cos(tilt), st = Math.sin(tilt);
    let raf = 0, last = 0;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 1000 / FPS || document.hidden) return;
      last = now;
      const a = now / 1000 * 0.45; // rotation speed (rad/s)
      const ca = Math.cos(a), sa = Math.sin(a);
      grid.fill(0);
      for (const [x, y, z] of pts) {
        // spin around the vertical axis, then tilt toward the viewer
        const x1 = x * ca + z * sa, z1 = -x * sa + z * ca;
        const y2 = y * ct - z1 * st, z2 = y * st + z1 * ct;
        const cx = Math.round((x1 * 0.92 + 1) / 2 * (COLS - 1));
        const cy = Math.round((-y2 * 0.92 + 1) / 2 * (ROWS - 1));
        // front particles count more than the ones behind
        grid[cy * COLS + cx] += 0.15 + 0.85 * ((z2 + 1) / 2) ** 2;
      }
      let out = "";
      const n = RAMP.length - 1;
      for (let r = 0; r < ROWS; r++) {
        for (let c = 0; c < COLS; c++) {
          const v = grid[r * COLS + c];
          // faint lone particles behind the sphere drop out, so the center stays airy
          let k = v < 0.3 ? 0 : Math.min(n, Math.ceil(Math.sqrt(v) * 1.7));
          if (k > 0 && Math.random() < 0.02) k = Math.max(1, k - 2); // twinkle
          out += RAMP[k];
        }
        out += "\n";
      }
      if (pre.current) pre.current.textContent = out;
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  return <pre ref={pre} className={`ascii-sphere ${className}`} aria-hidden />;
}
