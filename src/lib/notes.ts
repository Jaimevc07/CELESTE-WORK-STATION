import { api, joinPath } from "./api";

/** Notes live inside the project as plain Markdown, so Claude can read them like any file. */
export const NOTES_DIR = ".celeste/notas";
/** Per-folder subfolder for pasted/dropped images (hidden from the notes tree). */
export const ASSETS_DIR = "adjuntos";

export interface NoteInfo {
  /** Path relative to the project root, forward slashes (".celeste/notas/Carpeta/Nota.md"). */
  rel: string;
  path: string;
  title: string;
  /** Folder path inside the notes dir ("" for top-level notes). */
  folder: string;
}

export const notesRoot = (root: string) => joinPath(root, NOTES_DIR);
export const isNoteRel = (rel: string) => rel.startsWith(NOTES_DIR + "/") && rel.toLowerCase().endsWith(".md");
export const noteTitle = (rel: string) => rel.split("/").pop()!.replace(/\.md$/i, "");
export const noteFolder = (rel: string) => rel.slice(NOTES_DIR.length + 1).split("/").slice(0, -1).join(" / ");

/** Every note of the project (recursively), sorted by folder then title. */
export async function listNotes(root: string): Promise<NoteInfo[]> {
  const out: NoteInfo[] = [];
  const walk = async (dir: string, rel: string) => {
    let entries;
    try { entries = await api.readDir(dir); } catch { return; }
    for (const e of entries) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDir) {
        if (e.name !== ASSETS_DIR) await walk(e.path, r);
      } else if (/\.md$/i.test(e.name)) {
        const full = `${NOTES_DIR}/${r}`;
        out.push({ rel: full, path: e.path, title: noteTitle(full), folder: noteFolder(full) });
      }
    }
  };
  await walk(notesRoot(root), "");
  return out.sort((a, b) => a.folder.localeCompare(b.folder) || a.title.localeCompare(b.title));
}

/** Characters Windows does not allow in file names. */
export const cleanName = (s: string) => s.replace(/[\\/:*?"<>|]/g, "-").trim();
