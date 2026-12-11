import { useEffect, useRef } from "react";

export type OrbMood = "idle" | "busy" | "happy";

const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * The notes assistant's face: a ring of grainy white static on black (lit from above)
 * with two eyes in the hollow that follow the pointer and blink.
 */
export function AgentOrb({ size, mood = "idle" }: { size: number; mood?: OrbMood }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const eyes = useRef<HTMLDivElement>(null);
  const moodRef = useRef(mood);
  moodRef.current = mood;

  // ── Grain ring ──
  useEffect(() => {
    const c = canvas.current;
    const ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const n = Math.round(size * dpr);
    c.width = c.height = n;
    const img = ctx.createImageData(n, n);
    const half = n / 2;
    // Per-pixel ring density, computed once; only the random draw changes each frame.
    const dens = new Float32Array(n * n);
    const ang = new Float32Array(n * n);
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const dx = (x + 0.5 - half) / half, dy = (y + 0.5 - half) / half;
        const r = Math.hypot(dx, dy);
        const band = Math.exp(-(((r - 0.64) / 0.17) ** 2));
        const hollow = Math.min(1, Math.max(0, (r - 0.42) / 0.14)) ** 1.5;
        const edge = Math.min(1, Math.max(0, (0.96 - r) / 0.2));
        dens[y * n + x] = band * hollow * edge;
        ang[y * n + x] = Math.atan2(dy, dx);
      }
    // Each grain keeps its own threshold, so frames differ only where the light moves or a
    // few grains re-roll: a slow shimmer instead of TV static.
    const seed = new Float32Array(n * n).map(() => Math.random());
    const home = -Math.PI / 2 - 0.35; // brightest a little left of top, like the reference
    let spin = 0; // extra rotation while busy, eased back to 0 when idle
    let raf = 0, last = 0;
    const draw = (t: number) => {
      if (t - last >= 1000 / 30) {
        const dt = Math.min(0.1, (t - last) / 1000);
        last = t;
        const busy = moodRef.current === "busy";
        if (busy) spin += dt * 0.9;
        else spin -= Math.sin(spin) * Math.min(1, dt * 1.5); // settle back toward the resting light
        const light = home + spin + Math.sin(t / 3200) * 0.12; // gentle sway
        const reroll = (busy ? 0.025 : 0.008) * n * n;
        for (let k = 0; k < reroll; k++) seed[(Math.random() * n * n) | 0] = Math.random();
        const d = img.data;
        for (let i = 0; i < n * n; i++) {
          const lit = 0.16 + 0.84 * ((1 + Math.cos(ang[i] - light)) / 2) ** 1.6;
          const on = seed[i] < dens[i] * lit;
          const o = i * 4;
          d[o] = d[o + 1] = d[o + 2] = 240;
          d[o + 3] = on ? 255 : 0;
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
