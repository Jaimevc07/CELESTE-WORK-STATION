import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { api, baseName, dirName, normPath, relativeTo } from "../lib/api";
import { useWorkspace } from "../workspace/ctx";

const PdfView = lazy(() => import("./PdfView"));
const XlsxView = lazy(() => import("./XlsxView"));
const DocxView = lazy(() => import("./DocxView"));
const ImageView = lazy(() => import("./ImageView"));

export type DocKind = "pdf" | "xlsx" | "docx" | "image";

export function docKind(path: string): DocKind | null {
  const ext = path.toLowerCase().split(".").pop();
  if (ext === "pdf") return "pdf";
  if (ext === "xlsx" || ext === "xlsm") return "xlsx";
  if (ext === "docx") return "docx";
  if (ext && ["png", "jpg", "jpeg", "gif", "webp", "bmp", "svg", "ico", "avif"].includes(ext)) return "image";
  return null;
}

/** What every editable document view receives. */
export interface DocEditProps {
  data: ArrayBuffer;
  version: number;
  path: string;
  /** Writes bytes to `target` (defaults to the open file). */
  save: (bytes: ArrayBuffer | Uint8Array, target?: string) => Promise<void>;
  setDirty: (d: boolean) => void;
  dirty: boolean;
}

const LABEL: Record<DocKind, string> = { pdf: "PDF", xlsx: "Excel", docx: "Word", image: "Imagen" };

export function DocumentView({ path, root, onError }: { path: string; root: string; onError: (m: string) => void }) {
  const ws = useWorkspace();
  const kind = docKind(path)!;
  const [data, setData] = useState<ArrayBuffer | null>(null);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const savedAt = useRef(0);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;

  const load = useCallback(() => {
    api.readBytes(path).then(
      (b) => { setData(b); setVersion((v) => v + 1); setError(null); setDirty(false); },
      (e) => setError(String(e)),
    );
  }, [path]);

  useEffect(load, [load]);

  // Reload when the file changes on disk (e.g. Claude edited it), unless we
  // have unsaved edits or the change is our own save.
  const touched = ws?.changedDirs.has(normPath(dirName(path))) ?? false;
  const fsv = touched ? ws!.fsVersion : 0;
  useEffect(() => {
    if (!fsv || dirtyRef.current || Date.now() - savedAt.current < 2500) return;
    load();
  }, [fsv, load]);

  // Warn before the window closes with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const save = useCallback(async (bytes: ArrayBuffer | Uint8Array, target?: string) => {
    savedAt.current = Date.now();
    try {
      await api.writeBytes(target ?? path, bytes);
      if (!target || target === path) setDirty(false);
      ws?.toast(`Guardado ${baseName(target ?? path)}`);
    } catch (e) {
      onError(String(e));
      throw e;
    }
  }, [path, ws, onError]);

  const rel = relativeTo(root, path) ?? path;
  const parts = rel.split(/[\\/]/);

  return (
    <div className="doc-view">
      <div className="crumbs">
        {parts.map((p, i) => (
          <span key={i} className={i === parts.length - 1 ? "leaf" : ""}>
            {i > 0 && <span className="crumb-sep">›</span>}
            {p}
          </span>
        ))}
        <span className={`doc-kind k-${kind}`}>{LABEL[kind]}</span>
        {dirty && <span className="doc-dirty" title="Cambios sin guardar">●</span>}
        <span className="spacer" />
        {ws?.askAbout && (
          <button className="doc-ask" onClick={() => ws.askAbout!(path)} title="Abrir el chat al lado y preguntarle a Claude sobre este documento">
            <span className="doc-ask-ico">✳</span>Preguntar a Claude
          </button>
        )}
      </div>
      {error ? (
        <div className="doc-empty">No se pudo leer el archivo: {error}</div>
      ) : !data ? (
        <div className="doc-empty">Cargando…</div>
      ) : (
        <Suspense fallback={<div className="doc-empty">Cargando visor…</div>}>
          {kind === "pdf" && <PdfView data={data} version={version} />}
          {kind === "image" && <ImageView data={data} version={version} path={path} />}
          {kind === "xlsx" && <XlsxView data={data} version={version} path={path} save={save} dirty={dirty} setDirty={setDirty} />}
          {kind === "docx" && <DocxView data={data} version={version} path={path} save={save} dirty={dirty} setDirty={setDirty} />}
        </Suspense>
      )}
    </div>
  );
}
