import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { EditorState } from "@codemirror/state";
import { EditorView, keymap, placeholder as cmPlaceholder } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { livePreview } from "./livePreview";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, baseName, dirName, joinPath, openLink, sep, type DirEntry } from "../lib/api";
import { ASSETS_DIR, NOTES_DIR, cleanName, notesRoot } from "../lib/notes";
import { previewPort } from "./BrowserView";
import { useWorkspace } from "./ctx";
import { Lightbox } from "../ui/Lightbox";
import { NotesAssistant } from "./NotesAssistant";
import { IconFolder, IconFolderOpen, IconFolderPlus, IconImage, IconNote, IconNotePlus, IconSend, IconTrash } from "../ui/icons";

interface Node { name: string; path: string; isDir: boolean; children?: Node[] }
type Draft =
  | { kind: "folder" | "note"; parent: string }
  | { kind: "rename"; path: string; isDir: boolean }
  | null;

const relOf = (root: string, p: string) => p.slice(root.length + 1).replace(/\\/g, "/");

async function readTree(dir: string): Promise<Node[]> {
  let entries: DirEntry[];
  try { entries = await api.readDir(dir); } catch { return []; }
  const out: Node[] = [];
  for (const e of entries) {
    if (e.isDir) {
      if (e.name === ASSETS_DIR) continue;
      out.push({ name: e.name, path: e.path, isDir: true, children: await readTree(e.path) });
    } else if (/\.md$/i.test(e.name)) out.push({ name: e.name.replace(/\.md$/i, ""), path: e.path, isDir: false });
  }
  return out;
}

export function NotesPanel({ onClose, onSendToChat }: { onClose: () => void; onSendToChat: (rel: string) => void }) {
  const ws = useWorkspace()!;
  const root = ws.root;
  const base = notesRoot(root);
  const [tree, setTree] = useState<Node[]>([]);
  const [openNote, setOpenNote] = useState<string | null>(() => localStorage.getItem(`celeste.note.${root}`));
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    try { return new Set(JSON.parse(localStorage.getItem(`celeste.notesExp.${root}`) || "[]")); } catch { return new Set(); }
  });
  const [draft, setDraft] = useState<Draft>(null);
  const [filter, setFilter] = useState("");
  const [menu, setMenu] = useState<{ x: number; y: number; node: Node | null } | null>(null);
  const [drag, setDrag] = useState<{ node: Node; x: number; y: number; target: string | null } | null>(null);
  const justDragged = useRef(false);

  const reload = useCallback(() => readTree(base).then(setTree), [base]);
  useEffect(() => { reload(); }, [reload, ws.fsVersion]);
  useEffect(() => { localStorage.setItem(`celeste.notesExp.${root}`, JSON.stringify([...expanded])); }, [expanded, root]);
  useEffect(() => {
    if (openNote) localStorage.setItem(`celeste.note.${root}`, openNote);
    else localStorage.removeItem(`celeste.note.${root}`);
  }, [openNote, root]);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [menu]);

  const toggle = (p: string) => setExpanded((s) => { const n = new Set(s); n.has(p) ? n.delete(p) : n.add(p); return n; });

  const commitDraft = async (raw: string) => {
    const d = draft;
    setDraft(null);
    const name = cleanName(raw);
    if (!d || !name) return;
    try {
      if (d.kind === "folder") {
        await api.createPath(joinPath(d.parent, name), true);
        setExpanded((s) => new Set(s).add(joinPath(d.parent, name)));
      } else if (d.kind === "note") {
        const p = joinPath(d.parent, name + ".md");
        await api.createPath(dirName(p), true).catch(() => {});
        await api.createPath(p, false);
        await api.writeFile(p, `# ${name}\n\n`);
        if (d.parent !== base) setExpanded((s) => new Set(s).add(d.parent));
        setOpenNote(p);
      } else if (d.kind === "rename") {
        const to = joinPath(dirName(d.path), d.isDir ? name : name + ".md");
        if (to !== d.path) {
          await api.renamePath(d.path, to);
          if (openNote === d.path) setOpenNote(to);
          else if (openNote && openNote.startsWith(d.path + sep(root))) setOpenNote(to + openNote.slice(d.path.length));
        }
      }
      reload();
    } catch (e) {
      ws.toast(String(e), "error");
    }
  };

  const remove = async (n: Node) => {
    const what = n.isDir ? `la carpeta "${n.name}" y todas sus notas` : `la nota "${n.name}"`;
    if (!confirm(`¿Mover ${what} a la papelera?`)) return;
    try {
      await api.trashPath(n.path);
      if (openNote && (openNote === n.path || openNote.startsWith(n.path + sep(root)))) setOpenNote(null);
      reload();
    } catch (e) { ws.toast(String(e), "error"); }
  };

  const moveInto = async (from: string, folder: string) => {
    const to = joinPath(folder, baseName(from));
    // Not onto itself, its own folder, or (for folders) inside itself.
    if (to === from || folder === from || folder.startsWith(from + sep(root))) return;
    try {
      await api.renamePath(from, to);
      // Images linked as "adjuntos/x.png" move with the note so its links keep working.
      const text = (await api.readFile(to).catch(() => null))?.content ?? "";
      const imgs = new Set([...text.matchAll(/\]\(adjuntos\/([^)\s]+)\)/g)].map((m) => decodeURI(m[1])));
      for (const img of imgs) {
        const src = joinPath(dirName(from), `${ASSETS_DIR}/${img}`);
        if (!(await api.pathExists(src))) continue;
        await api.createPath(joinPath(folder, ASSETS_DIR), true).catch(() => {});
        await api.renamePath(src, joinPath(folder, `${ASSETS_DIR}/${img}`)).catch(() => {});
      }
      if (openNote === from) setOpenNote(to);
      setExpanded((s) => new Set(s).add(folder));
      reload();
    } catch (e) { ws.toast(String(e), "error"); }
  };

  /** Drop folder under the pointer: a folder row, a note's folder, or the notes root (empty space). */
  const targetAt = (x: number, y: number): string | null => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const hit = el?.closest<HTMLElement>("[data-nt-drop]");
    if (hit) return hit.dataset.ntDrop!;
    return el?.closest(".nt-tree") ? base : null;
  };
  /** Mouse drag (HTML5 drag & drop is swallowed by the window's native file-drop handler on Windows). */
  const startDrag = (e: React.PointerEvent, node: Node) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button,input")) return;
    const x0 = e.clientX, y0 = e.clientY;
    let on = false;
    let hoverDir: string | null = null, hoverTimer: number | undefined;
    const move = (ev: PointerEvent) => {
      if (!on) {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        on = true;
        document.body.classList.add("nt-dragging");
      }
      const target = targetAt(ev.clientX, ev.clientY);
      // Hovering a closed folder for a moment opens it.
      if (target !== hoverDir) {
        clearTimeout(hoverTimer);
        hoverDir = target;
        if (target && target !== base) hoverTimer = window.setTimeout(() => setExpanded((s) => new Set(s).add(target)), 650);
      }
      setDrag({ node, x: ev.clientX, y: ev.clientY, target });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      clearTimeout(hoverTimer);
      if (!on) return;
      document.body.classList.remove("nt-dragging");
      justDragged.current = true;
      setTimeout(() => (justDragged.current = false), 0);
      setDrag(null);
      const target = ev.type === "pointerup" ? targetAt(ev.clientX, ev.clientY) : null;
      if (target && target !== dirName(node.path)) moveInto(node.path, target);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };
  const canDrop = (target: string | null) =>
    !!drag && !!target && target !== dirName(drag.node.path) && target !== drag.node.path && !target.startsWith(drag.node.path + sep(root));

  const allNotes = useMemo(() => {
    const out: Node[] = [];
    const walk = (ns: Node[]) => ns.forEach((n) => (n.isDir ? walk(n.children ?? []) : out.push(n)));
    walk(tree);
    return out;
  }, [tree]);
  const openByTitle = (title: string) => {
    const t = title.split("|")[0].split("#")[0].trim().toLowerCase();
    const hit = allNotes.find((n) => n.name.toLowerCase() === t) ?? allNotes.find((n) => n.name.toLowerCase().includes(t));
    if (hit) setOpenNote(hit.path);
    else if (confirm(`No existe la nota "${title}". ¿Crearla?`)) {
      const p = joinPath(openNote ? dirName(openNote) : base, cleanName(title) + ".md");
      api.writeFile(p, `# ${title}\n\n`).then(() => { reload(); setOpenNote(p); });
    }
  };

  const draftInput = (parent: string, depth: number) =>
    draft && draft.kind !== "rename" && draft.parent === parent ? (
      <div className="nt-row" style={{ paddingLeft: 10 + depth * 14 }}>
        <span className={`nt-ico ${draft.kind === "folder" ? "folder" : "note"}`}>{draft.kind === "folder" ? <IconFolder size={15} /> : <IconNote size={15} />}</span>
        <NameInput placeholder={draft.kind === "folder" ? "Nombre de la carpeta" : "Nombre de la nota"} onDone={commitDraft} />
      </div>
    ) : null;

  const renderNodes = (nodes: Node[], depth: number): React.ReactNode =>
    nodes.map((n) => {
      const renaming = draft?.kind === "rename" && draft.path === n.path;
      if (n.isDir) {
        const open = expanded.has(n.path) || !!filter;
        const kids = filterNodes(n.children ?? [], filter);
        if (filter && !kids.length && !n.name.toLowerCase().includes(filter.toLowerCase())) return null;
        return (
          <div key={n.path}>
            <div
              className={`nt-row dir ${drag?.target === n.path && canDrop(n.path) ? "drop" : ""} ${drag?.node.path === n.path ? "dragged" : ""}`}
              style={{ paddingLeft: 10 + depth * 14 }}
              data-nt-drop={n.path}
              onPointerDown={(e) => startDrag(e, n)}
              onClick={() => { if (!justDragged.current) toggle(n.path); }}
              onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY, node: n }); }}
            >
              <span className="nt-caret">{open ? "▾" : "▸"}</span>
              <span className="nt-ico folder">{open ? <IconFolderOpen size={15} /> : <IconFolder size={15} />}</span>
              {renaming ? <NameInput value={n.name} onDone={commitDraft} /> : <span className="nt-name">{n.name}</span>}
              <span className="nt-count">{countNotes(n)}</span>
              <button className="nt-add" title="Nueva nota en esta carpeta" onClick={(e) => { e.stopPropagation(); setExpanded((s) => new Set(s).add(n.path)); setDraft({ kind: "note", parent: n.path }); }}>＋</button>
            </div>
            {open && (
              <>
                {draftInput(n.path, depth + 1)}
                {renderNodes(kids, depth + 1)}
              </>
            )}
          </div>
        );
      }
      if (filter && !n.name.toLowerCase().includes(filter.toLowerCase())) return null;
      return (
        <div
          key={n.path}
          className={`nt-row note ${openNote === n.path ? "on" : ""} ${drag?.node.path === n.path ? "dragged" : ""}`}
          style={{ paddingLeft: 24 + depth * 14 }}
          data-nt-drop={dirName(n.path)}
          onPointerDown={(e) => startDrag(e, n)}
          onClick={() => { if (!justDragged.current) setOpenNote(n.path); }}
          onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY, node: n }); }}
        >
          <span className="nt-ico note"><IconNote size={15} /></span>
          {renaming ? <NameInput value={n.name} onDone={commitDraft} /> : <span className="nt-name">{n.name}</span>}
        </div>
      );
    });

  return (
    <aside className="notes">
      {openNote ? (
        <NoteEditor
          key={openNote}
          path={openNote}
          onBack={() => setOpenNote(null)}
          onRenamed={(p) => { setOpenNote(p); reload(); }}
          onDelete={() => remove({ name: baseName(openNote).replace(/\.md$/i, ""), path: openNote, isDir: false })}
          onSend={() => onSendToChat(relOf(root, openNote))}
          onOpenTitle={openByTitle}
          onClose={onClose}
        />
      ) : (
        <>
          <div className="nt-head">
            <span className="nt-title">Notas</span>
            <span className="spacer" />
            <button title="Nueva carpeta" onClick={() => setDraft({ kind: "folder", parent: base })}><IconFolderPlus size={16} /></button>
            <button title="Nueva nota" onClick={() => setDraft({ kind: "note", parent: base })}><IconNotePlus size={16} /></button>
            <button title="Cerrar notas (Ctrl+Shift+N)" onClick={onClose}>×</button>
          </div>
          <div className="nt-search">
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Buscar notas…" spellCheck={false} />
          </div>
          <div
            className={`nt-tree ${drag && drag.target === base && canDrop(base) ? "drop" : ""}`}
            onContextMenu={(e) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, node: null }); }}
          >
            {draftInput(base, 0)}
            {renderNodes(filterNodes(tree, filter), 0)}
            {!tree.length && !draft && (
              <div className="nt-empty">
                <p>Organiza la información del proyecto en carpetas y notas Markdown.</p>
                <p className="muted small">Escribe <kbd>#</kbd> en el chat para adjuntar una nota a tu mensaje.</p>
                <button className="primary" onClick={() => setDraft({ kind: "folder", parent: base })}>Crear una carpeta</button>
                <button className="ghost" onClick={() => setDraft({ kind: "note", parent: base })}>Crear una nota</button>
              </div>
            )}
          </div>
          <div className="nt-foot muted small" title={NOTES_DIR}>Guardadas en {NOTES_DIR}/</div>
        </>
      )}
      <NotesAssistant currentPath={openNote} onOpenNote={(p) => { setOpenNote(p); reload(); }} />
      {drag && (
        <div className={`nt-ghost ${canDrop(drag.target) ? "ok" : ""}`} style={{ left: drag.x + 14, top: drag.y + 10 }}>
          <span className={`nt-ico ${drag.node.isDir ? "folder" : "note"}`}>{drag.node.isDir ? <IconFolder size={14} /> : <IconNote size={14} />}</span>
          {drag.node.name}
          <span className="nt-ghost-to">
            {canDrop(drag.target) ? `→ ${drag.target === base ? "Notas (raíz)" : baseName(drag.target!)}` : "Suelta sobre una carpeta"}
          </span>
        </div>
      )}
      {menu && (
        <div className="ctx-menu" style={{ left: Math.min(menu.x, window.innerWidth - 220), top: menu.y }} onMouseDown={(e) => e.stopPropagation()}>
          {(() => {
            const n = menu.node;
            const items: [string, () => void][] = [];
            const parent = n ? (n.isDir ? n.path : dirName(n.path)) : base;
            items.push(["Nueva nota", () => { setExpanded((s) => new Set(s).add(parent)); setDraft({ kind: "note", parent }); }]);
            items.push(["Nueva carpeta", () => { setExpanded((s) => new Set(s).add(parent)); setDraft({ kind: "folder", parent }); }]);
            if (n) {
              if (!n.isDir) items.unshift(["Enviar al chat", () => onSendToChat(relOf(root, n.path))]);
              items.push(["Renombrar", () => setDraft({ kind: "rename", path: n.path, isDir: n.isDir })]);
              items.push(["Copiar ruta", () => navigator.clipboard.writeText(relOf(root, n.path))]);
              items.push(["Mover a la papelera", () => remove(n)]);
            }
            return items.map(([label, fn]) => (
              <button key={label} className={label.startsWith("Mover") ? "danger" : ""} onClick={() => { setMenu(null); fn(); }}>{label}</button>
            ));
          })()}
        </div>
      )}
    </aside>
  );
}

function countNotes(n: Node): number {
  return (n.children ?? []).reduce((a, c) => a + (c.isDir ? countNotes(c) : 1), 0);
}
function filterNodes(nodes: Node[], q: string): Node[] {
  if (!q) return nodes;
  const lq = q.toLowerCase();
  return nodes.filter((n) => (n.isDir ? n.name.toLowerCase().includes(lq) || filterNodes(n.children ?? [], q).length > 0 : n.name.toLowerCase().includes(lq)));
}

function NameInput({ value = "", placeholder, onDone }: { value?: string; placeholder?: string; onDone: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => { setTimeout(() => { ref.current?.focus(); ref.current?.select(); }, 20); }, []);
  const finish = (v: string) => { if (!done.current) { done.current = true; onDone(v); } };
  return (
    <input
      ref={ref}
      className="nt-input"
      defaultValue={value}
      placeholder={placeholder}
      onClick={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.target.value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(e.currentTarget.value);
        if (e.key === "Escape") finish(value);
      }}
    />
  );
}

// ───────────────────────── Note editor ─────────────────────────

const stamp = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

function NoteEditor({
  path, onBack, onRenamed, onDelete, onSend, onOpenTitle, onClose,
}: {
  path: string;
  onBack: () => void;
  onRenamed: (p: string) => void;
  onDelete: () => void;
  onSend: () => void;
  onOpenTitle: (t: string) => void;
  onClose: () => void;
}) {
  const ws = useWorkspace()!;
  const root = ws.root;
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const [ready, setReady] = useState(false);
  const [saved, setSaved] = useState(true);
  const [zoom, setZoom] = useState<{ src: string; name: string } | null>(null);
  const lastSaved = useRef("");
  const pending = useRef<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const openTitle = useRef(onOpenTitle);
  openTitle.current = onOpenTitle;
  const dir = dirName(path);
  const title = baseName(path).replace(/\.md$/i, "");

  const save = useCallback(async (v: string) => {
    try {
      await api.writeFile(path, v);
      lastSaved.current = v;
      if (pending.current === v) pending.current = null;
      setSaved(pending.current === null);
    } catch (e) { ws.toast(String(e), "error"); }
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Saves an image next to the note (adjuntos/) and returns its Markdown link. */
  const storeImage = async (name: string, bytes: ArrayBuffer, type?: string) => {
    const ext = (name.match(/\.(\w+)$/)?.[1] ?? type?.split("/")[1] ?? "png").replace("jpeg", "jpg").toLowerCase();
    const generic = !name || /^image\.\w+$/i.test(name);
    const file = generic ? `imagen-${stamp()}-${Math.random().toString(36).slice(2, 5)}.${ext}` : cleanName(name).replace(/\s+/g, "_");
    await api.createPath(joinPath(dir, ASSETS_DIR), true).catch(() => {});
    await api.writeBytes(joinPath(dir, `${ASSETS_DIR}/${file}`), bytes);
    return `![${file.replace(/\.\w+$/, "")}](${ASSETS_DIR}/${file})`;
  };
  /** Inserts images on their own lines at the caret. */
  const insertImages = async (files: { name: string; bytes: ArrayBuffer; type?: string }[]) => {
    const v = view.current;
    if (!v || !files.length) return;
    const links: string[] = [];
    for (const f of files) {
      try { links.push(await storeImage(f.name, f.bytes, f.type)); } catch (e) { ws.toast(String(e), "error"); }
    }
    if (!links.length) return;
    const { from, to } = v.state.selection.main;
    const line = v.state.doc.lineAt(from);
    const before = from > line.from ? "\n" : "";
    const text = before + links.join("\n") + "\n";
    v.dispatch({ changes: { from, to, insert: text }, selection: { anchor: from + text.length } });
    v.focus();
  };
  const imageFiles = (list: FileList | null | undefined) => Array.from(list ?? []).filter((f) => f.type.startsWith("image/"));
  const readFiles = (fs: File[]) => Promise.all(fs.map(async (f) => ({ name: f.name, type: f.type, bytes: await f.arrayBuffer() })));
  const pickImage = async () => {
    const sel = await openDialog({ multiple: true, filters: [{ name: "Imágenes", extensions: ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"] }] });
    const paths = Array.isArray(sel) ? sel : sel ? [sel] : [];
    await insertImages(await Promise.all(paths.map(async (p) => ({ name: baseName(p), bytes: await api.readBytes(p) }))));
  };

  // ── Create the editor once the note is read ──
  useEffect(() => {
    let dead = false;
    (async () => {
      let content = "";
      try { content = (await api.readFile(path)).content; } catch (e) { ws.toast(String(e), "error"); onBack(); return; }
      const port = await previewPort(root).catch(() => 0);
      if (dead || !host.current) return;
      lastSaved.current = content;
      const rootLen = root.replace(/\\/g, "/").split("/").filter(Boolean).length;
      const imageUrl = (src: string) => {
        if (/^(https?|data|blob):/i.test(src)) return src;
        if (!port) return undefined;
        let p: string;
        try { p = decodeURI(src); } catch { p = src; }
        const parts: string[] = [];
        for (const s of (dir.replace(/\\/g, "/") + "/" + p).split("/")) { if (s === "..") parts.pop(); else if (s && s !== ".") parts.push(s); }
        return `http://127.0.0.1:${port}/` + parts.slice(rootLen).map(encodeURIComponent).join("/");
      };
      const v = new EditorView({
        parent: host.current,
        state: EditorState.create({
          doc: content,
          extensions: [
            history(),
            keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
            markdown({ base: markdownLanguage, addKeymap: true }),
            EditorView.lineWrapping,
            cmPlaceholder("Escribe aquí… (## título, - lista, [ ] tarea, [[otra nota]]; pega o arrastra imágenes)"),
            livePreview({
              imageUrl,
              openNote: (t) => openTitle.current(t),
              openUrl: (u) => openLink(u, openUrl),
              zoomImage: (src, alt) => setZoom({ src, name: alt || "imagen" }),
            }),
            EditorView.updateListener.of((u) => {
              if (!u.docChanged) return;
              const text = u.state.doc.toString();
              pending.current = text;
              setSaved(false);
              clearTimeout(timer.current);
              timer.current = window.setTimeout(() => save(text), 500);
            }),
            EditorView.domEventHandlers({
              paste(e) {
                const imgs = imageFiles(e.clipboardData?.files);
                if (!imgs.length) return false;
                e.preventDefault();
                readFiles(imgs).then(insertImages);
                return true;
              },
              drop(e, v) {
                const imgs = imageFiles(e.dataTransfer?.files);
                if (!imgs.length) return false;
                e.preventDefault();
                const pos = v.posAtCoords({ x: e.clientX, y: e.clientY });
                if (pos !== null) v.dispatch({ selection: { anchor: pos } });
                readFiles(imgs).then(insertImages);
                return true;
              },
            }),
          ],
        }),
      });
      view.current = v;
      setReady(true);
      // A new note: caret at the end, ready to type.
      if (!content.replace(/^#.*\n?/, "").trim()) {
        v.dispatch({ selection: { anchor: v.state.doc.length } });
        v.focus();
      }
    })();
    return () => {
      dead = true;
      clearTimeout(timer.current);
      if (pending.current !== null) save(pending.current);
      view.current?.destroy();
      view.current = null;
    };
  }, [path]); // eslint-disable-line react-hooks/exhaustive-deps

  // Someone else (e.g. Claude) edited the note: reload it unless we are typing in it.
  useEffect(() => {
    const v = view.current;
    if (!ready || !v || pending.current !== null || v.hasFocus) return;
    api.readFile(path).then((f) => {
      if (f.content === lastSaved.current || pending.current !== null || v.hasFocus) return;
      lastSaved.current = f.content;
      v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: f.content } });
      pending.current = null;
      clearTimeout(timer.current);
      setSaved(true);
    }).catch(() => {});
  }, [ws.fsVersion]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Toolbar: act on the selection / current line ──
  const lineToggle = (prefix: string, strip: RegExp) => {
    const v = view.current;
    if (!v) return;
    const changes = [];
    const seen = new Set<number>();
    for (const r of v.state.selection.ranges) {
      for (let p = r.from; p <= r.to;) {
        const l = v.state.doc.lineAt(p);
        if (!seen.has(l.from)) {
          seen.add(l.from);
          const m = strip.exec(l.text);
          const had = m && m[0].trim() === prefix.trim();
          changes.push({ from: l.from, to: l.from + (m ? m[0].length : 0), insert: had ? "" : prefix });
        }
        p = l.to + 1;
      }
    }
    v.dispatch({ changes });
    v.focus();
  };
  const wrap = (l: string, r: string) => {
    const v = view.current;
    if (!v) return;
    const { from, to } = v.state.selection.main;
    v.dispatch({ changes: [{ from, insert: l }, { from: to, insert: r }], selection: { anchor: from + l.length, head: to + l.length } });
    v.focus();
  };
  const keep = (e: React.MouseEvent) => e.preventDefault();

  const [renaming, setRenaming] = useState(false);
  const rename = async (raw: string) => {
    setRenaming(false);
    const name = cleanName(raw);
    if (!name || name === title) return;
    const to = joinPath(dir, name + ".md");
    try {
      clearTimeout(timer.current);
      if (pending.current !== null) await save(pending.current);
      await api.renamePath(path, to);
      onRenamed(to);
    } catch (e) { ws.toast(String(e), "error"); }
  };

  const folderLabel = useMemo(() => dir.replace(/\\/g, "/").split(NOTES_DIR)[1]?.replace(/^\//, "").split("/").join(" / ") ?? "", [dir]);
  const LIST_RE = /^\s*([-*+] (\[[ xX]\] )?|\d+\. )/;

  return (
    <div className="nt-editor">
      <div className="nt-head">
        <button title="Volver a las notas" onClick={onBack}>‹</button>
        <div className="nt-path">
          {folderLabel && <span className="nt-crumb">{folderLabel}</span>}
          {renaming ? (
            <NameInput value={title} onDone={rename} />
          ) : (
            <span className="nt-title" onDoubleClick={() => setRenaming(true)} title="Doble clic para renombrar">{title}</span>
          )}
        </div>
        <span className="spacer" />
        <span className={`nt-saved ${saved ? "" : "dirty"}`} title={saved ? "Guardado" : "Guardando…"}>●</span>
        <button title="Cerrar notas (Ctrl+Shift+N)" onClick={onClose}>×</button>
      </div>
      <div className="nt-tools">
        <button title="Título" onMouseDown={keep} onClick={() => lineToggle("## ", /^#{1,6}\s/)}>H</button>
        <button title="Negrita" onMouseDown={keep} onClick={() => wrap("**", "**")}><b>B</b></button>
        <button title="Lista" onMouseDown={keep} onClick={() => lineToggle("- ", LIST_RE)}>•</button>
        <button title="Tarea" onMouseDown={keep} onClick={() => lineToggle("- [ ] ", LIST_RE)}>☐</button>
        <button title="Enlace a otra nota [[ ]]" onMouseDown={keep} onClick={() => wrap("[[", "]]")}>[[ ]]</button>
        <button title="Insertar imagen (también puedes pegarla o arrastrarla)" onMouseDown={keep} onClick={pickImage}><IconImage size={15} /></button>
        <span className="spacer" />
        <button className="nt-send" title="Adjuntar esta nota al mensaje del chat activo" onClick={onSend}><IconSend size={13} /> Enviar al chat</button>
        <button title="Mover la nota a la papelera" className="danger-hover" onClick={onDelete}><IconTrash size={15} /></button>
      </div>
      <div className="nt-body nt-cm" ref={host} />
      {zoom && <Lightbox src={zoom.src} name={zoom.name} onClose={() => setZoom(null)} />}
    </div>
  );
}
