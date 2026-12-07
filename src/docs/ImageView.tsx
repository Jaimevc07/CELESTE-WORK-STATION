import { useEffect, useRef, useState } from "react";

const MIME: Record<string, string> = {
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp",
  bmp: "image/bmp", svg: "image/svg+xml", ico: "image/x-icon", avif: "image/avif",
};
const ZOOMS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 8];

/** Image viewer: fit to the pane, zoom steps, 100%, checkerboard behind transparency. */
export default function ImageView({ data, version, path }: { data: ArrayBuffer; version: number; path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [fit, setFit] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [box, setBox] = useState({ w: 800, h: 600 });
  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const ext = path.toLowerCase().split(".").pop() ?? "";
    const u = URL.createObjectURL(new Blob([data], { type: MIME[ext] ?? "application/octet-stream" }));
    setUrl(u);
    setSize(null);
    return () => URL.revokeObjectURL(u);
  }, [data, version, path]);

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // "Fit" never enlarges small images beyond 100%.
  const fitScale = size ? Math.min(1, (box.w - 48) / size.w, (box.h - 48) / size.h) : 1;
  const scale = fit ? fitScale : zoom;
  const step = (dir: 1 | -1) => {
    const next = dir > 0 ? ZOOMS.find((z) => z > scale + 0.001) ?? ZOOMS[ZOOMS.length - 1] : [...ZOOMS].reverse().find((z) => z < scale - 0.001) ?? ZOOMS[0];
    setFit(false);
    setZoom(next);
  };

  return (
    <div className="doc-body">
      <div className="doc-toolbar">
        <span className="doc-tb-info">{size ? `${size.w} × ${size.h} px · ${(data.byteLength / 1024).toFixed(data.byteLength > 102400 ? 0 : 1)} KB` : "Cargando…"}</span>
        <span className="spacer" />
        <button className="doc-btn" onClick={() => step(-1)} title="Alejar">−</button>
        <span className="doc-tb-info mono">{Math.round(scale * 100)}%</span>
        <button className="doc-btn" onClick={() => step(1)} title="Acercar">+</button>
        <button className={"doc-btn" + (!fit && zoom === 1 ? " on" : "")} onClick={() => { setFit(false); setZoom(1); }} title="Tamaño real">1:1</button>
        <button className={"doc-btn" + (fit ? " on" : "")} onClick={() => setFit(true)} title="Ajustar a la ventana">↔</button>
      </div>
      <div
        className="img-stage"
        ref={stage}
        onWheel={(e) => { if (e.ctrlKey) { e.preventDefault(); step(e.deltaY < 0 ? 1 : -1); } }}
        onDoubleClick={() => (fit ? (setFit(false), setZoom(1)) : setFit(true))}
      >
        {url && (
          <img
            src={url}
            alt=""
            draggable={false}
            className="img-view"
            onLoad={(e) => setSize({ w: e.currentTarget.naturalWidth || 300, h: e.currentTarget.naturalHeight || 150 })}
            style={size ? { width: size.w * scale, height: size.h * scale } : { visibility: "hidden" }}
          />
        )}
      </div>
    </div>
  );
}
