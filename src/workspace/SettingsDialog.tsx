import { useEffect, useState, useSyncExternalStore } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, type McpEntry, type SetupStatus } from "../lib/api";
import { useTheme } from "../lib/theme";
import { getMcp, onMcp } from "../lib/mcp";
import { Setup, planName } from "../home/Setup";
import { checkForUpdate, installUpdate, useCurrentVersion, useUpdate } from "../lib/updater";

type Section = "appearance" | "claude" | "git" | "mcp" | "updates";
const SECTIONS: { id: Section; label: string; icon: string }[] = [
  { id: "appearance", label: "Apariencia", icon: "◐" },
  { id: "claude", label: "Cuenta de Claude", icon: "✳" },
  { id: "git", label: "Git y GitHub", icon: "⑂" },
  { id: "mcp", label: "Servidores MCP", icon: "⧉" },
  { id: "updates", label: "Actualizaciones", icon: "↻" },
];

export function SettingsDialog({ root, isRepo, onClose, initial = "appearance", global = false }: { root: string; isRepo: boolean; onClose: () => void; initial?: Section; /** Opened from Home, with no project. */ global?: boolean }) {
  const [sec, setSec] = useState<Section>(initial);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  return (
    <div className="modal-back settings-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="settings">
        <nav className="set-nav">
          <div className="set-title">Ajustes</div>
          {SECTIONS.map((s) => (
            <button key={s.id} className={sec === s.id ? "on" : ""} onClick={() => setSec(s.id)}>
              <span className="set-ico">{s.icon}</span>{s.label}
            </button>
          ))}
        </nav>
        <div className="set-body">
          <button className="set-x" onClick={onClose} title="Cerrar (Esc)">×</button>
          {sec === "appearance" && <Appearance />}
          {sec === "claude" && <ClaudeAccount />}
          {sec === "git" && <GitSettings root={root} isRepo={isRepo} />}
          {sec === "mcp" && <McpSettings root={root} global={global} />}
          {sec === "updates" && <Updates />}
        </div>
      </div>
    </div>
  );
}

function Appearance() {
  const [theme, setTheme] = useTheme();
  return (
    <>
      <h3>Apariencia</h3>
      <p className="set-sub">Se aplica a todas las ventanas de Celeste.</p>
      <div className="theme-cards">
        {(["light", "dark"] as const).map((t) => (
          <button key={t} className={`theme-card ${t} ${theme === t ? "on" : ""}`} onClick={() => setTheme(t)}>
            <span className="tc-preview">
              <span className="tc-side" />
              <span className="tc-main"><span className="tc-line w1" /><span className="tc-line w2" /><span className="tc-box" /></span>
            </span>
            <span className="tc-label">{t === "light" ? "Claro" : "Oscuro"}</span>
          </button>
        ))}
      </div>
    </>
  );
}

function ClaudeAccount() {
  const [s, setS] = useState<SetupStatus | null>(null);
  const [manage, setManage] = useState(false);
  useEffect(() => { api.setupStatus().then(setS).catch(() => {}); }, []);
  return (
    <>
      <h3>Cuenta de Claude</h3>
      <p className="set-sub">La sesión con la que Claude Code trabaja en todos tus proyectos.</p>
      <div className="set-card">
        {!s ? (
          <span className="muted">Comprobando…</span>
        ) : s.loggedIn ? (
          <div className="acct">
            <span className="acct-av">{(s.email ?? "?").slice(0, 1).toUpperCase()}</span>
            <div className="acct-txt">
              <b>{s.email ?? "Sesión iniciada"}</b>
              <span>Plan {planName(s)}{s.orgName && !/'s Organization$/.test(s.orgName) ? ` · ${s.orgName}` : ""} · Claude Code {s.version}</span>
            </div>
          </div>
        ) : (
          <span className="muted">No hay una sesión iniciada.</span>
        )}
        <span className="spacer" />
        <button className="ghost" onClick={() => setManage(true)}>{s?.loggedIn ? "Cambiar de cuenta" : "Iniciar sesión"}</button>
      </div>
      <p className="set-hint">Para cambiar de cuenta: cierra la sesión actual y vuelve a iniciarla con la otra cuenta. Los chats abiertos usan la nueva cuenta al reiniciarse.</p>
      {manage && (
        <div className="setup-overlay" onMouseDown={(e) => e.target === e.currentTarget && setManage(false)}>
          <Setup status={s} onStatus={setS} onClose={() => setManage(false)} />
        </div>
      )}
    </>
  );
}

function GitSettings({ root, isRepo }: { root: string; isRepo: boolean }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [local, setLocal] = useState<{ name: string; email: string } | null>(null);
  const [remote, setRemote] = useState("");
  const [gh, setGh] = useState<{ installed: boolean; output: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [scope, setScope] = useState<"global" | "local">("global");

  const load = async () => {
    const g = (args: string[]) => api.git(root, args).then((o) => (o.ok ? o.stdout.trim() : "")).catch(() => "");
    const [gn, ge] = await Promise.all([g(["config", "--global", "user.name"]), g(["config", "--global", "user.email"])]);
    let ln = "", le = "";
    if (isRepo) {
      [ln, le] = await Promise.all([g(["config", "--local", "user.name"]), g(["config", "--local", "user.email"])]);
      setRemote(await g(["remote", "get-url", "origin"]));
    }
    setLocal(ln || le ? { name: ln, email: le } : null);
    setScope(ln || le ? "local" : "global");
    setName(ln || gn);
    setEmail(le || ge);
  };
  useEffect(() => { load(); api.ghStatus().then(setGh).catch(() => setGh({ installed: false, output: "" })); }, [root]);

  const save = async () => {
    setMsg(null);
    const flag = scope === "global" ? "--global" : "--local";
    const r1 = await api.git(root, ["config", flag, "user.name", name.trim()]);
    const r2 = await api.git(root, ["config", flag, "user.email", email.trim()]);
    if (!r1.ok || !r2.ok) { setMsg(r1.stderr || r2.stderr || "No se pudo guardar"); return; }
    if (scope === "global" && local) {
      await api.git(root, ["config", "--local", "--unset", "user.name"]);
      await api.git(root, ["config", "--local", "--unset", "user.email"]);
    }
    setMsg("Guardado");
    load();
  };

  // `gh auth status` prints one block per account: "Logged in to github.com account NAME (…)" then "- Active account: true|false".
  const blocks = (gh?.output ?? "").split(/Logged in to /).slice(1).map((b) => ({
    name: /account\s+(\S+)/.exec(b)?.[1] ?? "",
    active: /Active account:\s*true/i.test(b),
  })).filter((b) => b.name);
  const ghAccounts = blocks.map((b) => b.name);
  const ghActive = blocks.find((b) => b.active)?.name ?? ghAccounts[0];
  const ghLogged = !!gh?.installed && ghAccounts.length > 0;

  return (
    <>
      <h3>Git y GitHub</h3>
      <p className="set-sub">Con qué nombre y correo se firman tus commits, y con qué cuenta se conecta a GitHub.</p>

      <div className="set-group">
        <div className="set-label">Identidad de los commits</div>
        <div className="set-form">
          <label>Nombre<input value={name} onChange={(e) => setName(e.target.value)} placeholder="Tu nombre" /></label>
          <label>Correo<input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="tu@correo.com" /></label>
        </div>
        <div className="set-row">
          <div className="seg set-scope">
            <button className={scope === "global" ? "on" : ""} onClick={() => setScope("global")}>Todos los proyectos</button>
            <button className={scope === "local" ? "on" : ""} disabled={!isRepo} onClick={() => setScope("local")}>Solo este repo</button>
          </div>
          <span className="spacer" />
          {msg && <span className={msg === "Guardado" ? "set-ok" : "set-err"}>{msg}</span>}
          <button className="primary" onClick={save} disabled={!name.trim() || !email.trim()}>Guardar</button>
        </div>
        {local && <p className="set-hint">Este repo tiene su propia identidad ({local.name || "—"} · {local.email || "—"}), que reemplaza a la global.</p>}
      </div>

      <div className="set-group">
        <div className="set-label">Cuenta de GitHub</div>
        <div className="set-card">
          {!gh ? (
            <span className="muted">Comprobando…</span>
          ) : !gh.installed ? (
            <span className="muted">GitHub CLI (gh) no está instalado. Lo necesitas para iniciar sesión y cambiar de cuenta desde aquí.</span>
          ) : ghLogged ? (
            <div className="acct">
              <span className="acct-av gh">{ghActive?.slice(0, 1).toUpperCase()}</span>
              <div className="acct-txt">
                <b>{ghActive}</b>
                <span>{ghAccounts.length > 1 ? `${ghAccounts.length} cuentas conectadas: ${ghAccounts.join(", ")}` : "Conectado a github.com"}</span>
              </div>
            </div>
          ) : (
            <span className="muted">No has iniciado sesión en GitHub.</span>
          )}
          <span className="spacer" />
          {gh && !gh.installed && <button className="ghost" onClick={() => openUrl("https://cli.github.com/")}>Descargar gh</button>}
          {gh?.installed && ghAccounts.length > 1 && <button className="ghost" onClick={() => api.openTerminalWith(root, "gh auth switch")}>Cambiar cuenta activa</button>}
          {gh?.installed && <button className="ghost" onClick={() => api.openTerminalWith(root, "gh auth login")}>{ghLogged ? "Añadir cuenta" : "Iniciar sesión"}</button>}
          {gh?.installed && <button className="ghost icon" title="Volver a comprobar" onClick={() => api.ghStatus().then(setGh)}>↻</button>}
        </div>
        {remote && <p className="set-hint">Remoto de este repo: <code>{remote}</code></p>}
        {gh?.installed && <p className="set-hint">El inicio de sesión se abre en una ventana de consola; al terminar, pulsa ↻.</p>}
      </div>
    </>
  );
}

const STATUS: Record<string, { label: string; tone: string }> = {
  connected: { label: "Conectado", tone: "ok" },
  failed: { label: "Error", tone: "err" },
  "needs-auth": { label: "Requiere autenticación", tone: "warn" },
  pending: { label: "Conectando…", tone: "warn" },
};
const SCOPE: Record<string, string> = { usuario: "Todos los proyectos", local: "Solo tú, este proyecto", proyecto: "Proyecto (.mcp.json)" };

function McpSettings({ root, global }: { root: string; global?: boolean }) {
  const [cfg, setCfg] = useState<McpEntry[] | null>(null);
  const live = useSyncExternalStore(onMcp, () => getMcp(root));
  useEffect(() => { api.mcpConfig(root).then(setCfg).catch(() => setCfg([])); }, [root]);

  const names = new Set([...(cfg ?? []).map((c) => c.name), ...(live ?? []).map((l) => l.name)]);
  const rows = [...names].map((n) => ({ name: n, cfg: cfg?.find((c) => c.name === n), live: live?.find((l) => l.name === n) }));

  return (
    <>
      <h3>Servidores MCP</h3>
      <p className="set-sub">{global ? "Servidores configurados para tu usuario; cada proyecto puede añadir los suyos." : "Herramientas externas que Claude puede usar en este proyecto."}</p>
      {cfg === null ? (
        <div className="muted">Cargando…</div>
      ) : !rows.length ? (
        <div className="set-card col"><span className="muted">{global ? "No hay servidores MCP configurados para tu usuario." : "Este proyecto no tiene servidores MCP configurados."}</span></div>
      ) : (
        <div className="mcp-list">
          {rows.map((r) => {
            const st = r.live ? STATUS[r.live.status] ?? { label: r.live.status, tone: "warn" } : null;
            return (
              <div key={r.name} className="mcp-row">
                <span className={`mcp-dot ${st?.tone ?? "idle"}`} />
                <div className="mcp-txt">
                  <b>{r.name}</b>
                  <span>{r.cfg ? `${SCOPE[r.cfg.scope] ?? r.cfg.scope} · ${r.cfg.kind}` : "Integrado en tu cuenta"}{r.cfg?.detail ? ` · ${r.cfg.detail}` : ""}</span>
                </div>
                <span className={`mcp-st ${st?.tone ?? "idle"}`}>{st?.label ?? "Sin iniciar"}</span>
              </div>
            );
          })}
        </div>
      )}
      <p className="set-hint">
        {live ? "El estado viene del último chat iniciado en este proyecto." : "Abre un chat en este proyecto para ver si cada servidor conecta."} Para añadir uno, pídeselo a Claude en el chat o usa <code>claude mcp add</code> en la terminal.
      </p>
    </>
  );
}

const mb = (n: number) => (n / 1048576).toFixed(1);

function Updates() {
  const st = useUpdate();
  const version = useCurrentVersion();
  useEffect(() => { if (st.phase === "idle") checkForUpdate(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <h3>Actualizaciones</h3>
      <p className="set-sub">Celeste descarga las nuevas versiones desde las publicaciones del repositorio en GitHub.</p>
      <div className="set-card">
        <div className="acct">
          <span className="acct-av upd">↻</span>
          <div className="acct-txt">
            <b>Celeste Work Station {version && `v${version}`}</b>
            <span>
              {st.phase === "checking" ? "Buscando actualizaciones…"
                : st.phase === "latest" ? "Tienes la versión más reciente."
                : st.phase === "available" ? `Nueva versión disponible: v${st.version}`
                : st.phase === "downloading" ? `Descargando v${st.version}… ${mb(st.done)}${st.total ? ` / ${mb(st.total)}` : ""} MB`
                : st.phase === "ready" ? "Instalada. Reiniciando…"
                : st.phase === "error" ? st.message
                : "Sin comprobar"}
            </span>
          </div>
        </div>
        <span className="spacer" />
        {st.phase === "available" ? (
          <button className="primary" onClick={installUpdate}>Descargar e instalar</button>
        ) : (
          <button className="ghost" disabled={st.phase === "checking" || st.phase === "downloading" || st.phase === "ready"} onClick={() => checkForUpdate()}>
            Buscar actualizaciones
          </button>
        )}
      </div>
      {st.phase === "downloading" && st.total ? (
        <div className="upd-bar"><span style={{ width: `${Math.min(100, (st.done / st.total) * 100)}%` }} /></div>
      ) : null}
      {st.phase === "available" && st.notes && <pre className="upd-notes">{st.notes}</pre>}
      <p className="set-hint">Al instalar, la app se cierra, se actualiza y vuelve a abrirse sola. Tus proyectos y chats se conservan.</p>
    </>
  );
}
