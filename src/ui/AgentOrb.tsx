import { useEffect, useRef } from "react";

export type OrbMood = "idle" | "busy" | "happy";

const reduced = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * The notes assistant's face: a thin ring of white grain orbiting on a black disc (lit from above)
 * with two eyes in the hollow that follow the pointer and blink.
 */
export function AgentOrb({ size, mood = "idle", eyes: showEyes = true }: { size: number; mood?: OrbMood; eyes?: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const eyes = useRef<HTMLDivElement>(null);
  const moodRef = useRef(mood);
  moodRef.current = mood;

  // ── Grain ring, face-on, its grains orbiting like Saturn's ring ──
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
    // Grains on a thin ring around the eyes. Each keeps its angle, radius and seed.
    const count = Math.round(n * n * (size < 40 ? 0.45 : 0.26)); // small orbs need more grain to read
    const th = new Float32Array(count), rad = new Float32Array(count), sd = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      th[i] = Math.random() * Math.PI * 2;
      rad[i] = 0.82 + gauss() * 0.09;
      sd[i] = Math.random();
    }
    const light = -Math.PI / 2 - 0.35; // brightest a little left of top
    let orbit = 0, last = 0, raf = 0;
    const draw = (t: number) => {
      if (t - last >= 1000 / 30) {
        const dt = last ? Math.min(0.1, (t - last) / 1000) : 0;
        last = t;
        orbit += dt * (moodRef.current === "busy" ? 0.3 : 0.07);
        const d = img.data;
        d.fill(0);
        for (let i = 0; i < count; i++) {
          const a = th[i] + orbit;
          const px = Math.cos(a) * rad[i], py = Math.sin(a) * rad[i];
          // Light is fixed on screen: the top is only slightly denser than the bottom.
          const lit = 0.8 + 0.2 * ((1 + Math.cos(a - light)) / 2);
          if (sd[i] > lit) continue;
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
      {showEyes && (
        <span className="orb-eyes" ref={eyes}>
          <i /><i />
        </span>
      )}
    </span>
  );
}
