import ReactDOM from "react-dom/client";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Home } from "./home/Home";
import { Workspace } from "./workspace/Workspace";
import { ChatWindow } from "./workspace/ChatWindow";
import "highlight.js/styles/github-dark.css";
import "./styles.css";
import { initTheme } from "./lib/theme";

initTheme();

// Dev only: surface runtime errors on screen.
if (import.meta.env.DEV) {
  const show = (msg: string) => {
    let el = document.getElementById("dev-errors");
    if (!el) {
      el = document.createElement("pre");
      el.id = "dev-errors";
      el.style.cssText = "position:fixed;left:8px;bottom:8px;z-index:9999;max-width:70vw;max-height:40vh;overflow:auto;background:#300;color:#fbb;font:11px monospace;padding:8px;border-radius:6px;white-space:pre-wrap;";
      document.body.appendChild(el);
    }
    el.textContent += msg + "\n";
  };
  window.addEventListener("error", (e) => show(`ERROR ${e.message} @ ${e.filename}:${e.lineno}`));
  window.addEventListener("unhandledrejection", (e) => show(`REJECT ${e.reason?.stack ?? e.reason}`));
  const ce = console.error;
  console.error = (...a: unknown[]) => { show("console.error " + a.map(String).join(" ").slice(0, 400)); ce(...a); };
}

// Each window renders a different root: "main" is the launcher, "project-<id>" a project.
const label = getCurrentWindow().label;
// "chat-<project>__<tab>" is a single chat popped out of its project window.
const projectId = label.startsWith("project-") ? label.slice("project-".length) : null;
const chatWin = label.startsWith("chat-") ? label.slice("chat-".length).split("__") : null;
// The launcher window is transparent with a native acrylic (glass) effect behind it.
if (!projectId && !chatWin) document.documentElement.classList.add("glass-window");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  chatWin ? <ChatWindow projectId={chatWin[0]} tabId={chatWin[1]} /> : projectId ? <Workspace projectId={projectId} /> : <Home />,
);
