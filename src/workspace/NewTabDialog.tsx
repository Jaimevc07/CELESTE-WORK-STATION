import { useEffect, useMemo, useRef, useState } from "react";
import { api, baseName, joinPath, relativeTo } from "../lib/api";
import { DEFAULT_EFFORT, DEFAULT_MODEL, EFFORTS, MODEL_CHOICES } from "../lib/models";
import { IconChat, IconFile, IconTerminal } from "../ui/icons";
import { fileIcon } from "./icons";
import { defaultProfile, loadProfiles, ProfileBadge } from "./TerminalPanel";
import type { TerminalProfile } from "../lib/api";

type Kind = "chat" | "terminal" | "file";

export interface NewTabDialogProps {
  root: string;
  recent: string[];
  initialKind?: Kind;
  onChat: (opts: { label: string; model: string; effort: string }) => void;
  onTerminal: (label: string, profile?: string) => void;
  onFile: (path: string) => void;
  onClose: () => void;
}

/** "New tab" popup: pick chat / terminal / file, name it and (for chats) choose model and effort. */
export function NewTabDialog(p: NewTabDialogProps) {
  const [kind, setKind] = useState<Kind>(p.initialKind ?? "chat");
  const [name, setName] = useState("");
  const [model, setModel] = useState(DEFAULT_MODEL);
  const [effort, setEffort] = useState(DEFAULT_EFFORT);
  const [query, setQuery] = useState("");
  const [all, setAll] = useState<string[] | null>(null);
  const [sel, setSel] = useState(0);
  const [profiles, setProfiles] = useState<TerminalProfile[]>([]);
  const [shell, setShell] = useState<string | undefined>(defaultProfile);
  useEffect(() => { loadProfiles().then((p) => { setProfiles(p); setShell((s) => s ?? p[0]?.id); }); }, []);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const t = setTimeout(() => input.current?.focus(), 30);
    return () => clearTimeout(t);
  }, [kind]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && p.onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [p.onClose]);

  // Load the project's file list only when searching files.
  useEffect(() => {
    if (kind === "file" && query && !all) api.listFiles(p.root).then((f) => setAll(f.filter((x) => !x.endsWith("/")))).catch(() => setAll([]));
  }, [kind, query]);

  const fileItems = useMemo(() => {
    if (!query.trim()) return p.recent.map((abs) => ({ abs, rel: relativeTo(p.root, abs) }));
    const q = query.toLowerCase();
    return (all ?? [])
      .filter((f) => f.toLowerCase().includes(q))
      .sort((a, b) => Number(!baseName(a).toLowerCase().startsWith(q)) - Number(!baseName(b).toLowerCase().startsWith(q)) || a.length - b.length)
      .slice(0, 60)
      .map((rel) => ({ abs: joinPath(p.root, rel), rel }));
  }, [query, all, p.recent, p.root]);

  useEffect(() => setSel(0), [query, kind]);

  const submit = () => {
    if (kind === "chat") p.onChat({ label: name.trim(), model, effort });
    else if (kind === "terminal") p.onTerminal(name.trim(), shell);
    else if (fileItems[sel]) p.onFile(fileItems[sel].abs);
    else return;
    p.onClose();
  };

  const KINDS: { k: Kind; label: string; icon: React.ReactNode }[] = [
    { k: "chat", label: "Chat con Claude", icon: <IconChat /> },
    { k: "terminal", label: "Terminal", icon: <IconTerminal /> },
    { k: "file", label: "Archivo", icon: <IconFile /> },
  ];

  const cycleKind = (dir: number) => {
    const order: Kind[] = ["chat", "terminal", "file"];
    setKind(order[(order.indexOf(kind) + dir + order.length) % order.length]);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Tab") { e.preventDefault(); cycleKind(e.shiftKey ? -1 : 1); return; }
    if (e.key === "Enter") { e.preventDefault(); submit(); return; }
    const list = kind === "chat" ? MODEL_CHOICES.length : kind === "file" ? fileItems.length : profiles.length;
    if (!list) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const d = e.key === "ArrowDown" ? 1 : -1;
      if (kind === "chat") {
        const i = MODEL_CHOICES.findIndex((m) => m.value === model);
        setModel(MODEL_CHOICES[(i + d + list) % list].value);
      } else if (kind === "terminal") {
        const i = profiles.findIndex((x) => x.id === shell);
        setShell(profiles[(i + d + list) % list].id);
      } else setSel((s) => Math.min(Math.max(s + d, 0), list - 1));
    }
  };

  return (
    <div className="palette-back" onMouseDown={(e) => e.target === e.currentTarget && p.onClose()}>
      <div className="palette newtab-pal">
        <div className="ntp-kinds">
          {KINDS.map((k) => (
            <button key={k.k} className={kind === k.k ? "on" : ""} onClick={() => setKind(k.k)}>
              {k.icon}
              <span>{k.label}</span>
            </button>
          ))}
        </div>
        <input
          ref={input}
          value={kind === "file" ? query : name}
          placeholder={kind === "chat" ? "Nombre del chat (ej. Arreglar el login)" : kind === "terminal" ? "Nombre de la terminal (ej. Servidor de desarrollo)" : "Buscar archivo en el proyecto…"}
          onChange={(e) => (kind === "file" ? setQuery(e.target.value) : setName(e.target.value))}
          onKeyDown={onKey}
        />

        {kind === "chat" && (
          <>
            <div className="ntp-head">Modelo</div>
            <div className="palette-list ntp-list">
              {MODEL_CHOICES.map((m) => (
                <div key={m.value} className={`palette-item ${model === m.value ? "sel" : ""}`} onMouseDown={(e) => { e.preventDefault(); setModel(m.value); }}>
                  <span className="ficon">✳</span>
                  <span className="pi-label">{m.label}</span>
                  <span className="pi-hint">{m.hint}</span>
                </div>
              ))}
            </div>
            <div className="ntp-head">Esfuerzo de razonamiento</div>
            <div className="nt-effort ntp-effort">
              {EFFORTS.map((e) => (
                <button key={e.value} className={effort === e.value ? "on" : ""} onMouseDown={(ev) => { ev.preventDefault(); setEffort(e.value); }}>{e.label}</button>
              ))}
            </div>
          </>
        )}

        {kind === "terminal" && (
          <>
            <div className="ntp-head">Tipo de terminal</div>
            <div className="palette-list ntp-list">
              {profiles.map((pr) => (
                <div key={pr.id} className={`palette-item ${shell === pr.id ? "sel" : ""}`} onMouseDown={(e) => { e.preventDefault(); setShell(pr.id); }}>
                  <ProfileBadge id={pr.id} />
                  <span className="pi-label">{pr.name}</span>
                  <span className="pi-hint">{pr.path}</span>
                </div>
              ))}
              {!profiles.length && <div className="palette-empty">Buscando terminales instaladas…</div>}
            </div>
          </>
        )}

        {kind === "file" && (
          <>
            <div className="ntp-head">{query.trim() ? "Resultados" : "Recientes"}</div>
            <div className="palette-list">
              {fileItems.length === 0 && (
                <div className="palette-empty">{query.trim() ? (all ? "Sin resultados" : "Buscando…") : "Aún no has abierto archivos en este proyecto. Escribe para buscar."}</div>
              )}
              {fileItems.map((f, i) => (
                <div key={f.abs} className={`palette-item ${i === sel ? "sel" : ""}`} onMouseEnter={() => setSel(i)} onMouseDown={(e) => { e.preventDefault(); p.onFile(f.abs); p.onClose(); }}>
                  {fileIcon(baseName(f.rel))}
                  <span className="pi-label">{baseName(f.rel)}</span>
                  <span className="pi-hint">{f.rel}</span>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="ntp-foot">
          <span><kbd>Tab</kbd> tipo</span>
          <span><kbd>↑↓</kbd> {kind === "file" ? "archivo" : kind === "terminal" ? "terminal" : "modelo"}</span>
          <span><kbd>Enter</kbd> {kind === "chat" ? "crear chat" : kind === "terminal" ? "abrir terminal" : "abrir"}</span>
          <span><kbd>Esc</kbd> cerrar</span>
        </div>
      </div>
    </div>
  );
}
