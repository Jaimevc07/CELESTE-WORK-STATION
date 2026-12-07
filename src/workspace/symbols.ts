// File/folder icons from the "Symbols" icon theme by Miguel Solorio (MIT, see public/symbols/LICENSE).
// The SVGs live in public/symbols/ and are loaded by URL, so they don't weigh on the JS bundle.
import theme from "./symbols-theme.json";

type Theme = {
  defs: Record<string, string>;
  file: string;
  folder: string;
  rootFolder: string;
  fileExtensions: Record<string, string>;
  fileNames: Record<string, string>;
  folderNames: Record<string, string>;
  languageIds: Record<string, string>;
};
const t = theme as Theme;

// Lowercase lookups (VS Code matches names case-insensitively).
const lower = (m: Record<string, string>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k.toLowerCase(), v]));
const fileNames = lower(t.fileNames);
const fileExts = lower(t.fileExtensions);
const folderNames = lower(t.folderNames);

// Extensions VS Code resolves through a language id rather than the extension table.
const EXT_LANG: Record<string, string> = {
  mjs: "javascript", cjs: "javascript", mts: "typescript", cts: "typescript", jsx: "javascriptreact",
  htm: "html", xhtml: "html", markdown: "markdown", yml: "yaml", sh: "shellscript", bash: "shellscript", zsh: "shellscript",
  ps1: "powershell", psm1: "powershell", bat: "bat", cmd: "bat", c: "c", h: "c", cpp: "cpp", cc: "cpp", hpp: "cpp",
  cs: "csharp", java: "java", kt: "kotlin", go: "go", rb: "ruby", php: "php", sql: "sql", xml: "xml", scss: "scss",
  less: "less", lua: "lua", r: "r", swift: "swift", dart: "dart", vue: "vue", svelte: "svelte", ini: "ini",
};

const url = (id: string | undefined) => `/symbols/${t.defs[id ?? ""] ?? t.defs[t.file]}.svg`;

export function fileIconUrl(name: string): string {
  const n = name.toLowerCase();
  if (fileNames[n]) return url(fileNames[n]);
  // Longest compound extension first: "app.test.ts" → "test.ts" → "ts".
  const parts = n.split(".");
  for (let i = 1; i < parts.length; i++) {
    const ext = parts.slice(i).join(".");
    if (fileExts[ext]) return url(fileExts[ext]);
  }
  const ext = parts.length > 1 ? parts[parts.length - 1] : "";
  const lang = t.languageIds[EXT_LANG[ext] ?? ext];
  return url(lang ?? t.file);
}

export function folderIconUrl(name: string, root = false): string {
  return url(folderNames[name.toLowerCase()] ?? (root ? t.rootFolder : t.folder));
}
