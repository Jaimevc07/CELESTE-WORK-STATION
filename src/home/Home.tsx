import { DotFieldBackground } from "./DotFieldBackground";
import { IconGear } from "../ui/icons";
import { SettingsDialog } from "../workspace/SettingsDialog";
import { useTheme } from "../lib/theme";
import { useEffect, useMemo, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { open } from "@tauri-apps/plugin-dialog";
import { documentDir, homeDir } from "@tauri-apps/api/path";
import { AsciiBackground } from "./AsciiBackground";
import { api, hueOf, timeAgo, type Project, type SetupStatus } from "../lib/api";
import { Setup, planName } from "./Setup";
import { checkForUpdate, installUpdate, useUpdate } from "../lib/updater";
import { toneOf, useUsage } from "../lib/usage";
import { UsageDetails, UsagePopover } from "../ui/UsagePanel";
import { ActivityGraph } from "./ActivityGraph";

type Modal = null | "new" | "repo" | "all";

export function Home() {
  const [theme] = useTheme();
  const [projects, setProjects] = useState<Project[]>([]);
  const [modal, setModal] = useState<Modal>(null);
  const [loaded, setLoaded] = useState(false);
  // Claude Code + session check; the home grid waits until both are in place.
  const [setup, setSetup] = useState<SetupStatus | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  // Settings without a project: Git/MCP sections run against the user's home folder.
  const [settingsRoot, setSettingsRoot] = useState<string | null>(null);
  const openSettings = () => homeDir().then(setSettingsRoot).catch(() => setSettingsRoot("."));
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.ctrlKey && e.key === ",") { e.preventDefault(); openSettings(); } };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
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
  // Below the cards: a compact list of up to 3 other repos, then "+N" for the rest.
  const recent = rest.slice(0, 3);
  const extra = rest.length - recent.length;

  return (
    <div className="home">
      <div className="bg">
        {theme === "dark" ? <AsciiBackground /> : <DotFieldBackground />}
      </div>
      <button className="home-gear" onClick={openSettings} title="Ajustes (Ctrl+,)" aria-label="Ajustes">
        <IconGear size={18} />
      </button>
      {settingsRoot && <SettingsDialog root={settingsRoot} isRepo={false} global onClose={() => setSettingsRoot(null)} />}
      <div className="home-tr">
        {setup?.loggedIn && !gate && <HomeUsage />}
        {setup && !gate && <AccountChip setup={setup} onManage={() => setSetupOpen(true)} />}
      </div>
      <UpdateChip />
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

        </div>

        {recent.length > 0 && (
          <div className="recent">
            <div className="recent-head">
              <span>Recientes</span>
              <button className="recent-all" onClick={() => setModal("all")}>Ver todos ({projects.length})</button>
            </div>
            {recent.map((p) => <RecentRow key={p.id} p={p} onOpen={openProject} />)}
            {extra > 0 && (
              <button className="recent-row more" onClick={() => setModal("all")}>
                <span className="recent-name">+{extra} {extra === 1 ? "repo más" : "repos más"}</span>
                <span className="recent-time">Ver todos ›</span>
              </button>
            )}
          </div>
        )}
        {projects.length > 0 && <ActivityGraph projects={projects} />}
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

/** One line in the "Recientes" list under the cards. */
function RecentRow({ p, onOpen }: { p: Project; onOpen: (p: Project) => void }) {
  const chats = p.tabs.length;
  return (
    <button className="recent-row" onClick={() => onOpen(p)} title={p.path}>
      <span className="recent-name">{p.name}</span>
      <span className="recent-path">{p.path}</span>
      <span className="recent-time">
        {chats === 0 ? "Sin chats" : `${chats} ${chats === 1 ? "chat" : "chats"}`} · {timeAgo(p.lastOpened)}
      </span>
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
        <span className="pf-front" />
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

/** "Ver todos": a Ctrl+P-style popup listing every repo, with search and keyboard navigation. */
function AllProjectsModal({ projects, onClose, onOpen }: { projects: Project[]; onClose: () => void; onOpen: (p: Project) => void }) {
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? projects.filter((p) => (p.name + " " + p.path).toLowerCase().includes(needle)) : projects;
  }, [projects, q]);
  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(".palette-item.sel")?.scrollIntoView({ block: "nearest" });
  }, [sel]);
  const choose = (p?: Project) => {
    if (!p) return;
    onClose();
    onOpen(p);
  };
  return (
    <div className="palette-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="palette repo-pal">
        <input
          autoFocus
          placeholder={`Buscar entre ${projects.length} repos…`}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") onClose();
            else if (e.key === "ArrowDown") { e.preventDefault(); setSel((i) => Math.min(list.length - 1, i + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setSel((i) => Math.max(0, i - 1)); }
            else if (e.key === "Enter") choose(list[sel]);
          }}
        />
        <div className="palette-list" ref={listRef}>
          {list.map((p, i) => (
            <div
              key={p.id}
              className={`palette-item repo-item ${i === sel ? "sel" : ""}`}
              onMouseEnter={() => setSel(i)}
              onMouseDown={(e) => { e.preventDefault(); choose(p); }}
            >
              <span className="pi-label">{p.name}</span>
              <span className="pi-hint">{p.path}</span>
              <span className="repo-time">{timeAgo(p.lastOpened)}</span>
              <button
                className="repo-x"
                title="Quitar de la lista (no borra archivos)"
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (confirm(`¿Quitar "${p.name}" de la lista? Los archivos no se borran.`)) api.removeProject(p.id);
                }}
              >
                ×
              </button>
            </div>
          ))}
          {!list.length && <div className="palette-empty">Sin resultados</div>}
        </div>
        <div className="ntp-foot">
          <span><kbd>↑</kbd><kbd>↓</kbd> navegar</span>
          <span><kbd>Enter</kbd> abrir</span>
          <span><kbd>Esc</kbd> cerrar</span>
        </div>
      </div>
    </div>
  );
}

/** Checks once at startup (installed app only) and offers the update in a corner chip. */
function UpdateChip() {
  const st = useUpdate();
  useEffect(() => { if (!import.meta.env.DEV) checkForUpdate(); }, []);
  if (st.phase === "available")
    return <button className="upd-chip" onClick={installUpdate} title={st.notes ?? ""}><span className="upd-dot" />Nueva versión v{st.version} · Actualizar</button>;
  if (st.phase === "downloading")
    return <span className="upd-chip busy">Descargando v{st.version}{st.total ? ` · ${Math.round((st.done / st.total) * 100)}%` : "…"}</span>;
  if (st.phase === "ready") return <span className="upd-chip busy">Reiniciando…</span>;
  return null;
}

/** Plan usage at a glance (session + week); opens the detailed panel. */
function HomeUsage() {
  const { rate, loading, refresh } = useUsage();
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const bar = (label: string, u?: number) => {
    if (u == null) return null;
    const pct = Math.round(u * 100);
    return (
      <span className="hu-item">
        <span className="hu-label">{label}</span>
        <span className={`hu-bar ${toneOf(pct)}`}><span style={{ width: `${Math.min(100, pct)}%` }} /></span>
        <span className="hu-pct">{pct}%</span>
      </span>
    );
  };
  return (
    <>
      <button ref={btn} className={`home-usage ${open ? "open" : ""}`} onClick={() => setOpen((o) => !o)} title="Uso de tu plan de Claude">
        {rate ? <>{bar("Sesión", rate.fiveHour?.utilization)}{bar("Semana", rate.sevenDay?.utilization)}</> : <span className="hu-label">Uso…</span>}
        <span className="hu-caret">▾</span>
      </button>
      {open && btn.current && (
        <UsagePopover anchor={btn.current} place="below" onClose={() => setOpen(false)}>
          <UsageDetails rate={rate} loading={loading} onRefresh={refresh} />
        </UsagePopover>
      )}
    </>
  );
}

/** "Claude · Plan" chip: opens a dropdown with the account, like the usage panel. */
function AccountChip({ setup, onManage }: { setup: SetupStatus; onManage: () => void }) {
  const [open, setOpen] = useState(false);
  const btn = useRef<HTMLButtonElement>(null);
  const org = setup.orgName && !/'s Organization$/.test(setup.orgName) ? setup.orgName : null;
  const manage = () => { setOpen(false); onManage(); };
  return (
    <>
      <button ref={btn} className={`acct-chip ${open ? "open" : ""}`} onClick={() => setOpen((o) => !o)}>
        <span className={`acct-dot ${setup.loggedIn ? "" : "off"}`} />
        Claude · {setup.loggedIn ? planName(setup) : "Sin sesión"}
      </button>
      {open && btn.current && (
        <UsagePopover anchor={btn.current} place="below" onClose={() => setOpen(false)}>
          <div className="up">
            <div className="up-head">
              <span className="up-logo">✳</span>
              <div className="up-title">
                <b>Cuenta de Claude</b>
                <span>{setup.loggedIn ? "Sesión iniciada en este equipo" : "No hay una sesión iniciada"}</span>
              </div>
            </div>
            {setup.loggedIn && (
              <div className="up-card">
                <div className="ac-who">
                  <span className="acct-av">{(setup.email ?? "?").slice(0, 1).toUpperCase()}</span>
                  <div className="acct-txt">
                    <b>{setup.email ?? "Cuenta de Claude"}</b>
                    <span>{org ?? (setup.authMethod === "console" ? "API (Console)" : "Cuenta personal")}</span>
                  </div>
                </div>
              </div>
            )}
            <div className="up-card ac-list">
              <div className="up-row"><span className="ac-k">Plan</span><b>{planName(setup)}</b></div>
              <div className="up-row"><span className="ac-k">Claude Code</span><b>{setup.version ? `v${setup.version}` : "—"}</b></div>
              <div className="up-row"><span className="ac-k">Git</span><b>{setup.git ? `v${setup.git}` : "No instalado"}</b></div>
            </div>
            <button className="ac-btn" onClick={manage}>{setup.loggedIn ? "Cambiar de cuenta o cerrar sesión" : "Iniciar sesión"}</button>
          </div>
        </UsagePopover>
      )}
    </>
  );
}
