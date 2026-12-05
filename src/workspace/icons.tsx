// Small colored glyphs per file type (no icon font needed).
const MAP: Record<string, [string, string]> = {
  ts: ["TS", "#4f9dff"], tsx: ["TX", "#4f9dff"], js: ["JS", "#e8d44d"], jsx: ["JX", "#e8d44d"], mjs: ["JS", "#e8d44d"], cjs: ["JS", "#e8d44d"],
  json: ["{}", "#d8b25a"], md: ["M↓", "#9aa4b5"], css: ["#", "#5aa9e6"], scss: ["#", "#d36ba0"], html: ["<>", "#e8714a"],
  rs: ["RS", "#d9895a"], py: ["PY", "#5b9bd5"], go: ["GO", "#5fc8d8"], java: ["JV", "#e0844f"], cs: ["C#", "#9b7be0"],
  php: ["PH", "#8b8fd8"], rb: ["RB", "#e0565b"], sql: ["DB", "#d6a75a"], yml: ["Y", "#c26a6a"], yaml: ["Y", "#c26a6a"],
  toml: ["T", "#a98a6b"], sh: ["$", "#7fbf6a"], ps1: ["PS", "#5a8fd8"], svg: ["SV", "#e6a44d"], png: ["IM", "#7fbf9a"],
  jpg: ["IM", "#7fbf9a"], jpeg: ["IM", "#7fbf9a"], gif: ["IM", "#7fbf9a"], webp: ["IM", "#7fbf9a"], lock: ["🔒", "#8b8f99"],
  env: ["E", "#e0c25a"], txt: ["≡", "#9aa4b5"], vue: ["V", "#5fc88f"], svelte: ["S", "#ff6a3d"], dart: ["DT", "#4fb6e8"],
  kt: ["KT", "#a07be8"], swift: ["SW", "#f0743f"], c: ["C", "#7f9ccf"], cpp: ["C+", "#7f9ccf"], h: ["H", "#9f7fcf"],
};

export function fileIcon(name: string) {
  const lower = name.toLowerCase();
  const ext = lower.startsWith(".env") ? "env" : lower.split(".").pop() ?? "";
  const [txt, color] = MAP[ext] ?? ["·", "#7c7f88"];
  return <span className="ficon" style={{ color }}>{txt}</span>;
}
