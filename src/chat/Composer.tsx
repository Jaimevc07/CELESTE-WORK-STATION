import { useEffect, useMemo, useRef, useState } from "react";
import { effortName, modelName } from "../lib/models";
import { IconAsk, IconAutoEdit, IconBypass, IconPlan } from "../ui/icons";

function ModeIcon({ mode }: { mode: string }) {
  if (mode === "acceptEdits") return <IconAutoEdit />;
  if (mode === "plan") return <IconPlan />;
  if (mode === "bypassPermissions") return <IconBypass />;
  return <IconAsk />;
}
import type { ModelInfo, SlashCommand } from "../lib/chat";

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
  onSend: (text: string, images: string[]) => void;
  onInterrupt: () => void;
  onModeChange: (m: string) => void;
  onModelChange: (m: string) => void;
  focusKey: number;
  inject?: { text: string; nonce: number } | null;
  chips?: { icon: string; label: string; title?: string }[];
  effort?: string | null;
}

type Menu = { type: "slash" | "file"; query: string; start: number } | null;

export function Composer(p: Props) {
  const [text, setText] = useState("");
  const [images, setImages] = useState<string[]>([]);
  const [menu, setMenu] = useState<Menu>(null);
  const [sel, setSel] = useState(0);
  const [files, setFiles] = useState<string[] | null>(null);
  const [openPicker, setOpenPicker] = useState<"mode" | "model" | null>(null);
  const ta = useRef<HTMLTextAreaElement>(null);

  useEffect(() => ta.current?.focus(), [p.focusKey]);
  useEffect(() => {
    if (!p.inject) return;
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
  }, [menu, p.commands, files]);

  const detectMenu = (value: string, caret: number) => {
    const before = value.slice(0, caret);
    const slash = /^\/([^\s]*)$/.exec(before);
    if (slash) return setMenu({ type: "slash", query: slash[1], start: 0 });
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
    p.onSend(t, images);
    setText("");
    setImages([]);
    setMenu(null);
  };

  const addFiles = (list: FileList | File[]) => {
    for (const f of Array.from(list)) {
      if (!f.type.startsWith("image/")) continue;
      const r = new FileReader();
      r.onload = () => setImages((imgs) => [...imgs, r.result as string]);
      r.readAsDataURL(f);
    }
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

  return (
    <div
      className={`composer mode-${p.mode}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        if (e.dataTransfer.files.length) addFiles(e.dataTransfer.files);
        else {
          const t = e.dataTransfer.getData("text/plain");
          if (t) setText((x) => (x && !x.endsWith(" ") ? x + " " : x) + t);
        }
      }}
    >
      {p.chips && p.chips.length > 0 && (
        <div className="chips">
          {p.chips.map((c) => (
            <span key={c.label} className="chip-ctx" title={c.title}>
              <span className="chip-ico">{c.icon}</span>{c.label}
            </span>
          ))}
        </div>
      )}
      {menu && items.length > 0 && (
        <div className="menu">
          {items.map((it, i) => (
            <div key={it.key} className={`menu-item ${i === sel ? "sel" : ""}`} onMouseDown={(e) => { e.preventDefault(); pick(i); }} onMouseEnter={() => setSel(i)}>
              <span className="menu-label">{it.label}</span>
              {it.hint && <span className="menu-hint">{it.hint}</span>}
            </div>
          ))}
        </div>
      )}
      {images.length > 0 && (
        <div className="thumbs">
          {images.map((src, i) => (
            <div key={i} className="thumb">
              <img src={src} />
              <button onClick={() => setImages((im) => im.filter((_, j) => j !== i))}>×</button>
            </div>
          ))}
        </div>
      )}
      <textarea
        ref={ta}
        rows={1}
        value={text}
        placeholder={p.disabled ? "Iniciando Claude…" : p.busy ? "Claude está trabajando… puedes escribir y se pondrá en cola" : "Describe una tarea o haz una pregunta   ·   / comandos   @ archivos"}
        onChange={(e) => { setText(e.target.value); setSel(0); detectMenu(e.target.value, e.target.selectionStart); }}
        onKeyDown={onKey}
        onClick={(e) => detectMenu(text, (e.target as HTMLTextAreaElement).selectionStart)}
        onPaste={(e) => { if (e.clipboardData.files.length) { e.preventDefault(); addFiles(e.clipboardData.files); } }}
      />
      <div className="composer-bar">
        <label className="tool-btn" title="Adjuntar imagen (también puedes pegarla o arrastrarla)">
          ＋
          <input type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && addFiles(e.target.files)} />
        </label>
        <div className="picker">
          <button className={`mode-btn ${p.mode}`} onClick={() => setOpenPicker(openPicker === "mode" ? null : "mode")} title={`${mode.label} — ${mode.hint} (Shift+Tab para cambiar)`}>
            <ModeIcon mode={p.mode} />
          </button>
          {openPicker === "mode" && (
            <div className="pop" onMouseLeave={() => setOpenPicker(null)}>
              {MODES.map((m) => (
                <button key={m.value} className={`mode-opt ${m.value} ${m.value === p.mode ? "sel" : ""}`} onClick={() => { p.onModeChange(m.value); setOpenPicker(null); }}>
                  <span className="mode-opt-ico"><ModeIcon mode={m.value} /></span>
                  <span className="mode-opt-txt"><b>{m.label}</b><span>{m.hint}</span></span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="picker">
          <button className="pill" onClick={() => setOpenPicker(openPicker === "model" ? null : "model")} title="Modelo">
            <span className="model-ico">✳</span>{modelLabel}<span className="caret">▾</span>
          </button>
          {openPicker === "model" && (
            <div className="pop" onMouseLeave={() => setOpenPicker(null)}>
              {p.models.map((m) => (
                <button key={m.value} className={m.value === p.model ? "sel" : ""} onClick={() => { p.onModelChange(m.value); setOpenPicker(null); }}>
                  <b>{m.displayName}</b>{m.description && <span>{m.description}</span>}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="spacer" />
        {!p.busy && text.trim() && <span className="kbd-hint"><kbd>Enter</kbd> enviar · <kbd>Shift+Enter</kbd> nueva línea</span>}
        {ctxPct != null && (
          <span className="ctx" title={`${p.contextTokens?.toLocaleString()} tokens de contexto`}>
            <span className="ctx-bar"><span style={{ width: `${ctxPct}%` }} /></span>{ctxPct}%
          </span>
        )}
        {p.busy ? (
          <button className="send stop" onClick={p.onInterrupt} title="Detener (Esc)">■</button>
        ) : (
          <button className="send" onClick={send} disabled={p.disabled || (!text.trim() && !images.length)} title="Enviar (Enter)">↑</button>
        )}
      </div>
    </div>
  );
}
