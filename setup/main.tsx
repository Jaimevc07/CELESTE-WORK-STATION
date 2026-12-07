import { createRoot } from "react-dom/client";
import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import { AsciiBackground } from "../src/home/AsciiBackground";
import logo from "../src-tauri/icons/128x128@2x.png";
import "./setup.css";

type Step = "welcome" | "installing" | "done" | "error";
interface Info { version: string; defaultDir: string; existing: string | null }

const STEPS = ["Ubicación", "Instalación", "Listo"];
const stepIndex = (s: Step) => (s === "welcome" ? 0 : s === "done" ? 2 : 1);

function Setup() {
  const [info, setInfo] = useState<Info | null>(null);
  const [dir, setDir] = useState("");
  const [step, setStep] = useState<Step>("welcome");
  const [target, setTarget] = useState(0); // progress reported by the backend
  const [shown, setShown] = useState(0); // eased value on screen
  const [error, setError] = useState("");
  const raf = useRef(0);

  useEffect(() => {
    invoke<Info>("info").then((i) => { setInfo(i); setDir(i.defaultDir); }).catch(() => {});
    const un = [
      listen<number>("setup-progress", (e) => setTarget((t) => Math.max(t, e.payload))),
      listen("setup-done", () => { setTarget(1); setTimeout(() => setStep("done"), 650); }),
      listen<string>("setup-failed", (e) => { setError(e.payload); setStep("error"); }),
    ];
    return () => un.forEach((p) => p.then((f) => f()));
  }, []);

  // Ease the bar towards the reported value.
  useEffect(() => {
    const tick = () => {
      setShown((v) => (Math.abs(target - v) < 0.002 ? target : v + (target - v) * 0.12));
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [target]);

  const start = async () => {
    setError("");
    setTarget(0.02);
    setShown(0);
    setStep("installing");
    try {
      await invoke("install", { dir });
    } catch (e) {
      setError(String(e));
      setStep("error");
    }
  };

  const pick = async () => {
    const f = await open({ directory: true, defaultPath: dir || undefined, title: "Carpeta de instalación" });
    if (typeof f === "string") setDir(f.toLowerCase().endsWith("celeste work station") ? f : `${f.replace(/[\\/]+$/, "")}\\Celeste Work Station`);
  };

  const pct = Math.round(shown * 100);
  const phase = shown < 0.12 ? "Preparando…" : shown < 0.93 ? "Copiando archivos…" : shown < 1 ? "Creando accesos directos…" : "Completado";
  const idx = stepIndex(step);
  const win = getCurrentWindow();

  return (
    <div className="setup">
      <AsciiBackground />
      <div className="scrim" />

      <header className="top" data-tauri-drag-region>
        <span className="top-title" data-tauri-drag-region>Instalador</span>
        <span className="top-sp" data-tauri-drag-region />
        <button className="win-btn" onClick={() => win.minimize()} aria-label="Minimizar">
          <svg viewBox="0 0 12 12"><path d="M2 6h8" /></svg>
        </button>
        <button className="win-btn close" onClick={() => win.close()} disabled={step === "installing"} aria-label="Cerrar">
          <svg viewBox="0 0 12 12"><path d="M3 3l6 6M9 3l-6 6" /></svg>
        </button>
      </header>

      <main className="center" key={step}>
        <img className={`logo${step === "installing" ? " spin" : ""}`} src={logo} alt="" draggable={false} />

        {step === "welcome" && (
          <>
            <h1>Celeste Work Station</h1>
            <p className="sub">{info ? `Versión ${info.version}` : " "}{info?.existing ? " · actualizará tu instalación" : ""}</p>
            <div className="where">
              <svg viewBox="0 0 16 16" className="where-ico"><path d="M1.5 4.5a1 1 0 0 1 1-1h3.6l1.4 1.5h6a1 1 0 0 1 1 1v6.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1z" /></svg>
              <span className="where-path" title={dir}>{dir || "…"}</span>
              <button className="link" onClick={pick}>Cambiar</button>
            </div>
            <button className="primary" onClick={start} disabled={!dir}>
              {info?.existing ? "Actualizar" : "Instalar"}
            </button>
          </>
        )}

        {step === "installing" && (
          <>
            <h1>Instalando</h1>
            <p className="sub">{phase}</p>
            <div className="bar"><div className="bar-fill" style={{ width: `${Math.max(2, shown * 100)}%` }} /></div>
            <p className="pct">{pct}%</p>
          </>
        )}

        {step === "done" && (
          <>
            <h1>Todo listo</h1>
            <p className="sub">Celeste Work Station está instalado. Encontrarás el acceso directo en el escritorio y en el menú Inicio.</p>
            <div className="row">
              <button className="primary" onClick={() => invoke("launch", { dir }).catch((e) => { setError(String(e)); setStep("error"); })}>
                Abrir Celeste
              </button>
              <button className="ghost" onClick={() => win.close()}>Cerrar</button>
            </div>
          </>
        )}

        {step === "error" && (
          <>
            <h1>No se pudo instalar</h1>
            <p className="sub err">{error}</p>
            <div className="row">
              <button className="primary" onClick={() => setStep("welcome")}>Volver</button>
              <button className="ghost" onClick={() => win.close()}>Cerrar</button>
            </div>
          </>
        )}
      </main>

      <nav className="steps" aria-label="Pasos">
        {STEPS.map((s, i) => (
          <div key={s} className={`st${i < idx || step === "done" ? " ok" : ""}${i === idx ? " on" : ""}${step === "error" && i === 1 ? " bad" : ""}`}>
            {i > 0 && <span className="st-line" />}
            <span className="st-dot">
              {(i < idx || (step === "done" && i === 2)) ? (
                <svg viewBox="0 0 12 12"><path d="M2.5 6.2l2.3 2.3 4.7-5" /></svg>
              ) : i + 1}
            </span>
            <span className="st-label">{s}</span>
          </div>
        ))}
      </nav>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(<Setup />);
