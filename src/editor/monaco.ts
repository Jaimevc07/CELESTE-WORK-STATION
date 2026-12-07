// Monaco bundled locally (no CDN) with its language workers and the Celeste theme.
import * as monaco from "monaco-editor";
import { getTheme, onTheme, type Theme } from "../lib/theme";
import EditorWorker from "monaco-editor/editor/editor.worker?worker";
import JsonWorker from "monaco-editor/language/json/json.worker?worker";
import CssWorker from "monaco-editor/language/css/css.worker?worker";
import HtmlWorker from "monaco-editor/language/html/html.worker?worker";
import TsWorker from "monaco-editor/language/typescript/ts.worker?worker";

(self as any).MonacoEnvironment = {
  getWorker(_: string, label: string) {
    if (label === "json") return new JsonWorker();
    if (label === "css" || label === "scss" || label === "less") return new CssWorker();
    if (label === "html" || label === "handlebars" || label === "razor") return new HtmlWorker();
    if (label === "typescript" || label === "javascript") return new TsWorker();
    return new EditorWorker();
  },
};

monaco.editor.defineTheme("celeste", {
  base: "vs-dark",
  inherit: true,
  rules: [
    { token: "comment", foreground: "7c7f88", fontStyle: "italic" },
    { token: "keyword", foreground: "e59b7a" },
    { token: "string", foreground: "a8d4a0" },
    { token: "number", foreground: "d7b8f3" },
    { token: "type", foreground: "8cc4ff" },
  ],
  colors: {
    "editor.background": "#15171d",
    "editor.foreground": "#e4e4e7",
    "editorLineNumber.foreground": "#55555c",
    "editorLineNumber.activeForeground": "#b4b4bb",
    "editor.lineHighlightBackground": "#1d2029",
    "editor.lineHighlightBorder": "#00000000",
    "editor.selectionBackground": "#3d4a63",
    "editor.inactiveSelectionBackground": "#33394a",
    "editorCursor.foreground": "#e8956f",
    "editorIndentGuide.background1": "#2c2c30",
    "editorIndentGuide.activeBackground1": "#45454c",
    "editorWidget.background": "#2a2a2d",
    "editorWidget.border": "#3a3a3e",
    "editorSuggestWidget.background": "#2a2a2d",
    "editorSuggestWidget.selectedBackground": "#3a3a40",
    "editorGutter.background": "#15171d",
    "minimap.background": "#15171d",
    "scrollbarSlider.background": "#ffffff14",
    "scrollbarSlider.hoverBackground": "#ffffff24",
    "diffEditor.insertedTextBackground": "#5fd4a826",
    "diffEditor.removedTextBackground": "#ff6b7d26",
    "diffEditor.insertedLineBackground": "#5fd4a814",
    "diffEditor.removedLineBackground": "#ff6b7d14",
  },
});

monaco.editor.defineTheme("celeste-light", {
  base: "vs",
  inherit: true,
  rules: [
    { token: "comment", foreground: "6e7781", fontStyle: "italic" },
    { token: "keyword", foreground: "c4432b" },
    { token: "string", foreground: "1d7a4a" },
    { token: "number", foreground: "7450d9" },
    { token: "type", foreground: "2a5fd6" },
  ],
  colors: {
    "editor.background": "#f8f8fc",
    "editor.foreground": "#1c1e2b",
    "editorLineNumber.foreground": "#a9acbd",
    "editorLineNumber.activeForeground": "#4a4d63",
    "editor.lineHighlightBackground": "#efeef8",
    "editor.lineHighlightBorder": "#00000000",
    "editor.selectionBackground": "#cfdcfb",
    "editor.inactiveSelectionBackground": "#e2e7f6",
    "editorCursor.foreground": "#c8623f",
    "editorIndentGuide.background1": "#e6e4f1",
    "editorIndentGuide.activeBackground1": "#c9c6dd",
    "editorWidget.background": "#ffffff",
    "editorWidget.border": "#dcdaea",
    "editorSuggestWidget.background": "#ffffff",
    "editorSuggestWidget.selectedBackground": "#e8edfc",
    "editorGutter.background": "#f8f8fc",
    "minimap.background": "#f8f8fc",
    "scrollbarSlider.background": "#1e204218",
    "scrollbarSlider.hoverBackground": "#1e20422c",
    "diffEditor.insertedTextBackground": "#17936b2e",
    "diffEditor.removedTextBackground": "#d63d542e",
    "diffEditor.insertedLineBackground": "#17936b14",
    "diffEditor.removedLineBackground": "#d63d5414",
  },
});

const monacoTheme = (t: Theme) => (t === "light" ? "celeste-light" : "celeste");
// setTheme is global in Monaco: every open editor follows.
onTheme((t) => monaco.editor.setTheme(monacoTheme(t)));

// Lenient TS/JS diagnostics: projects opened here often lack node_modules typings.
monaco.typescript.typescriptDefaults.setDiagnosticsOptions({ noSemanticValidation: true });
monaco.typescript.javascriptDefaults.setDiagnosticsOptions({ noSemanticValidation: true });
monaco.typescript.typescriptDefaults.setCompilerOptions({
  jsx: monaco.typescript.JsxEmit.Preserve,
  allowJs: true,
  target: monaco.typescript.ScriptTarget.ESNext,
});

// Read-only "view" languages: Monarch highlighting without the TS worker
// (used for the HEAD side of diffs, which the worker would try to diagnose).
import * as tsDef from "monaco-editor/languages/definitions/typescript/typescript";
import * as jsDef from "monaco-editor/languages/definitions/javascript/javascript";
for (const [id, def] of [["ts-view", tsDef], ["js-view", jsDef]] as const) {
  monaco.languages.register({ id });
  monaco.languages.setMonarchTokensProvider(id, (def as any).language);
  monaco.languages.setLanguageConfiguration(id, (def as any).conf);
}
export const viewLanguage = (lang: string) => (lang === "typescript" ? "ts-view" : lang === "javascript" ? "js-view" : lang);

export { monaco };

export const EDITOR_OPTIONS: monaco.editor.IStandaloneEditorConstructionOptions = {
  get theme() { return monacoTheme(getTheme()); },
  fontFamily: '"Cascadia Code", "JetBrains Mono", Consolas, monospace',
  fontSize: 13,
  lineHeight: 20,
  fontLigatures: true,
  minimap: { enabled: true, renderCharacters: false, scale: 1 },
  smoothScrolling: true,
  cursorSmoothCaretAnimation: "on",
  cursorBlinking: "smooth",
  renderLineHighlight: "all",
  scrollBeyondLastLine: false,
  padding: { top: 10 },
  bracketPairColorization: { enabled: true },
  guides: { bracketPairs: "active", indentation: true },
  stickyScroll: { enabled: true },
  automaticLayout: true,
  tabSize: 2,
  wordWrap: "off",
};
