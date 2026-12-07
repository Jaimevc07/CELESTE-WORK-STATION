import { useEffect, useRef, useState } from "react";
import * as pdfjs from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { PDFDocumentProxy } from "pdfjs-dist";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

const ZOOMS = [0.5, 0.75, 1, 1.25, 1.5, 2, 3];

/** Read-only PDF viewer: lazily renders pages as they scroll into view. */
export default function PdfView({ data, version }: { data: ArrayBuffer; version: number }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [fit, setFit] = useState(true);
  const [page, setPage] = useState(1);
  const [width, setWidth] = useState(800);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    // pdf.js transfers the buffer to the worker, so hand it a copy.
    const task = pdfjs.getDocument({ data: new Uint8Array(data.slice(0)) });
    task.promise.then(
      (d) => !cancelled && setDoc(d),
      (e) => !cancelled && setError(String(e?.message ?? e)),
    );
    return () => { cancelled = true; task.destroy(); };
  }, [data, version]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const pages = el.querySelectorAll<HTMLElement>(".pdf-page");
    const mid = el.scrollTop + el.clientHeight / 3;
    let cur = 1;
    pages.forEach((p, i) => { if (p.offsetTop <= mid) cur = i + 1; });
    setPage(cur);
  };

  const step = (dir: 1 | -1) => {
    const next = dir > 0
      ? ZOOMS.find((z) => z > zoom + 0.01) ?? ZOOMS[ZOOMS.length - 1]
      : [...ZOOMS].reverse().find((z) => z < zoom - 0.01) ?? ZOOMS[0];
    setFit(false);
    setZoom(next);
  };

  if (error) return <div className="doc-empty">No se pudo abrir el PDF: {error}</div>;

  return (
    <div className="doc-body">
      <div className="doc-toolbar">
        <span className="doc-tb-info">{doc ? `Página ${page} de ${doc.numPages}` : "Cargando…"}</span>
        <span className="spacer" />
        <button className="doc-btn" onClick={() => step(-1)} title="Alejar">−</button>
        <span className="doc-tb-info mono">{fit ? "Ajustar" : `${Math.round(zoom * 100)}%`}</span>
        <button className="doc-btn" onClick={() => step(1)} title="Acercar">+</button>
        <button className={"doc-btn" + (fit ? " on" : "")} onClick={() => setFit(true)} title="Ajustar al ancho">↔</button>
      </div>
      <div className="pdf-scroll" ref={scroller} onScroll={onScroll}>
        {doc && Array.from({ length: doc.numPages }, (_, i) => (
          <PdfPage key={`${version}-${i}`} doc={doc} n={i + 1} zoom={zoom} fit={fit} width={width} onFitScale={fit && i === 0 ? setZoom : undefined} root={scroller} />
        ))}
      </div>
    </div>
  );
}

function PdfPage({ doc, n, zoom, fit, width, onFitScale, root }: {
  doc: PDFDocumentProxy; n: number; zoom: number; fit: boolean; width: number;
  onFitScale?: (z: number) => void; root: React.RefObject<HTMLDivElement | null>;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(n <= 2);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [fail, setFail] = useState<string | null>(null);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setVisible(true), { root: root.current, rootMargin: "600px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, [root]);

  useEffect(() => {
    let cancelled = false;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    doc.getPage(n).then((p) => {
      if (cancelled) return;
      const base = p.getViewport({ scale: 1 });
      const scale = fit ? Math.max(0.2, (width - 48) / base.width) : zoom;
      if (onFitScale) onFitScale(scale);
      const vp = p.getViewport({ scale });
      setSize({ w: vp.width, h: vp.height });
      if (!visible || !canvas.current) return;
      const dpr = window.devicePixelRatio || 1;
      const c = canvas.current;
      c.width = Math.floor(vp.width * dpr);
      c.height = Math.floor(vp.height * dpr);
      const ctx = c.getContext("2d")!;
      task = p.render({ canvas: c, canvasContext: ctx, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      task.promise.catch(() => {});
    }).catch((e) => { if (!cancelled) setFail(String(e?.message ?? e)); });
    return () => { cancelled = true; task?.cancel(); };
  }, [doc, n, zoom, fit, width, visible]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="pdf-page" ref={box} style={size ? { width: size.w, height: size.h } : { width: Math.min(800, width - 48), height: 1000 }}>
      {fail ? <div className="pdf-fail">No se pudo mostrar la página {n}: {fail}</div> : <canvas ref={canvas} style={size ? { width: size.w, height: size.h } : undefined} />}
    </div>
  );
}
