// Notes assistant: a separate Claude Code process that may only write inside the notes folder.
import type { PermissionDecision } from "../chat/PermissionCard";
import { NOTES_DIR, type NoteInfo } from "./notes";

export const NOTES_AI_MODELS: { value: "sonnet" | "haiku"; label: string }[] = [
  { value: "sonnet", label: "Sonnet" },
  { value: "haiku", label: "Haiku" },
];

export const NOTES_SYSTEM_PROMPT = `Eres el asistente de notas de Celeste.
Las notas del proyecto son archivos Markdown dentro de la carpeta ${NOTES_DIR}/ (subcarpetas = carpetas de notas).
Reglas:
- Solo lees y escribes archivos dentro de ${NOTES_DIR}/. Nunca toques código ni otros archivos, ni ejecutes comandos.
- Respeta el formato existente de cada nota: títulos (#, ##), listas (-), tareas (- [ ] / - [x]) y enlaces [[Otra nota]].
- Para crear una nota usa ${NOTES_DIR}/<Carpeta>/<Título>.md y empiézala con "# <Título>".
- Cuando el usuario diga "la nota X", "el listado", "la sección N", localízalo en la nota actual o en la lista de notas que recibes en [Contexto].
- Si algo es ambiguo (varias notas o secciones posibles), pregunta antes de editar.
- Responde breve y en español: di qué cambiaste y en qué nota.`;

const WRITE_TOOLS = new Set(["Edit", "Write", "MultiEdit"]);
const READ_TOOLS = new Set(["Read", "Glob", "Grep", "LS"]);

/** Normalizes to forward slashes, resolves "."/".." and relative paths against `root`, lowercased. */
function resolvePath(root: string, path: string): string {
  const r = root.replace(/\\/g, "/").replace(/\/+$/, "");
  let p = path.replace(/\\/g, "/");
  if (!/^([a-zA-Z]:\/|\/)/.test(p)) p = `${r}/${p}`;
  const out: string[] = [];
  for (const s of p.split("/")) {
    if (s === "..") out.pop();
    else if (s && s !== ".") out.push(s);
  }
  return (p.startsWith("/") ? "/" : "") + out.join("/").toLowerCase();
}

export function isInsideNotes(root: string, path: string): boolean {
  if (!path) return false;
  const notes = resolvePath(root, NOTES_DIR);
  return resolvePath(root, path).startsWith(notes + "/");
}

/** Answer to Claude Code's `can_use_tool` request for the notes assistant. */
export function decideTool(root: string, toolName: string, input: any): PermissionDecision {
  if (READ_TOOLS.has(toolName)) return { behavior: "allow", updatedInput: input };
  if (WRITE_TOOLS.has(toolName)) {
    return isInsideNotes(root, String(input?.file_path ?? ""))
      ? { behavior: "allow", updatedInput: input }
      : { behavior: "deny", message: `Solo puedo modificar archivos dentro de ${NOTES_DIR}/.` };
  }
  return { behavior: "deny", message: "El asistente de notas no puede usar esta herramienta." };
}

/** The message actually sent to Claude: context block first, the user's text last. */
export function buildPrompt(text: string, currentRel: string | null, notes: NoteInfo[]): string {
  const lines = ["[Contexto]"];
  if (currentRel) lines.push(`Nota actual: ${currentRel}`);
  lines.push("Notas del proyecto:");
  if (!notes.length) lines.push("(ninguna todavía)");
  for (const n of notes) lines.push(`- ${n.folder ? n.folder + " / " : ""}${n.title} (${n.rel})`);
  return `${lines.join("\n")}\n\n${text}`;
}

/** Inverse of `buildPrompt` for display: drops the leading [Contexto] block. */
export function stripContext(prompt: string): string {
  if (!prompt.startsWith("[Contexto]")) return prompt;
  const i = prompt.indexOf("\n\n");
  return i < 0 ? prompt : prompt.slice(i + 2);
}
