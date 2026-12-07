import { useEffect, useRef, useState } from "react";
import type { DocEditProps } from "./DocumentView";

type Mode = "view" | "edit";

/**
 * Word documents: faithful preview (docx-preview) and a rich-text edit mode
 * (mammoth → contentEditable → docx). Editing simplifies complex formatting,
 * so the first save asks whether to overwrite or write a copy.
 */
export default function DocxView({ data, version, path, save, dirty, setDirty }: DocEditProps) {
  const [mode, setMode] = useState<Mode>("view");
  const [error, setError] = useState<string | null>(null);
  const [ask, setAsk] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editHtml, setEditHtml] = useState<string | null>(null);
  const viewHost = useRef<HTMLDivElement>(null);
  const styleHost = useRef<HTMLDivElement>(null);
  const editor = useRef<HTMLDivElement>(null);
  const confirmed = useRef(false);

  // Reset to preview when the file is (re)loaded.
  useEffect(() => { setMode("view"); setEditHtml(null); setAsk(false); confirmed.current = false; }, [data, version]);

  useEffect(() => {
    if (mode !== "view" || !viewHost.current) return;
    let cancelled = false;
    setError(null);
    import("docx-preview").then(({ renderAsync }) => {
      if (cancelled || !viewHost.current) return;
      viewHost.current.innerHTML = "";
      return renderAsync(data.slice(0), viewHost.current, styleHost.current ?? undefined, {
        inWrapper: true, ignoreLastRenderedPageBreak: true, breakPages: true, experimental: true,
      });
    }).catch((e) => !cancelled && setError(String(e?.message ?? e)));
    return () => { cancelled = true; };
  }, [mode, data, version]);

  const startEdit = async () => {
    try {
      if (editHtml === null) {
        const mammoth: any = await import("mammoth");
        const res = await (mammoth.default ?? mammoth).convertToHtml({ arrayBuffer: data.slice(0) });
        setEditHtml(res.value || "<p></p>");
      }
      setMode("edit");
    } catch (e: any) {
      setError(String(e?.message ?? e));
    }
  };

  useEffect(() => {
    if (mode === "edit" && editor.current && editHtml !== null && !editor.current.dataset.loaded) {
      editor.current.innerHTML = editHtml;
      editor.current.dataset.loaded = "1";
      editor.current.focus();
    }
  }, [mode, editHtml]);

  const write = async (asCopy: boolean) => {
    if (!editor.current) return;
    setAsk(false);
    setSaving(true);
    try {
      const { htmlToDocx } = await import("./htmlToDocx");
      const bytes = await htmlToDocx(editor.current);
      if (asCopy) {
        const target = path.replace(/(\.docx)$/i, " (editado)$1");
        await save(bytes, target);
      } else {
        confirmed.current = true;
        await save(bytes);
      }
    } catch { /* toast shown by DocumentView */ }
    finally { setSaving(false); }
  };

  const onSave = () => {
    if (!dirty || saving) return;
    if (confirmed.current) write(false);
    else setAsk(true);
  };

  const exec = (cmd: string, arg?: string) => {
    editor.current?.focus();
    document.execCommand(cmd, false, arg);
    setDirty(true);
  };

  const onKey = (e: React.KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "s") { e.preventDefault(); onSave(); }
  };

  if (error) return <div className="doc-empty">No se pudo abrir el documento: {error}</div>;

  return (
    <div className="doc-body" onKeyDown={onKey}>
      <div className="doc-toolbar">
        <div className="seg">
          <button className={mode === "view" ? "on" : ""} disabled={dirty} title={dirty ? "Guarda o descarta los cambios primero" : "Vista fiel del documento"} onClick={() => setMode("view")}>Vista</button>
          <button className={mode === "edit" ? "on" : ""} onClick={startEdit}>Editar</button>
        </div>
        {mode === "edit" && (
          <>
            <span className="doc-sep" />
            <select className="doc-select" defaultValue="" onChange={(e) => { exec("formatBlock", e.target.value); e.target.value = ""; }} title="Estilo de párrafo">
              <option value="" disabled>Estilo</option>
              <option value="P">Normal</option>
              <option value="H1">Título 1</option>
              <option value="H2">Título 2</option>
              <option value="H3">Título 3</option>
              <option value="BLOCKQUOTE">Cita</option>
            </select>
            <button className="doc-btn" title="Negrita (Ctrl+B)" onMouseDown={(e) => { e.preventDefault(); exec("bold"); }}><b>B</b></button>
            <button className="doc-btn" title="Cursiva (Ctrl+I)" onMouseDown={(e) => { e.preventDefault(); exec("italic"); }}><i>I</i></button>
            <button className="doc-btn" title="Subrayado (Ctrl+U)" onMouseDown={(e) => { e.preventDefault(); exec("underline"); }}><u>U</u></button>
            <span className="doc-sep" />
            <button className="doc-btn" title="Lista con viñetas" onMouseDown={(e) => { e.preventDefault(); exec("insertUnorderedList"); }}>• ≡</button>
            <button className="doc-btn" title="Lista numerada" onMouseDown={(e) => { e.preventDefault(); exec("insertOrderedList"); }}>1. ≡</button>
            <span className="doc-sep" />
            <button className="doc-btn" title="Alinear a la izquierda" onMouseDown={(e) => { e.preventDefault(); exec("justifyLeft"); }}>⇤</button>
            <button className="doc-btn" title="Centrar" onMouseDown={(e) => { e.preventDefault(); exec("justifyCenter"); }}>↔</button>
            <button className="doc-btn" title="Alinear a la derecha" onMouseDown={(e) => { e.preventDefault(); exec("justifyRight"); }}>⇥</button>
          </>
        )}
        <span className="spacer" />
        {mode === "edit" && dirty && (
          <button className="doc-btn" onClick={() => { setEditHtml(null); setDirty(false); setMode("view"); }} title="Descartar los cambios">Descartar</button>
        )}
        {mode === "edit" && (
          <button className="doc-btn solid" disabled={!dirty || saving} onClick={onSave} title="Guardar (Ctrl+S)">
            {saving ? "Guardando…" : "Guardar"}
          </button>
        )}
      </div>
      {ask && (
        <div className="doc-warn">
          <span>Al guardar desde aquí se reescribe el .docx y puede perderse formato complejo (encabezados, estilos, comentarios).</span>
          <span className="spacer" />
          <button className="doc-btn" onClick={() => setAsk(false)}>Cancelar</button>
          <button className="doc-btn" onClick={() => write(true)}>Guardar como copia</button>
          <button className="doc-btn solid" onClick={() => write(false)}>Sobrescribir</button>
        </div>
      )}
      <div className="docx-scroll">
        <div ref={styleHost} />
        {mode === "view" ? (
          <div key="view" ref={viewHost} className="docx-view" />
        ) : (
          <div key="edit" className="docx-paper-wrap">
            <div
              ref={editor}
              className="docx-paper"
              contentEditable
              suppressContentEditableWarning
              spellCheck
              onInput={() => setDirty(true)}
            />
          </div>
        )}
      </div>
    </div>
  );
}
