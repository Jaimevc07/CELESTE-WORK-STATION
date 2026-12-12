import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { documentDir } from "@tauri-apps/api/path";
import { api } from "../lib/api";

/** Pieces shared by the home modals (new project, add repo, quick chat → project). */

export function ModalShell({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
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

export function useDefaultParent() {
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

export async function pickFolder(): Promise<string | null> {
  const r = await open({ directory: true, multiple: false });
  return typeof r === "string" ? r : null;
}

