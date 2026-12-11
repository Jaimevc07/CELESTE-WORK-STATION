import { createContext, useContext } from "react";
import type { GitStatus } from "../lib/api";

export interface WorkspaceApi {
  root: string;
  openFile: (path: string, line?: number, col?: number) => void;
  openDiff: (path: string) => void;
  /** Opens the built-in browser on a URL, a project file (local preview) or a blank tab. */
  openBrowser?: (target?: { url?: string; file?: string }) => void;
  git: GitStatus | null;
  refreshGit: () => void;
  /** Bumps whenever the watcher reports changes, so panels can refresh. */
  fsVersion: number;
  changedDirs: Set<string>;
  insertInChat: (text: string) => void;
  /** Shows the active chat beside an open file and references it in the composer. */
  askAbout?: (path: string) => void;
  toast: (msg: string, tone?: "info" | "error") => void;
}

export const WorkspaceCtx = createContext<WorkspaceApi | null>(null);

export function useWorkspace() {
  return useContext(WorkspaceCtx);
}
