/** Helpers for quick chats (home screen chats without a project). */

/** Chat title from its first message: spaces collapsed, cut at 28 characters. */
export function chatTitle(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return "Nuevo chat";
  return t.length > 28 ? t.slice(0, 28) + "…" : t;
}

/** Folder name suggested when turning a chat into a project. */
export function suggestProjectName(label: string): string {
  const n = label
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/, "");
  return n || "chat-rapido";
}
