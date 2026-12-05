import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, type SetupStatus } from "../lib/api";

type Task = "install" | "login" | "logout";

const PLAN: Record<string, string> = { max: "Max", pro: "Pro", team: "Team", enterprise: "Enterprise", free: "Free" };
export const planName = (s?: SetupStatus | null) =>
  s?.authMethod === "console" ? "API (Console)" : s?.subscription ? PLAN[s.subscription] ?? s.subscription : "Claude";

const stripAnsi = (t: string) => t.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "").replace(/\u001b\][^\u0007]*\u0007/g, "");
const urlIn = (t: string) => t.match(/https?:\/\/[^\s"'<>]+/)?.[0];

/**
 * Checks what Celeste needs on this PC — Claude Code, a signed-in session, Git — and fixes it
 * from buttons: install the CLI, sign in (opens the browser), sign out.
 */
export function Setup({ status, onStatus, onClose }: {
  status: SetupStatus | null;
  onStatus: (s: SetupStatus) => void;
  /** Present when opened as a panel (closable); absent when it gates the home screen. */
  onClose?: () => void;
}) {
  const [running, setRunning] = useState<Task | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState("");
  const [checking, setChecking] = useState(false);
  const logRef = useRef<HTMLPreElement>(null);

  const refresh = async () => {
    setChecking(true);
    try {
      const s = await api.setupStatus();
      onStatus(s);
      return s;
    } finally {
      setChecking(false);
    }
  };

  useEffect(() => {
    const u1 = listen<{ task: Task; line: string }>("setup-log", ({ payload }) => {
      setLog((l) => [...l, stripAnsi(payload.line)].slice(-200));
    });
    const u2 = listen<{ task: Task; ok: boolean }>("setup-done", async ({ payload }) => {
      setRunning(null);
      const s = await refresh();
      if (payload.task === "install" && !s.installed) setError("La instalación terminó, pero no se encontró Claude Code. Revisa el registro de abajo.");
      if (payload.task === "login" && !s.loggedIn && !payload.ok) setError("No se completó el inicio de sesión. Puedes intentarlo de nuevo.");
    });
    return () => { u1.then((f) => f()); u2.then((f) => f()); api.setupCancel(); };
  }, []);

  // While signing in, the browser finishes the flow: poll until the CLI reports the session.
  useEffect(() => {
    if (running !== "login") return;
    const t = setInterval(async () => {
      const s = await api.setupStatus().catch(() => null);
      if (s?.loggedIn) {
        onStatus(s);
        api.setupCancel();
        setRunning(null);
      }
    }, 2000);
    return () => clearInterval(t);
  }, [running]);

  useEffect(() => {
    logRef.current?.scrollTo(0, logRef.current.scrollHeight);
  }, [log]);

  const run = async (task: Task) => {
    setError(null);
    setLog([]);
    setCode("");
    setRunning(task);
    try {
      await api.setupRun(task);
    } catch (e) {
      setRunning(null);
      setError(String(e));
    }
  };
  const cancel = () => { api.setupCancel(); setRunning(null); };
  const sendCode = async () => {
    if (!code.trim()) return;
    try { await api.setupInput(code.trim()); setCode(""); } catch (e) { setError(String(e)); }
  };

  const s = status;
  const loginUrl = running === "login" ? [...log].reverse().map(urlIn).find(Boolean) : undefined;
  const ready = !!s?.installed && !!s?.loggedIn;

  return (
    <div className={`setup ${onClose ? "as-panel" : ""}`}>
      <div className="setup-card">
        <div className="setup-head">
          <div>
            <h2>{ready ? "Todo listo" : "Preparemos este equipo"}</h2>
            <p>Celeste trabaja con <b>Claude Code</b>, el programa oficial de Claude, y usa la sesión de tu cuenta.</p>
          </div>
          {onClose && <button className="setup-x" onClick={onClose} title="Cerrar">×</button>}
        </div>

        {/* 1 · Claude Code */}
        <div className={`setup-step ${s?.installed ? "ok" : "todo"}`}>
          <span className="step-n">{s?.installed ? "✓" : "1"}</span>
          <div className="step-body">
            <div className="step-title">Claude Code</div>
            {!s ? (
              <div className="step-sub">Comprobando…</div>
            ) : s.installed ? (
              <div className="step-sub">Instalado · versión {s.version}</div>
            ) : (
              <div className="step-sub">No está instalado en este equipo. Se descargará el instalador oficial desde claude.ai.</div>
            )}
          </div>
          {s && !s.installed && (
            running === "install"
              ? <button className="ghost" onClick={cancel}>Cancelar</button>
              : <button className="primary" disabled={!!running} onClick={() => run("install")}>Instalar Claude Code</button>
          )}
        </div>

        {/* 2 · Session */}
        <div className={`setup-step ${s?.loggedIn ? "ok" : s?.installed ? "todo" : "locked"}`}>
          <span className="step-n">{s?.loggedIn ? "✓" : "2"}</span>
          <div className="step-body">
            <div className="step-title">Sesión de Claude</div>
            {s?.loggedIn ? (
              <div className="step-sub">
                Plan {planName(s)}{s.email ? ` · ${s.email}` : ""}{s.orgName && !/'s Organization$/.test(s.orgName) ? ` · ${s.orgName}` : ""}
              </div>
            ) : (
              <div className="step-sub">
                {s?.installed ? "Inicia sesión con tu cuenta de Claude. Se abrirá el navegador para confirmar." : "Disponible cuando Claude Code esté instalado."}
              </div>
            )}
          </div>
          {s?.installed && (
            s.loggedIn ? (
              <button className="ghost" disabled={!!running} onClick={() => confirm("¿Cerrar la sesión de Claude en este equipo? Los chats dejarán de funcionar hasta que vuelvas a iniciarla.") && run("logout")}>Cerrar sesión</button>
            ) : running === "login" ? (
              <button className="ghost" onClick={cancel}>Cancelar</button>
            ) : (
              <button className="primary" disabled={!!running} onClick={() => run("login")}>Iniciar sesión</button>
            )
          )}
        </div>

        {running === "login" && (
          <div className="setup-login">
            <span className="spin" /> Esperando a que confirmes en el navegador…
            {loginUrl && <button className="link-btn" onClick={() => openUrl(loginUrl)}>¿No se abrió? Abrir enlace</button>}
            <div className="code-row">
              <input
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && sendCode()}
                placeholder="Si la página te muestra un código, pégalo aquí"
              />
              <button className="ghost" onClick={sendCode} disabled={!code.trim()}>Enviar</button>
            </div>
          </div>
        )}

        {/* 3 · Git (optional) */}
        <div className={`setup-step ${s?.git ? "ok" : "optional"}`}>
          <span className="step-n">{s?.git ? "✓" : "3"}</span>
          <div className="step-body">
            <div className="step-title">Git <span className="opt">opcional</span></div>
            <div className="step-sub">{s?.git ? `Instalado · versión ${s.git}` : "Para el panel de Git, clonar repositorios y la terminal Git Bash."}</div>
          </div>
          {s && !s.git && <button className="ghost" onClick={() => openUrl("https://git-scm.com/download/win")}>Descargar Git</button>}
        </div>

        {(running || log.length > 0) && (
          <pre className="setup-log" ref={logRef}>
            {running && running !== "login" && <span className="spin" />}
            {log.join("\n") || (running === "install" ? "Descargando el instalador…" : "")}
          </pre>
        )}
        {error && <div className="setup-error">{error}</div>}

        <div className="setup-foot">
          <button className="ghost" onClick={refresh} disabled={checking || !!running}>{checking ? "Comprobando…" : "Volver a comprobar"}</button>
          <span className="spacer" />
          {onClose ? (
            <button className="primary" onClick={onClose}>{ready ? "Listo" : "Cerrar"}</button>
          ) : (
            <span className="setup-hint">{ready ? "" : "Completa los pasos 1 y 2 para empezar."}</span>
          )}
        </div>
      </div>
    </div>
  );
}
