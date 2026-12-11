import { useEffect, useRef } from "react";

export type OrbMood = "idle" | "busy" | "happy";

const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * The notes assistant's face: a thin, tilted ring of white grain orbiting on a black disc (lit from above)
 * with two eyes in the hollow that follow the pointer and blink.
 */
export function AgentOrb({ size, mood = "idle" }: { size: number; mood?: OrbMood }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const eyes = useRef<HTMLDivElement>(null);
  const moodRef = useRef(mood);
  moodRef.current = mood;

  // ── Grain ring, tilted like Saturn's and orbiting ──
  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const n = Math.round(size * dpr);
    c.width = c.height = n;
    const img = ctx.createImageData(n, n);
    const half = n / 2;
    const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
    // Grains on a thin ring (radius ~0.74 of the disc). Each keeps its angle, offset and seed.
    const count = Math.round(n * n * 0.14);
    const th = new Float32Array(count), rad = new Float32Array(count), hz = new Float32Array(count), sd = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      th[i] = Math.random() * Math.PI * 2;
      rad[i] = 0.72 + gauss() * 0.08;
      hz[i] = gauss() * 0.025;
      sd[i] = Math.random();
    }
    const roll = -0.3; // Saturn-like tilt of the whole ring
    const light = -Math.PI / 2 - 0.35; // brightest a little left of top
    let orbit = 0, last = 0, raf = 0;
    const draw = (t: number) => {
      if (t - last >= 1000 / 30) {
        const dt = last ? Math.min(0.1, (t - last) / 1000) : 0;
        last = t;
        orbit += dt * (moodRef.current === "busy" ? 0.9 : 0.25);
        const tilt = 0.6 + Math.sin(t / 4200) * 0.05; // ellipse ratio, breathing slowly
        const sinT = Math.sqrt(1 - tilt * tilt);
        const cr = Math.cos(roll), sr = Math.sin(roll);
        const d = img.data;
        d.fill(0);
        for (let i = 0; i < count; i++) {
          const a = th[i] + orbit;
          const x = Math.cos(a) * rad[i], y0 = Math.sin(a) * rad[i];
          const y = y0 * tilt - hz[i] * sinT;
          const front = y0 > 0; // lower half of the ellipse faces the viewer
          const px = x * cr - y * sr, py = x * sr + y * cr;
          const lit = 0.22 + 0.78 * ((1 + Math.cos(Math.atan2(py, px) - light)) / 2) ** 1.5;
          if (sd[i] > lit * (front ? 1 : 0.6)) continue;
          const X = (half + px * half) | 0, Y = (half + py * half) | 0;
          if (X < 0 || Y < 0 || X >= n || Y >= n) continue;
          const o = (Y * n + X) * 4;
          d[o] = d[o + 1] = d[o + 2] = 240;
          d[o + 3] = 255;
        }
        ctx.putImageData(img, 0, 0);
      }
      if (!reduced() && !document.hidden) raf = requestAnimationFrame(draw);
      else raf = 0;
    };
    raf = requestAnimationFrame(draw);
    const wake = () => { if (!raf && !document.hidden && !reduced()) raf = requestAnimationFrame(draw); };
    document.addEventListener("visibilitychange", wake);
    return () => { cancelAnimationFrame(raf); document.removeEventListener("visibilitychange", wake); };
  }, [size]);

  // ── Eyes follow the pointer ──
  useEffect(() => {
    const el = eyes.current;
    if (!el || reduced()) return;
    const max = size * 0.06;
    const move = (e: PointerEvent) => {
      if (moodRef.current !== "idle") return;
      const b = el.getBoundingClientRect();
      const dx = e.clientX - (b.left + b.width / 2), dy = e.clientY - (b.top + b.height / 2);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 180);
      el.style.transform = `translate(${(dx / d) * max * k}px, ${(dy / d) * max * k}px)`;
    };
    window.addEventListener("pointermove", move);
    return () => window.removeEventListener("pointermove", move);
  }, [size]);
  useEffect(() => {
    if (mood !== "idle" && eyes.current) eyes.current.style.transform = "";
  }, [mood]);

  // ── Blink every few seconds ──
  useEffect(() => {
    const el = eyes.current;
    if (!el || reduced()) return;
    let t: number;
    const loop = () => {
      t = window.setTimeout(() => {
        el.classList.add("blink");
        window.setTimeout(() => el.classList.remove("blink"), 140);
        loop();
      }, 2600 + Math.random() * 3800);
    };
    loop();
    return () => clearTimeout(t);
  }, []);

  return (
    <span className={`orb orb-${mood}`} style={{ width: size, height: size, "--orb": `${size}px` } as React.CSSProperties} aria-hidden>
      <canvas ref={canvas} style={{ width: size, height: size }} />
      <span className="orb-eyes" ref={eyes}>
        <i /><i />
      </span>
    </span>
  );
}
