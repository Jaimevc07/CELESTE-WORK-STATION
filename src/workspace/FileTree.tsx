import { useEffect, useState } from "react";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { api, baseName, dirName, joinPath, normPath, relativeTo, type DirEntry } from "../lib/api";
import { useWorkspace } from "./ctx";
import { fileIcon } from "./icons";
import { folderIconUrl } from "./symbols";

type Menu = { x: number; y: number; entry: DirEntry | null } | null;

/** Folder icon from the Symbols theme (special folders like src/, components/ get their own). */
const FolderIcon = ({ name }: { name: string }) => <img className="ficon sym" src={folderIconUrl(name)} alt="" draggable={false} />;
type Draft = { parent: string; dir: boolean } | null;

export function FileTree({ activePath }: { activePath?: string | null }) {
  const ws = useWorkspace()!;
  const [expanded, setExpanded] = useState<Set<string>>(new Set([normPath(ws.root)]));
  const [menu, setMenu] = useState<Menu>(null);
  const [draft, setDraft] = useState<Draft>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  const toggle = (p: string) =>
    setExpanded((s) => {
      const n = new Set(s);
      const k = normPath(p);
      n.has(k) ? n.delete(k) : n.add(k);
      return n;
    });

  // Git decorations: relative path → status letter.
  const gitMap = new Map<string, string>();
  const gitDirs = new Set<string>();
  for (const f of ws.git?.files ?? []) {
    const letter = f.index === "?" ? "U" : f.worktree !== " " ? f.worktree : f.index;
    const rel = f.path.replace(/\/$/, "").toLowerCase();
    gitMap.set(rel, letter);
    const segs = rel.split("/");
    for (let i = 1; i < segs.length; i++) gitDirs.add(segs.slice(0, i).join("/"));
  }

  // Reveal the open file: expand every folder between the root and it.
  useEffect(() => {
    if (!activePath) return;
    const root = normPath(ws.root), target = normPath(activePath);
    if (!target.startsWith(root)) return;
    setExpanded((s) => {
      const n = new Set(s);
      let d = normPath(dirName(activePath));
      while (d.length > root.length && d.startsWith(root)) {
        n.add(d);
        d = normPath(dirName(d));
      }
      return n.size === s.size ? s : n;
    });
  }, [activePath, ws.root]);

  useEffect(() => {
    const close = () => setMenu(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, []);

  const createIn = (parent: string, dir: boolean) => {
    setExpanded((s) => new Set(s).add(normPath(parent)));
    setDraft({ parent, dir });
  };

  const commitDraft = async (name: string) => {
    const d = draft;
    setDraft(null);
    if (!d || !name.trim()) return;
    const path = joinPath(d.parent, name.trim());
    try {
      await api.createPath(path, d.dir);
      if (!d.dir) ws.openFile(path);
    } catch (e) {
      ws.toast(String(e), "error");
    }
  };

  const commitRename = async (from: string, name: string) => {
    setRenaming(null);
    if (!name.trim() || name === baseName(from)) return;
    try {
      await api.renamePath(from, joinPath(dirName(from), name.trim()));
    } catch (e) {
      ws.toast(String(e), "error");
    }
  };

  const remove = async (e: DirEntry) => {
    if (!confirm(`¿Mover "${e.name}" a la papelera de reciclaje?`)) return;
    try {
      await api.trashPath(e.path);
    } catch (err) {
      ws.toast(String(err), "error");
    }
  };

  return (
    <div
      className="tree"
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: e.clientX, y: e.clientY, entry: null });
      }}
    >
      <div className="panel-actions">
        <button title="Nuevo archivo" onClick={() => createIn(ws.root, false)}>＋ Archivo</button>
        <button title="Nueva carpeta" onClick={() => createIn(ws.root, true)}>＋ Carpeta</button>
        <button title="Contraer todo" onClick={() => setExpanded(new Set([normPath(ws.root)]))}>⊟</button>
      </div>
      <Dir
        path={ws.root}
        depth={0}
        expanded={expanded}
        toggle={toggle}
        activePath={activePath}
        gitMap={gitMap}
        gitDirs={gitDirs}
        draft={draft}
        commitDraft={commitDraft}
        renaming={renaming}
        commitRename={commitRename}
        onCreate={createIn}
        onMenu={(e, entry) => {
          e.preventDefault();
          e.stopPropagation();
          setMenu({ x: e.clientX, y: e.clientY, entry });
        }}
      />
      {menu && (
        <div className="ctx-menu" style={{ left: menu.x, top: menu.y }} onClick={(e) => e.stopPropagation()}>
          {(() => {
            const e = menu.entry;
            const parent = e ? (e.isDir ? e.path : dirName(e.path)) : ws.root;
            const items: [string, () => void][] = [
              ["Nuevo archivo", () => createIn(parent, false)],
              ["Nueva carpeta", () => createIn(parent, true)],
            ];
            if (e) {
              if (!e.isDir) items.unshift(["Abrir", () => ws.openFile(e.path)]);
              if (!e.isDir) items.splice(1, 0, ["Ver cambios (Git)", () => ws.openDiff(e.path)]);
              if (ws.openBrowser && (e.isDir || /\.(html?|svg)$/i.test(e.path)))
                items.splice(e.isDir ? 0 : 1, 0, ["Previsualizar en el navegador", () => ws.openBrowser?.({ file: e.path })]);
              items.push(
                ["Mencionar en el chat", () => ws.insertInChat(`@${relativeTo(ws.root, e.path)}${e.isDir ? "/" : ""} `)],
                ["Renombrar", () => setRenaming(normPath(e.path))],
                ["Copiar ruta", () => navigator.clipboard.writeText(e.path)],
                ["Copiar ruta relativa", () => navigator.clipboard.writeText(relativeTo(ws.root, e.path))],
                ["Mostrar en el Explorador", () => revealItemInDir(e.path)],
                ["Mover a la papelera", () => remove(e)],
              );
            }
            return items.map(([label, fn]) => (
              <button key={label} className={label.startsWith("Mover") ? "danger" : ""} onClick={() => { setMenu(null); fn(); }}>
                {label}
              </button>
            ));
          })()}
        </div>
      )}
    </div>
  );
}

interface DirProps {
  path: string;
  depth: number;
  expanded: Set<string>;
  toggle: (p: string) => void;
  activePath?: string | null;
  gitMap: Map<string, string>;
  gitDirs: Set<string>;
  draft: Draft;
  commitDraft: (name: string) => void;
  renaming: string | null;
  commitRename: (from: string, name: string) => void;
  onMenu: (e: React.MouseEvent, entry: DirEntry) => void;
  onCreate: (parent: string, dir: boolean) => void;
}

function Dir(props: DirProps) {
  const ws = useWorkspace()!;
  const { path, depth, expanded } = props;
  const [entries, setEntries] = useState<DirEntry[] | null>(null);
  const key = normPath(path);

  // Reload when first shown and whenever the watcher touches this directory.
  const touched = ws.changedDirs.has(key);
  useEffect(() => {
    api.readDir(path).then(setEntries).catch((e) => { setEntries([]); ws.toast(`No se pudo leer ${path}: ${e}`, "error"); });
  }, [path, touched ? ws.fsVersion : 0]);

  // --d drives both the indent and the vertical guide lines (see .tree-row in styles.css).
  const pad = (d: number) => ({ "--d": d } as React.CSSProperties);

  return (
    <>
      {props.draft && normPath(props.draft.parent) === key && (
        <div className="tree-row" style={pad(depth)}>
          <span className="tree-icon">{props.draft.dir ? <FolderIcon name="" /> : fileIcon("nuevo")}</span>
          <input
            className="tree-input"
            autoFocus
            placeholder={props.draft.dir ? "nombre-carpeta" : "archivo.ts"}
            onBlur={(e) => props.commitDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") (e.target as HTMLInputElement).blur();
              if (e.key === "Escape") props.commitDraft("");
            }}
          />
        </div>
      )}
      {entries?.map((e) => {
        const k = normPath(e.path);
        const open = expanded.has(k);
        const rel = relativeTo(ws.root, e.path).toLowerCase();
        const git = e.isDir ? (props.gitDirs.has(rel) ? "•" : "") : props.gitMap.get(rel) ?? "";
        const active = props.activePath && normPath(props.activePath) === k;
        return (
          <div key={e.path}>
            <div
              className={`tree-row ${active ? "active" : ""} git-${git === "•" ? "dir" : git}`}
              style={pad(depth)}
              onClick={() => (e.isDir ? props.toggle(e.path) : ws.openFile(e.path))}
              onContextMenu={(ev) => props.onMenu(ev, e)}
              draggable
              onDragStart={(ev) => ev.dataTransfer.setData("text/plain", `@${relativeTo(ws.root, e.path)} `)}
              title={relativeTo(ws.root, e.path)}
            >
              <span className={`tree-icon ${e.isDir ? "dir" : ""} ${open ? "open" : ""}`}>{e.isDir ? <FolderIcon name={e.name} /> : fileIcon(e.name)}</span>
              {props.renaming === k ? (
                <input
                  className="tree-input"
                  autoFocus
                  defaultValue={e.name}
                  onClick={(ev) => ev.stopPropagation()}
                  onFocus={(ev) => ev.target.setSelectionRange(0, e.isDir ? e.name.length : e.name.lastIndexOf(".") > 0 ? e.name.lastIndexOf(".") : e.name.length)}
                  onBlur={(ev) => props.commitRename(e.path, ev.target.value)}
                  onKeyDown={(ev) => {
                    if (ev.key === "Enter") (ev.target as HTMLInputElement).blur();
                    if (ev.key === "Escape") props.commitRename(e.path, e.name);
                  }}
                />
              ) : (
                <span className="tree-name">{e.name}</span>
              )}
              {e.isDir && props.renaming !== k && (
                <span className="tree-actions" onClick={(ev) => ev.stopPropagation()}>
                  <button title="Nuevo archivo aquí" onClick={() => props.onCreate(e.path, false)}>＋</button>
                  <button title="Nueva carpeta aquí" onClick={() => props.onCreate(e.path, true)}>
                    <FolderIcon name="" />
                  </button>
                </span>
              )}
              {git && <span className="git-badge">{git}</span>}
            </div>
            {e.isDir && open && <Dir {...props} path={e.path} depth={depth + 1} />}
          </div>
        );
      })}
    </>
  );
}
