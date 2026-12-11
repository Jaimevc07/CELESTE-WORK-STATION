import { getTheme, onTheme } from "../lib/theme";
import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { openUrl } from "@tauri-apps/plugin-opener";
import "@xterm/xterm/css/xterm.css";
import { api, openLink, uid, type TerminalProfile } from "../lib/api";

interface Term { id: string; title: string; profile?: string }

// Installed shells, loaded once per window.
let profilesP: Promise<TerminalProfile[]> | null = null;
export const loadProfiles = () => (profilesP ??= api.terminalProfiles().catch(() => []));
const DEFAULT_KEY = "celeste.termProfile";
export const defaultProfile = () => localStorage.getItem(DEFAULT_KEY) ?? undefined;

/** Short badge shown next to a terminal of each kind. */
export function ProfileBadge({ id }: { id?: string }) {
  const label = id === "gitbash" ? "$" : id === "cmd" ? "C:\\" : id === "wsl" ? "λ" : ">_";
  return <span className={`term-badge ${id ?? ""}`}>{label}</span>;
}

export function TerminalPanel({ cwd, visible, onClose, newReq }: { cwd: string; visible: boolean; onClose: () => void; newReq: { n: number; title?: string; profile?: string } }) {
  const [terms, setTerms] = useState<Term[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<TerminalProfile[]>([]);
  const [def, setDef] = useState<string | undefined>(defaultProfile);
  const [menu, setMenu] = useState(false);
  const live = useRef(0);

  useEffect(() => { loadProfiles().then(setProfiles); }, []);

  const add = (title?: string, profile?: string) => {
    profile = profile ?? def;
    setTerms((ts) => {
      const base = title || profiles.find((p) => p.id === profile)?.name || "Terminal";
      let name = base, n = 2;
      while (ts.some((t) => t.title === name)) name = `${base} ${n++}`;
      const t = { id: uid(), title: name, profile };
      setActive(t.id);
      return [...ts, t];
    });
    live.current++;
  };

  const setDefault = (id: string) => {
    localStorage.setItem(DEFAULT_KEY, id);
    setDef(id);
  };

  // An explicit "new terminal" request (optionally named) runs first, so showing the panel doesn't add a second one.
  useEffect(() => {
    if (newReq.n > 0) add(newReq.title, newReq.profile);
  }, [newReq.n]);
  useEffect(() => {
    if (visible && live.current === 0) add();
  }, [visible]);
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(false);
    window.addEventListener("mousedown", close);
    return () => window.removeEventListener("mousedown", close);
  }, [menu]);

  const kill = (id: string) => {
    api.ptyKill(id);
    setTerms((ts) => {
      const rest = ts.filter((t) => t.id !== id);
      live.current = rest.length;
      if (active === id) setActive(rest[rest.length - 1]?.id ?? null);
      if (!rest.length) onClose();
      return rest;
    });
  };

  const defName = profiles.find((p) => p.id === def)?.name ?? profiles[0]?.name;

  return (
    <div className="terminal-panel" style={{ display: visible ? "flex" : "none" }}>
      <div className="term-tabs">
        <span className="term-title">Terminal</span>
        {terms.map((t) => (
          <div key={t.id} className={`term-tab ${t.id === active ? "on" : ""}`} onClick={() => setActive(t.id)} title={profiles.find((p) => p.id === t.profile)?.path}>
            <ProfileBadge id={t.profile ?? profiles[0]?.id} />
            {t.title}
            <button onClick={(e) => { e.stopPropagation(); kill(t.id); }} title="Cerrar terminal">×</button>
          </div>
        ))}
        <div className="term-new">
          <button className="term-add" onClick={() => add()} title={`Nueva terminal (${defName ?? "predeterminada"})`}>＋</button>
          <button className={`term-add caret ${menu ? "on" : ""}`} onMouseDown={(e) => e.stopPropagation()} onClick={() => setMenu((m) => !m)} title="Elegir tipo de terminal">▾</button>
          {menu && (
            <div className="term-menu" onMouseDown={(e) => e.stopPropagation()}>
              {profiles.map((p) => (
                <div key={p.id} className="term-menu-item" onClick={() => { add(undefined, p.id); setMenu(false); }} title={p.path}>
                  <ProfileBadge id={p.id} />
                  <span className="tm-name">{p.name}</span>
                  <button
                    className={`tm-def ${(def ?? profiles[0]?.id) === p.id ? "on" : ""}`}
                    title="Usar como predeterminada"
                    onClick={(e) => { e.stopPropagation(); setDefault(p.id); }}
                  >
                    {(def ?? profiles[0]?.id) === p.id ? "★" : "☆"}
                  </button>
                </div>
              ))}
              {!profiles.length && <div className="term-menu-empty">Buscando terminales…</div>}
              <div className="term-menu-foot">★ = se abre con ＋ y con Ctrl+Shift+ñ</div>
            </div>
          )}
        </div>
        <span className="spacer" />
        <button className="term-add" onClick={onClose} title="Ocultar panel (Ctrl+J)">⌄</button>
      </div>
      <div className="term-body">
        {terms.map((t) => (
          <XTerm key={t.id} id={t.id} cwd={cwd} profile={t.profile} active={visible && t.id === active} onExit={() => kill(t.id)} />
        ))}
      </div>
    </div>
  );
}

function XTerm({ id, cwd, profile, active, onExit }: { id: string; cwd: string; profile?: string; active: boolean; onExit: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const term = useRef<Terminal | null>(null);
  const fit = useRef<FitAddon | null>(null);

  useEffect(() => {
    const t = new Terminal({
      fontFamily: '"Cascadia Code", "Cascadia Mono", Consolas, monospace',
      fontSize: 13,
      cursorBlink: true,
      allowProposedApi: true,
      scrollback: 5000,
      theme: XTERM_THEMES[getTheme()],
    });
    const unTheme = onTheme((th) => { t.options.theme = XTERM_THEMES[th]; });
    const f = new FitAddon();
    t.loadAddon(f);
    t.loadAddon(new WebLinksAddon((_e, url) => openLink(url, openUrl)));
    t.open(host.current!);
    term.current = t;
    fit.current = f;
    try { f.fit(); } catch {}
    api.ptySpawn(id, cwd, t.cols, t.rows, profile).catch((e) => t.writeln(`\x1b[31mNo se pudo abrir la terminal: ${e}\x1b[0m`));
    const sub = t.onData((d) => api.ptyWrite(id, d).catch(() => {}));
    const un1 = listen<{ id: string; data: string }>("pty-data", ({ payload }) => payload.id === id && t.write(payload.data));
    const un2 = listen<{ id: string }>("pty-exit", ({ payload }) => payload.id === id && onExit());
    // Ctrl+C copies when there is a selection; Ctrl+V pastes.
    t.attachCustomKeyEventHandler((e) => {
      if (e.type !== "keydown") return true;
      if (e.ctrlKey && e.key === "c" && t.hasSelection()) { navigator.clipboard.writeText(t.getSelection()); return false; }
      if (e.ctrlKey && e.key === "v") { navigator.clipboard.readText().then((s) => api.ptyWrite(id, s)); return false; }
      if (e.ctrlKey && (e.key === "`" || e.key === "j" || e.key === "p" || e.key === "t" || e.key === "b")) return false;
      return true;
    });
    const ro = new ResizeObserver(() => {
      if (!host.current?.offsetParent) return;
      try {
        f.fit();
        api.ptyResize(id, t.cols, t.rows).catch(() => {});
      } catch {}
    });
    ro.observe(host.current!);
    return () => {
      ro.disconnect();
      unTheme();
      sub.dispose();
      un1.then((u) => u());
      un2.then((u) => u());
      api.ptyKill(id);
      t.dispose();
    };
  }, [id]);

  useEffect(() => {
    if (active) {
      requestAnimationFrame(() => {
        try { fit.current?.fit(); } catch {}
        term.current?.focus();
      });
    }
  }, [active]);

  return <div className="xterm-host" ref={host} style={{ display: active ? "block" : "none" }} />;
}

const XTERM_THEMES = {
  dark: {
    background: "#15171d", foreground: "#e4e6ee", cursor: "#e8956f", selectionBackground: "#3d4a63",
    black: "#2a2d36", brightBlack: "#6b6f7d", red: "#ff6b7d", brightRed: "#ff8d9b", green: "#5fd4a8", brightGreen: "#82e3be",
    yellow: "#ffc861", brightYellow: "#ffd98c", blue: "#7aa2ff", brightBlue: "#9dbcff", magenta: "#c49bff", brightMagenta: "#d6b8ff",
    cyan: "#5cd0e0", brightCyan: "#86e0ec", white: "#d4d6de", brightWhite: "#ffffff",
  },
  light: {
    background: "#f8f8fc", foreground: "#1c1e2b", cursor: "#c8623f", selectionBackground: "#cfdcfb",
    black: "#1c1e2b", brightBlack: "#6e7286", red: "#c4283f", brightRed: "#d63d54", green: "#11804f", brightGreen: "#17936b",
    yellow: "#8f6400", brightYellow: "#a87700", blue: "#2a5fd6", brightBlue: "#3b72f2", magenta: "#7a3fc9", brightMagenta: "#8f55e0",
    cyan: "#0b7c8c", brightCyan: "#0e93a6", white: "#9a9db0", brightWhite: "#5a5d72",
  },
};
