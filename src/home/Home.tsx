import { useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { documentDir } from "@tauri-apps/api/path";
import { AsciiBackground } from "./AsciiBackground";
import { api, hueOf, initials, timeAgo, type Project, type SetupStatus } from "../lib/api";
import { Setup, planName } from "./Setup";

type Modal = null | "new" | "repo" | "all";

export function Home() {
  const [projects, setProjects] = useState<Project[]>([]);
  const [modal, setModal] = useState<Modal>(null);
  const [loaded, setLoaded] = useState(false);
  // Claude Code + session check; the home grid waits until both are in place.
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  useEffect(() => {
    api.setupStatus().then(setSetup).catch(() => {});
    const onFocus = () => api.setupStatus().then(setSetup).catch(() => {});
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  const gate = !!setup && (!setup.installed || !setup.loggedIn);

  useEffect(() => {
    const refresh = () => api.listProjects().then((p) => { setProjects(p); setLoaded(true); });
    refresh();
    const un = listen("projects-changed", refresh);
    return () => void un.then((f) => f());
  }, []);

  const openProject = (p: Project) => api.openProjectWindow(p.id);

  const last = projects[0];
  const rest = projects.slice(1);
  // Second row: up to 3 cards. With more than 3 remaining, show 2 and a "+N" card.
  const overflow = rest.length > 3;
  const row2 = overflow ? rest.slice(0, 2) : rest;

  return (
    <div className="home">
      <div className="bg">
        <AsciiBackground />
      </div>
      {setup && !gate && (
        <button className="acct-chip" onClick={() => setSetupOpen(true)} title={`${setup.email ?? ""}
Claude Code ${setup.version ?? ""}`}>
          <span className="acct-dot" />
          Claude · {planName(setup)}
        </button>
      )}
      {setupOpen && setup && (
        <div className="setup-overlay" onMouseDown={(e) => e.target === e.currentTarget && setSetupOpen(false)}>
          <Setup status={setup} onStatus={setSetup} onClose={() => setSetupOpen(false)} />
        </div>
      )}
      {gate ? (
        <div className="home-glass">
          <Setup status={setup} onStatus={setSetup} />
        </div>
      ) : (
      <div className="home-glass">
        <div className="home-head">
          <Typewriter />
        </div>

        <div className="grid">
          <ActionCard icon="✦" title="New Project" sub="Crear una carpeta nueva" onClick={() => setModal("new")} />
          <ActionCard icon="⊞" title="Add Repo" sub="Clonar desde Git o abrir una carpeta" onClick={() => setModal("repo")} />
          {last ? (
            <ProjectCard p={last} highlight onOpen={openProject} />
          ) : (
            <div className="hcard empty">
              <span className="hcard-sub">{loaded ? "Aún no hay proyectos.\nCrea uno o añade un repositorio." : "Cargando…"}</span>
            </div>
          )}

          {row2.map((p) => <ProjectCard key={p.id} p={p} onOpen={openProject} />)}
          {overflow && (
            <button className="hcard more" onClick={() => setModal("all")}>
              <span className="more-n">+{rest.length - 2}</span>
              <span className="hcard-sub">proyectos más</span>
              <span className="more-stack">
                {rest.slice(2, 6).map((p) => (
                  <span key={p.id} className="p-av" style={{ "--h": hueOf(p.name) } as React.CSSProperties}>{initials(p.name)}</span>
                ))}
              </span>
            </button>
          )}
        </div>
      </div>
      )}

      {modal === "new" && <NewProjectModal onClose={() => setModal(null)} onDone={openProject} />}
      {modal === "repo" && <AddRepoModal onClose={() => setModal(null)} onDone={openProject} />}
      {modal === "all" && <AllProjectsModal projects={projects} onClose={() => setModal(null)} onOpen={openProject} />}
    </div>
  );
}

const CODE_LINES = [
  'const idea = await claude.ask("¿qué construimos hoy?");',
  "git commit -m \"feat: algo increíble\"",
  "npm run dev   # localhost:5173 listo",
  "fn main() { println!(\"Hola, Sol&Cielo\"); }",
  "SELECT * FROM proyectos WHERE estado = 'activo';",
  "claude \"refactoriza el módulo de pagos\"",
  "export default function App() { return <Celeste /> }",
];

/** Types a line of code, pauses, erases it and moves on to the next one. */
function Typewriter() {
  const [text, setText] = useState("");
  useEffect(() => {
    let line = 0, i = 0, deleting = false;
    let t: number;
    const step = () => {
      const full = CODE_LINES[line];
      if (!deleting) {
        i++;
        setText(full.slice(0, i));
        if (i === full.length) { deleting = true; t = window.setTimeout(step, 1700); return; }
        t = window.setTimeout(step, 38 + Math.random() * 55);
      } else {
        i--;
        setText(full.slice(0, i));
        if (i === 0) { deleting = false; line = (line + 1) % CODE_LINES.length; t = window.setTimeout(step, 400); return; }
        t = window.setTimeout(step, 18);
      }
    };
    t = window.setTimeout(step, 500);
    return () => clearTimeout(t);
  }, []);
  return (
    <div className="typewriter" aria-hidden>
      <span className="tw-prompt">›</span>
      <span className="tw-text">{text}</span>
      <span className="tw-caret" />
    </div>
  );
}

function ActionCard({ icon, title, sub, onClick }: { icon: string; title: string; sub: string; onClick: () => void }) {
  return (
    <button className="hcard action" onClick={onClick}>
      <span className="hcard-icon">{icon}</span>
      <span className="hcard-title">{title}</span>
      <span className="hcard-sub">{sub}</span>
    </button>
  );
}

/** Project tile: a folder illustration with sheets peeking out, name and details below. */
function ProjectCard({ p, highlight, onOpen }: { p: Project; highlight?: boolean; onOpen: (p: Project) => void }) {
  const chats = p.tabs.length;
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  // Close the menu on any outside click, Escape, scroll or window resize.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("wheel", close);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("wheel", close);
    };
  }, [menu]);

  return (
    <>
    <button
      className={`ptile ${highlight ? "last" : ""}`}
      onClick={() => onOpen(p)}
      onContextMenu={(e) => {
        e.preventDefault();
        setMenu({ x: Math.min(e.clientX, window.innerWidth - 230), y: Math.min(e.clientY, window.innerHeight - 110) });
      }}
      title={`${p.path}\nClic derecho para más opciones`}
      style={{ "--h": hueOf(p.name) } as React.CSSProperties}
    >
      {highlight && <span className="p-chip">Último abierto</span>}
      <span className="pfolder">
        <span className="pf-back" />
        <span className="pf-paper s1" />
        <span className="pf-paper s2" />
        <span className="pf-front">
          <span className="p-av">{initials(p.name)}</span>
        </span>
      </span>
      <span className="p-name">{p.name}</span>
      <span className="p-meta">
        {chats === 0 ? "Sin chats" : `${chats} ${chats === 1 ? "chat" : "chats"}`} · {timeAgo(p.lastOpened)}
      </span>
    </button>
    {menu && (
      <div className="ctx-menu" style={{ left: menu.x, top: menu.y }} onMouseDown={(e) => e.stopPropagation()}>
        <button onClick={() => { setMenu(null); onOpen(p); }}>Entrar al proyecto</button>
        <button className="danger" onClick={() => { setMenu(null); api.removeProject(p.id); }}>Quitar de la vista</button>
        <div className="ctx-note">No borra los archivos del proyecto.</div>
      </div>
    )}
    </>
  );
}

function ModalShell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="ghost" onClick={onClose}>×</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function useDefaultParent() {
  const [parent, setParent] = useState("");
  useEffect(() => {
    api.listProjects().then(async (ps) => {
      const p = ps[0]?.path;
      if (p) setParent(p.replace(/[\\/][^\\/]+[\\/]?$/, ""));
      else setParent(await documentDir());
    });
  }, []);
  return [parent, setParent] as const;
}

async function pickFolder(): Promise<string | null> {
  const r = await open({ directory: true, multiple: false });
  return typeof r === "string" ? r : null;
}

function NewProjectModal({ onClose, onDone }: { onClose: () => void; onDone: (p: Project) => void }) {
  const [name, setName] = useState("");
  const [parent, setParent] = useDefaultParent();
  const [git, setGit] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const create = async () => {
    setBusy(true);
    setErr("");
    try {
      const p = await api.createProject(parent, name, git);
      onClose();
      onDone(p);
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="Nuevo proyecto" onClose={onClose}>
      <label className="field">
        <span>Nombre</span>
        <input autoFocus value={name} placeholder="mi-pagina-web" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && name && create()} />
      </label>
      <label className="field">
        <span>Ubicación</span>
        <div className="row">
          <input value={parent} onChange={(e) => setParent(e.target.value)} />
          <button className="ghost" onClick={async () => { const f = await pickFolder(); if (f) setParent(f); }}>Elegir…</button>
        </div>
      </label>
      {name && <div className="muted small">Se creará: {parent.replace(/[\\/]$/, "")}\{name}</div>}
      <label className="check">
        <input type="checkbox" checked={git} onChange={(e) => setGit(e.target.checked)} /> Inicializar repositorio Git
      </label>
      {err && <div className="notice error">{err}</div>}
      <div className="modal-foot">
        <button className="ghost" onClick={onClose}>Cancelar</button>
        <button className="primary" disabled={!name.trim() || !parent || busy} onClick={create}>{busy ? "Creando…" : "Crear y abrir"}</button>
      </div>
    </ModalShell>
  );
}

function AddRepoModal({ onClose, onDone }: { onClose: () => void; onDone: (p: Project) => void }) {
  const [tab, setTab] = useState<"clone" | "local">("clone");
  const [url, setUrl] = useState("");
  const [parent, setParent] = useDefaultParent();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const clone = async () => {
    setBusy(true);
    setErr("");
    try {
      const p = await api.cloneRepo(url, parent);
      onClose();
      onDone(p);
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(false);
    }
  };

  const local = async () => {
    const f = await pickFolder();
    if (!f) return;
    try {
      const p = await api.addFolder(f);
      onClose();
      onDone(p);
    } catch (e) {
      setErr(String(e));
    }
  };

  return (
    <ModalShell title="Añadir repositorio" onClose={onClose}>
      <div className="segmented">
        <button className={tab === "clone" ? "on" : ""} onClick={() => setTab("clone")}>Clonar desde URL</button>
        <button className={tab === "local" ? "on" : ""} onClick={() => setTab("local")}>Carpeta local</button>
      </div>
      {tab === "clone" ? (
        <>
          <label className="field">
            <span>URL del repositorio</span>
            <input autoFocus value={url} placeholder="https://github.com/usuario/repo.git" onChange={(e) => setUrl(e.target.value)} onKeyDown={(e) => e.key === "Enter" && url && clone()} />
          </label>
          <label className="field">
            <span>Clonar en</span>
            <div className="row">
              <input value={parent} onChange={(e) => setParent(e.target.value)} />
              <button className="ghost" onClick={async () => { const f = await pickFolder(); if (f) setParent(f); }}>Elegir…</button>
            </div>
          </label>
          {err && <div className="notice error">{err}</div>}
          <div className="modal-foot">
            <button className="ghost" onClick={onClose}>Cancelar</button>
            <button className="primary" disabled={!url.trim() || !parent || busy} onClick={clone}>{busy ? "Clonando…" : "Clonar y abrir"}</button>
          </div>
        </>
      ) : (
        <>
          <p className="muted">Elige una carpeta de tu equipo (un repositorio o cualquier proyecto) para trabajarla con Claude.</p>
          {err && <div className="notice error">{err}</div>}
          <div className="modal-foot">
            <button className="ghost" onClick={onClose}>Cancelar</button>
            <button className="primary" onClick={local}>Elegir carpeta…</button>
          </div>
        </>
      )}
    </ModalShell>
  );
}

function AllProjectsModal({ projects, onClose, onOpen }: { projects: Project[]; onClose: () => void; onOpen: (p: Project) => void }) {
  const [q, setQ] = useState("");
  const list = useMemo(
    () => projects.filter((p) => (p.name + " " + p.path).toLowerCase().includes(q.toLowerCase())),
    [projects, q],
  );
  return (
    <ModalShell title={`Todos los proyectos (${projects.length})`} onClose={onClose}>
      <input autoFocus className="search" placeholder="Buscar proyecto…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="plist">
        {list.map((p) => (
          <div key={p.id} className="prow" onClick={() => { onClose(); onOpen(p); }}>
            <span className="avatar sm" style={{ "--h": hueOf(p.name) } as React.CSSProperties}>{initials(p.name)}</span>
            <div className="prow-main">
              <b>{p.name}</b>
              <span className="muted small">{p.path}</span>
            </div>
            <span className="muted small">{timeAgo(p.lastOpened)}</span>
            <button
              className="ghost tiny"
              title="Quitar de la lista (no borra archivos)"
              onClick={(e) => {
                e.stopPropagation();
                if (confirm(`¿Quitar "${p.name}" de la lista? Los archivos no se borran.`)) api.removeProject(p.id);
              }}
            >
              Quitar
            </button>
          </div>
        ))}
        {!list.length && <div className="muted">Sin resultados</div>}
      </div>
    </ModalShell>
  );
}
