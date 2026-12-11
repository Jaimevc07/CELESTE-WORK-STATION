import { useEffect, useMemo, useRef, useState } from "react";
import { EFFORTS, effortName, modelName } from "../lib/models";
import { fileIcon } from "../workspace/icons";
import { Lightbox } from "../ui/Lightbox";
import { IconAsk, IconAutoEdit, IconBypass, IconNote, IconPlan } from "../ui/icons";

function ModeIcon({ mode }: { mode: string }) {
  if (mode === "acceptEdits") return <IconAutoEdit />;
  if (mode === "plan") return <IconPlan />;
  if (mode === "bypassPermissions") return <IconBypass />;
  return <IconAsk />;
}
import type { ModelInfo, SlashCommand } from "../lib/chat";
import { isNoteRel, noteFolder, noteTitle, type NoteInfo } from "../lib/notes";

export const MODES: { value: string; label: string; hint: string }[] = [
  { value: "default", label: "Preguntar antes de editar", hint: "Claude pide permiso para cada cambio" },
  { value: "acceptEdits", label: "Editar automáticamente", hint: "Acepta ediciones de archivos sin preguntar" },
  { value: "plan", label: "Modo plan", hint: "Claude investiga y propone un plan sin modificar nada" },
  { value: "bypassPermissions", label: "Omitir permisos", hint: "Nunca pregunta. Úsalo con cuidado" },
];

const CYCLE = ["default", "acceptEdits", "plan"];

interface Props {
  busy: boolean;
  disabled: boolean;
  commands: SlashCommand[];
  models: ModelInfo[];
  model?: string | null;
  mode: string;
  contextTokens?: number;
  loadFiles: () => Promise<string[]>;
  /** Project notes, for "#" mentions. */
  loadNotes?: () => Promise<NoteInfo[]>;
  onSend: (text: string, images: Attachment[]) => void;
  onEffortChange: (e: string) => void;
  onInterrupt: () => void;
  onModeChange: (m: string) => void;
  onModelChange: (m: string) => void;
  focusKey: number;
  inject?: { text: string; file?: string; nonce: number } | null;
  chips?: { icon: string; label: string; title?: string }[];
  effort?: string | null;
}

const Check = () => (
  <svg className="cx-check" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3.5 8.5 6.5 11.5 12.5 4.5" /></svg>
);

type Menu = { type: "slash" | "file" | "note"; query: string; start: number } | null;

/** An attached image and the name it is referred to by in the message text. */
export interface Attachment { src: string; name: string }

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Mirror of the textarea content with image names and @mentions colored (drawn behind the transparent text). */
function Highlighted({ text, names }: { text: string; names: string[] }) {
  const parts: React.ReactNode[] = [];
  const alts = [...names.map(escapeRe), "(?<=^|\\s)@[^\\s]+"];
  const re = new RegExp(alts.join("|"), "g");
  let last = 0, m: RegExpExecArray | null, k = 0;
  while ((m = re.exec(text))) {
    if (!m[0]) { re.lastIndex++; continue; }
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(<mark key={k++} className={m[0].startsWith("@") ? "hl-mention" : "hl-image"}>{m[0]}</mark>);
    last = m.index + m[0].length;
  }
  parts.push(text.slice(last) + "\n"); // trailing newline keeps the mirror as tall as the textarea
  return <>{parts}</>;
}

export function Composer(p: Props) {
  const [text, setText] = useState("");
  const [images, setImages] = useState<Attachment[]>([]);
  /** Files the user is working on (shown as tags, referenced when sending). */
  const [ctxFiles, setCtxFiles] = useState<string[]>([]);
  const [preview, setPreview] = useState<Attachment | null>(null);
  const imgCounter = useRef(0);
  const usedNames = useRef(new Set<string>());
  const mirror = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<Menu>(null);
  const [sel, setSel] = useState(0);
  const [files, setFiles] = useState<string[] | null>(null);
  const [notes, setNotes] = useState<NoteInfo[] | null>(null);
  const [openPicker, setOpenPicker] = useState<"mode" | "model" | null>(null);
  const ta = useRef<HTMLTextAreaElement>(null);

  useEffect(() => ta.current?.focus(), [p.focusKey]);
  useEffect(() => {
    if (!p.inject) return;
    const f = p.inject.file;
    if (f) {
      setCtxFiles((fs) => (fs.includes(f) ? fs : [...fs, f]));
      requestAnimationFrame(() => ta.current?.focus());
      return;
    }
    setText((t) => (t && !t.endsWith(" ") ? t + " " : t) + p.inject!.text);
    requestAnimationFrame(() => {
      const el = ta.current;
      if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    });
  }, [p.inject?.nonce]);

  useEffect(() => {
    const el = ta.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = Math.min(el.scrollHeight, 260) + "px";
  }, [text]);

  const items = useMemo(() => {
    if (!menu) return [];
    const q = menu.query.toLowerCase();
    if (menu.type === "slash")
      return p.commands
        .filter((c) => c.name.toLowerCase().includes(q))
        .sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)))
        .slice(0, 12)
        .map((c) => ({ key: c.name, label: "/" + c.name, hint: c.description }));
    if (menu.type === "note") {
      if (!notes) return [{ key: "_", label: "Cargando notas…", hint: "" }];
      if (!notes.length) return [{ key: "_", label: "Aún no hay notas", hint: "Créalas en el panel de notas (Ctrl+Shift+N)" }];
      return notes
        .map((n) => {
          const t = n.title.toLowerCase(), f = n.folder.toLowerCase();
          const score = !q ? 1 : t.startsWith(q) ? 3 : t.includes(q) ? 2 : f.includes(q) ? 1 : 0;
          return { n, score };
        })
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 12)
        .map(({ n }) => ({ key: n.rel, label: n.title, hint: n.folder }));
    }
    if (!files) return [{ key: "_", label: "Cargando archivos…", hint: "" }];
    const scored = files
      .map((f) => {
        const lf = f.toLowerCase();
        const base = lf.replace(/\/$/, "").split("/").pop() ?? lf;
        const score = !q ? 1 : base.startsWith(q) ? 3 : base.includes(q) ? 2 : lf.includes(q) ? 1 : 0;
        return { f, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score || a.f.length - b.f.length)
      .slice(0, 12);
    return scored.map(({ f }) => ({ key: f, label: f, hint: "" }));
  }, [menu, p.commands, files, notes]);

  const detectMenu = (value: string, caret: number) => {
    const before = value.slice(0, caret);
    const slash = /^\/([^\s]*)$/.exec(before);
    if (slash) return setMenu({ type: "slash", query: slash[1], start: 0 });
    const hash = p.loadNotes ? /(^|\s)#([^\s#]*)$/.exec(before) : null;
    if (hash) {
      if (menu?.type !== "note") p.loadNotes!().then(setNotes).catch(() => setNotes([]));
      return setMenu({ type: "note", query: hash[2], start: caret - hash[2].length - 1 });
    }
    const at = /(^|\s)@([^\s]*)$/.exec(before);
    if (at) {
      if (!files) p.loadFiles().then(setFiles);
      return setMenu({ type: "file", query: at[2], start: caret - at[2].length - 1 });
    }
    setMenu(null);
  };

  const pick = (i: number) => {
    const it = items[i];
    if (!it || it.key === "_" || !menu) return;
    const caret = ta.current?.selectionStart ?? text.length;
    if (menu.type === "note") {
      // Notes become chips (their paths have spaces); the "#query" text goes away.
      setCtxFiles((fs) => (fs.includes(it.key) ? fs : [...fs, it.key]));
      setText(text.slice(0, menu.start) + text.slice(caret));
      setMenu(null);
      requestAnimationFrame(() => { ta.current?.setSelectionRange(menu.start, menu.start); ta.current?.focus(); });
      return;
    }
    const insert = menu.type === "slash" ? `/${it.key} ` : `@${it.key} `;
    const next = text.slice(0, menu.start) + insert + text.slice(caret);
    setText(next);
    setMenu(null);
    requestAnimationFrame(() => {
      const pos = menu.start + insert.length;
      ta.current?.setSelectionRange(pos, pos);
      ta.current?.focus();
    });
  };

  const send = () => {
    const t = text.trim();
    if ((!t && !images.length) || p.disabled) return;
    const refs = ctxFiles.filter((f) => !isNoteRel(f)).map((f) => (/\s/.test(f) ? `"${f}"` : `@${f}`));
    const noteRefs = ctxFiles.filter(isNoteRel).map((f) => `"${f}"`);
    const prefix =
      (noteRefs.length ? `[${noteRefs.length > 1 ? "Notas del proyecto" : "Nota del proyecto"} (léela${noteRefs.length > 1 ? "s" : ""} antes de responder, incluidas sus imágenes): ${noteRefs.join(", ")}]\n` : "") +
      (refs.length ? `[${refs.length > 1 ? "Archivos en los que estoy trabajando" : "Archivo en el que estoy trabajando"}: ${refs.join(", ")}]\n` : "") +
      (noteRefs.length || refs.length ? "\n" : "");
    p.onSend(prefix + t, images);
    setText("");
    setCtxFiles([]);
    setImages([]);
    usedNames.current.clear();
    setMenu(null);
  };

  /** Insert text at the caret (with spaces around it) and keep the caret after it. */
  const insertAtCaret = (insert: string) => {
    const el = ta.current;
    setText((t) => {
      const pos = el && document.activeElement === el ? el.selectionStart : t.length;
      const before = t.slice(0, pos), after = t.slice(pos);
      const chunk = (before && !/\s$/.test(before) ? " " : "") + insert + (after.startsWith(" ") ? "" : " ");
      const caret = before.length + chunk.length;
      requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(caret, caret); });
      return before + chunk + after;
    });
  };

  const addFiles = (list: FileList | File[]) => {
    for (const f of Array.from(list)) {
      if (!f.type.startsWith("image/")) continue;
      const ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg");
      // Clipboard images all come as "image.png": number them instead.
      const generic = !f.name || /^image\.\w+$/i.test(f.name);
      // Pick the name now (synchronously) so several files dropped at once get distinct names.
      let name = generic ? `imagen${++imgCounter.current}.${ext}` : f.name.replace(/\s+/g, "_");
      const base = name;
      for (let n = 2; usedNames.current.has(name); n++) name = base.replace(/(\.\w+)?$/, `-${n}$1`);
      usedNames.current.add(name);
      const r = new FileReader();
      r.onload = () => {
        setImages((imgs) => [...imgs, { src: r.result as string, name }]);
        insertAtCaret(name);
      };
      r.readAsDataURL(f);
    }
  };

  const removeImage = (i: number) => {
    const name = images[i]?.name;
    if (name) usedNames.current.delete(name);
    setImages((im) => im.filter((_, j) => j !== i));
    if (name) setText((t) => t.split(name).join("").replace(/ {2,}/g, " ").trimStart());
  };

  const onKey = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (menu && items.length) {
      if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => (s + 1) % items.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => (s - 1 + items.length) % items.length); return; }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) { e.preventDefault(); pick(sel); return; }
      if (e.key === "Escape") { e.preventDefault(); setMenu(null); return; }
    }
    if (e.key === "Tab" && e.shiftKey) {
      e.preventDefault();
      const i = CYCLE.indexOf(p.mode);
      p.onModeChange(CYCLE[(i + 1) % CYCLE.length]);
      return;
    }
    if (e.key === "Escape" && p.busy) { e.preventDefault(); p.onInterrupt(); return; }
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); }
  };

  const mode = MODES.find((m) => m.value === p.mode) ?? MODES[0];
  const modelLabel =
    (p.models.find((m) => m.value === p.model)?.displayName ?? modelName(p.model) ?? (p.model && p.model !== "default" ? p.model : "Modelo predeterminado")) +
    (effortName(p.effort) ? ` · ${effortName(p.effort)}` : "");
  const ctxPct = p.contextTokens ? Math.min(100, Math.round((p.contextTokens / 200_000) * 100)) : null;

  const modelShort = p.models.find((m) => m.value === p.model)?.displayName ?? modelName(p.model) ?? (p.model && p.model !== "default" ? p.model : "Predeterminado");
  const ctxInfo = p.chips?.map((c) => c.label).join(" · ");

  return (
    <div
      className={`composer cx-composer mode-${p.mode}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
        else {
          const t = e.dataTransfer.getData("text/plain");
          if (t) setText((x) => (x && !x.endsWith(" ") ? x + " " : x) + t);
        }
      }}
      onMouseDown={(e) => { if (e.target === e.currentTarget) { e.preventDefault(); ta.current?.focus(); } }}
    >
      {menu && items.length > 0 && (
        <div className="menu">
          {items.map((it, i) => (
            <div key={it.key} className={`menu-item ${i === sel ? "sel" : ""}`} onMouseDown={(e) => { e.preventDefault(); pick(i); }} onMouseEnter={() => setSel(i)}>
              {menu.type === "note" && it.key !== "_" && <span className="cx-note-ico"><IconNote size={14} /></span>}
              <span className="menu-label">{it.label}</span>
              {it.hint && <span className="menu-hint">{it.hint}</span>}
            </div>
          ))}
        </div>
      )}
      {ctxFiles.length > 0 && (
        <div className="cx-files">
          {ctxFiles.map((f) => (
            <span key={f} className={`cx-file ${isNoteRel(f) ? "note" : ""}`} title={isNoteRel(f) ? `Nota: ${noteFolder(f) ? noteFolder(f) + " / " : ""}${noteTitle(f)}` : `Trabajando en ${f}`}>
              {isNoteRel(f) ? <span className="cx-note-ico"><IconNote size={13} /></span> : fileIcon(f.split("/").pop() ?? f)}
              <span className="cx-file-name">{isNoteRel(f) ? noteTitle(f) : f.split("/").pop()}</span>
              <button onClick={() => setCtxFiles((fs) => fs.filter((x) => x !== f))} title="Quitar">×</button>
            </span>
          ))}
        </div>
      )}
      {images.length > 0 && (
        <div className="thumbs">
          {images.map((img, i) => (
            <div key={img.name} className="thumb" title={img.name}>
              <img src={img.src} onClick={() => setPreview(img)} title="Ver imagen" />
              <span className="thumb-name">{img.name}</span>
              <button onClick={() => removeImage(i)} title="Quitar imagen">×</button>
            </div>
          ))}
        </div>
      )}
      {preview && <Lightbox src={preview.src} name={preview.name} onClose={() => setPreview(null)} />}
      <div className="ta-wrap">
        <div className="ta-mirror" ref={mirror} aria-hidden>
          <Highlighted text={text} names={images.map((i) => i.name)} />
        </div>
        <textarea
          ref={ta}
          onScroll={(e) => { if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop; }}
          rows={1}
          value={text}
          placeholder={p.disabled ? "Iniciando Claude…" : p.busy ? "Claude está trabajando… escribe y se pondrá en cola" : `Pregunta lo que quieras · / comandos · @ archivos${p.loadNotes ? " · # notas" : ""}`}
          onChange={(e) => { setText(e.target.value); setSel(0); detectMenu(e.target.value, e.target.selectionStart); }}
          onKeyDown={onKey}
          onClick={(e) => detectMenu(text, (e.target as HTMLTextAreaElement).selectionStart)}
          onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); addFiles(e.clipboardData.files); } }}
        />
      </div>
      <div className="cx-bar">
        <label className="cx-icon" title="Adjuntar imagen (también puedes pegarla o arrastrarla)">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"><path d="M8 3v10M3 8h10" /></svg>
          <input type="file" accept="image/*" multiple hidden onChange={(e) => { if (e.target.files) addFiles(e.target.files); e.target.value = ""; }} />
        </label>
        <div className="picker">
          <button className={`cx-icon cx-mode ${p.mode} ${openPicker === "mode" ? "open" : ""}`} onClick={() => setOpenPicker(openPicker === "mode" ? null : "mode")} title={`${mode.label} — ${mode.hint} (Shift+Tab para cambiar)`}>
            <ModeIcon mode={p.mode} />
          </button>
          {openPicker === "mode" && (
            <div className="cx-pop" onMouseLeave={() => setOpenPicker(null)}>
              <span className="cx-pop-label">Permisos</span>
              {MODES.map((m) => (
                <button key={m.value} className={`cx-opt ${m.value} ${m.value === p.mode ? "sel" : ""}`} onClick={() => { p.onModeChange(m.value); setOpenPicker(null); }}>
                  <span className="cx-opt-ico"><ModeIcon mode={m.value} /></span>
                  <span className="cx-opt-txt"><b>{m.label}</b><small>{m.hint}</small></span>
                  {m.value === p.mode && <Check />}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="picker">
          <button className="cx-chip" onClick={() => setOpenPicker(openPicker === "model" ? null : "model")} title={`Modelo: ${modelLabel}`}>
            <span className="cx-spark">✳</span>
            <span className="cx-model">{modelShort}</span>
            {effortName(p.effort) && <span className="cx-effort">{effortName(p.effort)}</span>}
          </button>
          {openPicker === "model" && (
            <div className="cx-pop cx-model-pop" onMouseLeave={() => setOpenPicker(null)}>
              <span className="cx-pop-label">Razonamiento</span>
              <div className="cx-effort-seg" style={{ ["--n" as any]: EFFORTS.length }}>
                {EFFORTS.map((e) => (
                  <button key={e.value} className={(p.effort ?? "") === e.value ? "on" : ""} onClick={() => p.onEffortChange(e.value)} title={e.label}>
                    {e.label}
                  </button>
                ))}
              </div>
              <span className="cx-pop-label">Modelo</span>
              <div className="cx-pop-list">
                {p.models.map((m) => (
                  <button key={m.value} className={`cx-opt ${m.value === p.model ? "sel" : ""}`} onClick={() => { p.onModelChange(m.value); setOpenPicker(null); }}>
                    <span className="cx-opt-txt"><b>{m.displayName}</b>{m.description && <small>{m.description}</small>}</span>
                    {m.value === p.model && <Check />}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <span className="spacer" />
        {!p.busy && text.trim() ? (
          <span className="cx-meta kbd-hint"><kbd>Enter</kbd> enviar · <kbd>Shift+Enter</kbd> nueva línea</span>
        ) : (
          <span className="cx-meta" title={p.chips?.map((c) => c.title ?? c.label).join(" · ")}>
            {ctxInfo}
            {ctxPct != null && (
              <span className="ctx" title={`${p.contextTokens?.toLocaleString()} tokens de contexto`}>
                <span className="ctx-bar"><span style={{ width: `${ctxPct}%` }} /></span>{ctxPct}%
              </span>
            )}
          </span>
        )}
        {p.busy ? (
          <button className="cx-send stop" onClick={p.onInterrupt} title="Detener (Esc)">
            <svg width="10" height="10" viewBox="0 0 10 10"><rect width="10" height="10" rx="2" fill="currentColor" /></svg>
          </button>
        ) : (
          <button className="cx-send" onClick={send} disabled={p.disabled || (!text.trim() && !images.length)} title="Enviar (Enter)">
            <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" /></svg>
          </button>
        )}
      </div>
    </div>
  );
}
