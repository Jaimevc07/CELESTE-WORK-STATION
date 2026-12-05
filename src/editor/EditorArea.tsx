import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { monaco, EDITOR_OPTIONS, viewLanguage } from "./monaco";
import { getFile, isDirty, loadFile, onFilesChanged, saveFile, syncFromDisk } from "./models";
import { api, relativeTo } from "../lib/api";

export interface EditorTarget {
  kind: "file" | "diff";
  path: string;
  reveal?: { line: number; col?: number; nonce: number };
}

let tick = 0;
const subscribe = (fn: () => void) => onFilesChanged(() => { tick++; fn(); });
const snapshot = () => tick;

export function EditorArea({ target, root, onError }: { target: EditorTarget; root: string; onError: (msg: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const diffHost = useRef<HTMLDivElement>(null);
  const editor = useRef<monaco.editor.IStandaloneCodeEditor | null>(null);
  const diff = useRef<monaco.editor.IStandaloneDiffEditor | null>(null);
  const original = useRef<monaco.editor.ITextModel | null>(null);
  const current = useRef<string | null>(null);
  const [loading, setLoading] = useState(false);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;
  useSyncExternalStore(subscribe, snapshot);

  // Create both editors once.
  useEffect(() => {
    const ed = monaco.editor.create(host.current!, { ...EDITOR_OPTIONS, model: null });
    const df = monaco.editor.createDiffEditor(diffHost.current!, {
      ...EDITOR_OPTIONS,
      renderSideBySide: true,
      originalEditable: false,
      minimap: { enabled: false },
    } as any);
    const save = () => {
      if (current.current) saveFile(current.current).catch((e) => onErrorRef.current(String(e)));
    };
    ed.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, save);
    df.getModifiedEditor().addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, save);
    editor.current = ed;
    diff.current = df;
    return () => {
      ed.dispose();
      df.dispose();
      editor.current = null;
      diff.current = null;
      original.current?.dispose();
      original.current = null;
    };
  }, []);

  // Switch the shown file.
  useEffect(() => {
    let cancelled = false;
    const ed = editor.current;
    if (!ed) return;
    const prev = current.current && getFile(current.current);
    if (prev && ed.getModel() === prev.model) prev.viewState = ed.saveViewState();
    current.current = target.path;
    setLoading(true);
    loadFile(target.path).then(async (f) => {
      if (cancelled || ed !== editor.current) return;
      setLoading(false);
      if (!f.model) {
        ed.setModel(null);
        return;
      }
      if (target.kind === "file") {
        ed.setModel(f.model);
        if (f.viewState) ed.restoreViewState(f.viewState);
        ed.focus();
      } else {
        const head = await api.gitShowHead(root, relativeTo(root, target.path));
        if (cancelled || !diff.current) return;
        // Reuse one "HEAD" model: disposing it while the TS worker reads it raises errors.
        if (!original.current || original.current.isDisposed()) {
          original.current = monaco.editor.createModel(head, viewLanguage(f.model.getLanguageId()), monaco.Uri.parse("git-head:/original"));
        } else {
          original.current.setValue(head);
          monaco.editor.setModelLanguage(original.current, viewLanguage(f.model.getLanguageId()));
        }
        diff.current.setModel({ original: original.current, modified: f.model });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [target.path, target.kind, root]);

  // Reveal a line (from search results or chat links).
  useEffect(() => {
    const r = target.reveal;
    if (!r) return;
    const go = () => {
      const ed = target.kind === "file" ? editor.current : diff.current?.getModifiedEditor();
      if (!ed) return;
      if (!ed.getModel()) return setTimeout(go, 60);
      ed.revealLineInCenter(r.line);
      ed.setPosition({ lineNumber: r.line, column: r.col ?? 1 });
      ed.focus();
    };
    go();
  }, [target.reveal?.nonce]);

  const f = getFile(target.path);
  const rel = relativeTo(root, target.path);
  const parts = rel.split("/");
  const dirty = isDirty(target.path);

  return (
    <div className="editor-area">
      <div className="crumbs">
        {parts.map((p, i) => (
          <span key={i} className={i === parts.length - 1 ? "leaf" : ""}>
            {p}
            {i < parts.length - 1 && <span className="crumb-sep">›</span>}
          </span>
        ))}
        {target.kind === "diff" && <span className="chip-mini">Cambios vs HEAD</span>}
        <span className="spacer" />
        {dirty && (
          <button className="btn-sm" onClick={() => saveFile(target.path).catch((e) => onError(String(e)))}>
            Guardar <kbd>Ctrl S</kbd>
          </button>
        )}
      </div>
      {f?.changedOnDisk && (
        <div className="disk-bar">
          Este archivo cambió en disco y tienes cambios sin guardar.
          <button className="btn-sm" onClick={() => syncFromDisk(target.path, true)}>Cargar versión del disco</button>
          <button className="btn-sm ghost" onClick={() => { f.changedOnDisk = false; saveFile(target.path); }}>Guardar la mía</button>
        </div>
      )}
      <div className="editor-host" ref={host} style={{ display: target.kind === "file" && f?.model ? "block" : "none" }} />
      <div className="editor-host" ref={diffHost} style={{ display: target.kind === "diff" && f?.model ? "block" : "none" }} />
      {!loading && f && !f.model && (
        <div className="editor-empty">
          {f.binary ? "Archivo binario: no se puede mostrar en el editor." : f.tooLarge ? "Archivo demasiado grande (más de 8 MB)." : f.error ?? ""}
        </div>
      )}
    </div>
  );
}
