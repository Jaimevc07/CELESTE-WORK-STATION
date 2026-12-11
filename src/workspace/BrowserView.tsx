import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api } from "../lib/api";
import { useWorkspace } from "./ctx";

/** Viewport presets for previewing designs. */
const DEVICES = [
  { id: "fit", label: "Adaptable", w: 0, h: 0 },
  { id: "mobile", label: "Móvil", w: 390, h: 844 },
  { id: "tablet", label: "Tablet", w: 820, h: 1180 },
  { id: "laptop", label: "Portátil", w: 1366, h: 768 },
  { id: "desktop", label: "Escritorio", w: 1920, h: 1080 },
] as const;
type DeviceId = (typeof DEVICES)[number]["id"];

const DEV_PORTS = [5173, 3000, 8080, 4200, 8000];

const previewPorts = new Map<string, number>();
/** Port of the local server that serves the project folder (started on first use). */
export async function previewPort(root: string) {
  let p = previewPorts.get(root);
  if (!p) { p = await api.previewServe(root); previewPorts.set(root, p); }
  return p;
}
/** URL of a project file on the local preview server. */
export async function previewUrlFor(root: string, path: string) {
  const port = await previewPort(root);
  const norm = (s: string) => s.replace(/\\/g, "/").replace(/\/+$/, "");
  const r = norm(root), f = norm(path);
  const rel = f.toLowerCase().startsWith(r.toLowerCase() + "/") ? f.slice(r.length + 1) : f === r ? "" : null;
  if (rel === null) throw new Error("El archivo no está dentro del proyecto");
  return `http://127.0.0.1:${port}/` + rel.split("/").map(encodeURIComponent).join("/");
}
const isPreview = (url: string) => [...previewPorts.values()].some((p) => url.startsWith(`http://127.0.0.1:${p}/`));

/** Short label for a browser tab. */
export function browserLabel(url: string) {
  if (!url) return "Navegador";
  try {
    const u = new URL(url);
    if (isPreview(url)) return decodeURIComponent(u.pathname.split("/").filter(Boolean).pop() || "Vista previa");
    return u.host + (u.pathname.length > 1 ? u.pathname : "");
  } catch { return url; }
}

/** Turns what the user typed into a URL: full URLs, localhost:port, domains or project paths. */
async function resolveInput(raw: string, root: string): Promise<string> {
  const s = raw.trim();
  if (!s) return "";
  if (/^(https?|file|about|data):/i.test(s)) return s;
  if (/^\d{2,5}$/.test(s)) return `http://localhost:${s}/`;
  if (/^(localhost|127\.\d+\.\d+\.\d+|0\.0\.0\.0|\[::1\]|\d+\.\d+\.\d+\.\d+)(:\d+)?(\/|$)/i.test(s)) return "http://" + s;
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(s) && !/\.(html?|svg|css|js|png|jpe?g|gif|webp|md|txt|json)$/i.test(s.split(/[?#]/)[0]))
    return "https://" + s;
  // Anything else is a path inside the project.
  const port = await previewPort(root);
  return `http://127.0.0.1:${port}/` + s.replace(/\\/g, "/").replace(/^\/+/, "");
}

export function BrowserView({ url, onNavigate }: { url: string; onNavigate: (url: string) => void }) {
  const ws = useWorkspace();
  const root = ws?.root ?? "";
  const [input, setInput] = useState(url);
  const [hist, setHist] = useState<{ list: string[]; i: number }>(() => ({ list: url ? [url] : [], i: url ? 0 : -1 }));
  const [nonce, setNonce] = useState(0);
  const [loading, setLoading] = useState(!!url);
  const [device, setDevice] = useState<DeviceId>("fit");
  const [rotated, setRotated] = useState(false);
  const [live, setLive] = useState(true);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const stageRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const current = hist.i >= 0 ? hist.list[hist.i] : "";

  // External change of the tab's URL (e.g. "previsualizar" on another file).
  useEffect(() => {
    if (url && url !== current) go(url, false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);
  useEffect(() => { if (!url) inputRef.current?.focus(); }, []);

  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Live reload: project files changed and we're showing them from the local server.
  const fsVersion = ws?.fsVersion ?? 0;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (!live || !current || !isPreview(current)) return;
    const t = setTimeout(() => setNonce((n) => n + 1), 250);
    return () => clearTimeout(t);
  }, [fsVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  function go(u: string, report = true) {
    setInput(u);
    setLoading(true);
    setHist((h) => {
      const list = [...h.list.slice(0, h.i + 1), u];
      return { list, i: list.length - 1 };
    });
    setNonce((n) => n + 1);
    if (report) onNavigate(u);
  }
  const submit = async (raw: string) => {
    try {
      const u = await resolveInput(raw, root);
      if (u) go(u);
    } catch (e) {
      ws?.toast(String(e), "error");
    }
  };
  const step = (d: -1 | 1) => {
    const i = hist.i + d;
    if (i < 0 || i >= hist.list.length) return;
    const u = hist.list[i];
    setHist({ ...hist, i });
    setInput(u);
    setLoading(true);
    setNonce((n) => n + 1);
    onNavigate(u);
  };
  const reload = () => { if (current) { setLoading(true); setNonce((n) => n + 1); } };

  const dev = DEVICES.find((d) => d.id === device)!;
  const fw = dev.w ? (rotated ? dev.h : dev.w) : 0;
  const fh = dev.h ? (rotated ? dev.w : dev.h) : 0;
  const pad = 32;
  const scale = fw ? Math.min(1, (box.w - pad) / fw, (box.h - pad) / fh) : 1;

  return (
    <div className="browser">
      <div className="br-bar">
        <button className="br-btn" disabled={hist.i <= 0} onClick={() => step(-1)} title="Atrás">‹</button>
        <button className="br-btn" disabled={hist.i >= hist.list.length - 1} onClick={() => step(1)} title="Adelante">›</button>
        <button className={`br-btn ${loading ? "spin" : ""}`} disabled={!current} onClick={reload} title="Recargar">↻</button>
        <form className="br-url" onSubmit={(e) => { e.preventDefault(); submit(input); }}>
          <span className="br-lock">{current && isPreview(current) ? "📁" : current.startsWith("https:") ? "🔒" : "◌"}</span>
          <input
            ref={inputRef}
            value={input}
            spellCheck={false}
            placeholder="URL, puerto (5173), localhost:3000 o ruta del proyecto (index.html)"
            onChange={(e) => setInput(e.target.value)}
            onFocus={(e) => e.target.select()}
            onKeyDown={(e) => { if (e.key === "Escape") { setInput(current); e.currentTarget.blur(); } }}
          />
        </form>
        <select className="br-device" value={device} onChange={(e) => setDevice(e.target.value as DeviceId)} title="Tamaño de pantalla">
          {DEVICES.map((d) => <option key={d.id} value={d.id}>{d.label}{d.w ? ` · ${d.w}×${d.h}` : ""}</option>)}
        </select>
        {fw > 0 && <button className="br-btn" onClick={() => setRotated((r) => !r)} title="Girar">⟲</button>}
        {current && isPreview(current) && (
          <button className={`br-btn br-live ${live ? "on" : ""}`} onClick={() => setLive((l) => !l)} title="Recargar al guardar archivos del proyecto">
            ● Vivo
          </button>
        )}
        <button className="br-btn" disabled={!current} onClick={() => openUrl(current)} title="Abrir en el navegador del sistema">↗</button>
      </div>
      <div className={`br-stage ${fw ? "device" : ""}`} ref={stageRef}>
        {current ? (
          <div
            className="br-frame-wrap"
            style={fw ? { width: fw * scale, height: fh * scale } : undefined}
          >
            {fw > 0 && <div className="br-size">{fw}×{fh}{scale < 1 ? ` · ${Math.round(scale * 100)}%` : ""}</div>}
            <iframe
              key={nonce}
              src={current}
              title="Navegador"
              allow="clipboard-read; clipboard-write; fullscreen; geolocation; camera; microphone"
              onLoad={() => setLoading(false)}
              style={fw ? { width: fw, height: fh, transform: `scale(${scale})`, transformOrigin: "0 0" } : undefined}
            />
          </div>
        ) : (
          <div className="br-start">
            <h3>Navegador interno</h3>
            <p className="muted">Previsualiza el proyecto o tu servidor de desarrollo sin salir de Celeste.</p>
            <div className="br-quick">
              <button onClick={() => submit("index.html")}>📁 index.html del proyecto</button>
              {DEV_PORTS.map((p) => <button key={p} onClick={() => submit(String(p))}>localhost:{p}</button>)}
            </div>
            <p className="muted small">
              Los archivos del proyecto se sirven en local y se recargan solos al guardar. Algunas webs externas
              (Google, GitHub…) no permiten mostrarse dentro de otra app: ábrelas con ↗.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
