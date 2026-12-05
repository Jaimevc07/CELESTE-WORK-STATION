import { useState } from "react";
import { api, joinPath, type GitFile } from "../lib/api";
import { useWorkspace } from "./ctx";
import { fileIcon } from "./icons";

const LABEL: Record<string, string> = { M: "Modificado", A: "Añadido", D: "Eliminado", R: "Renombrado", U: "Sin seguimiento", C: "Copiado" };

export function GitPanel() {
  const ws = useWorkspace()!;
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const st = ws.git;

  const run = async (label: string, args: string[], okMsg?: string) => {
    setBusy(label);
    const r = await api.git(ws.root, args);
    setBusy(null);
    ws.refreshGit();
    if (!r.ok) ws.toast((r.stderr || r.stdout).trim() || `git ${args[0]} falló`, "error");
    else if (okMsg) ws.toast(okMsg);
    return r.ok;
  };

  if (!st) return <div className="panel-empty muted">Cargando…</div>;
  if (!st.isRepo)
    return (
      <div className="panel-empty">
        <p className="muted">Esta carpeta no es un repositorio Git.</p>
        <button className="btn" onClick={() => run("init", ["init"], "Repositorio inicializado")}>Inicializar repositorio</button>
      </div>
    );

  const staged = st.files.filter((f) => f.index !== " " && f.index !== "?");
  const changes = st.files.filter((f) => f.worktree !== " " || f.index === "?");

  const commit = async () => {
    if (!msg.trim()) return;
    if (!staged.length) {
      // Like VS Code's smart commit: stage everything when nothing is staged.
      if (!(await run("add", ["add", "-A"]))) return;
    }
    if (await run("commit", ["commit", "-m", msg.trim()], "Commit creado")) setMsg("");
  };

  const discard = async (f: GitFile) => {
    if (!confirm(`¿Descartar los cambios de ${f.path}? No se puede deshacer.`)) return;
    if (f.index === "?") await run("clean", ["clean", "-f", "--", f.path]);
    else await run("restore", ["restore", "--", f.path]);
  };

  const Row = ({ f, stagedList }: { f: GitFile; stagedList: boolean }) => {
    const letter = stagedList ? f.index : f.index === "?" ? "U" : f.worktree;
    const name = f.path.replace(/\/$/, "").split("/").pop()!;
    const dir = f.path.slice(0, f.path.length - name.length);
    return (
      <div className={`git-row git-${letter}`} onClick={() => (letter === "D" ? null : ws.openDiff(joinPath(ws.root, f.path)))} title={`${LABEL[letter] ?? letter} · ${f.path}`}>
        {fileIcon(name)}
        <span className="sr-name">{name}</span>
        <span className="sr-dir">{dir}</span>
        <span className="git-row-actions" onClick={(e) => e.stopPropagation()}>
          <button title="Abrir archivo" onClick={() => ws.openFile(joinPath(ws.root, f.path))}>↗</button>
          {stagedList ? (
            <button title="Quitar del stage" onClick={() => run("unstage", ["restore", "--staged", "--", f.path])}>−</button>
          ) : (
            <>
              <button title="Descartar cambios" onClick={() => discard(f)}>↺</button>
              <button title="Añadir al stage" onClick={() => run("stage", ["add", "--", f.path])}>＋</button>
            </>
          )}
        </span>
        <span className="git-letter">{letter}</span>
      </div>
    );
  };

  return (
    <div className="git-panel">
      <div className="branch-row">
        <span className="branch">⑂ {st.branch ?? "(sin rama)"}</span>
        {(st.ahead > 0 || st.behind > 0) && <span className="muted small">↑{st.ahead} ↓{st.behind}</span>}
        <span className="spacer" />
        <button className="btn-sm ghost" disabled={!!busy} onClick={() => run("pull", ["pull", "--ff-only"], "Pull completado")} title="git pull">
          {busy === "pull" ? "…" : "↓ Pull"}
        </button>
        <button className="btn-sm ghost" disabled={!!busy} onClick={() => run("push", st.upstream ? ["push"] : ["push", "-u", "origin", st.branch ?? "HEAD"], "Push completado")} title="git push">
          {busy === "push" ? "…" : "↑ Push"}
        </button>
      </div>
      <textarea
        className="commit-msg"
        placeholder={`Mensaje del commit (Ctrl+Enter para hacer commit en "${st.branch ?? ""}")`}
        value={msg}
        onChange={(e) => setMsg(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && e.ctrlKey && commit()}
      />
      <button className="btn full" disabled={!msg.trim() || !!busy || !st.files.length} onClick={commit}>
        {busy === "commit" ? "Haciendo commit…" : staged.length ? `Commit (${staged.length})` : "Commit de todos los cambios"}
      </button>

      {staged.length > 0 && (
        <div className="git-section">
          <div className="git-section-head">
            Preparados <span className="count">{staged.length}</span>
            <span className="spacer" />
            <button title="Quitar todo del stage" onClick={() => run("unstage", ["reset", "-q"])}>−</button>
          </div>
          {staged.map((f) => <Row key={"s" + f.path} f={f} stagedList />)}
        </div>
      )}
      <div className="git-section">
        <div className="git-section-head">
          Cambios <span className="count">{changes.length}</span>
          <span className="spacer" />
          {changes.length > 0 && <button title="Añadir todo al stage" onClick={() => run("stage", ["add", "-A"])}>＋</button>}
        </div>
        {changes.map((f) => <Row key={"c" + f.path} f={f} stagedList={false} />)}
        {!changes.length && !staged.length && <div className="muted small pad">Sin cambios pendientes.</div>}
      </div>
    </div>
  );
}
