// Monaco bundled locally (no CDN) with its language workers and the Celeste theme.
import * as monaco from "monaco-editor";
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
    "editor.background": "#1c1c1e",
    "editor.foreground": "#e4e4e7",
    "editorLineNumber.foreground": "#55555c",
    "editorLineNumber.activeForeground": "#b4b4bb",
    "editor.lineHighlightBackground": "#26262a",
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
    "editorGutter.background": "#1c1c1e",
    "minimap.background": "#1c1c1e",
    "scrollbarSlider.background": "#ffffff14",
    "scrollbarSlider.hoverBackground": "#ffffff24",
    "diffEditor.insertedTextBackground": "#5fd4a826",
    "diffEditor.removedTextBackground": "#ff6b7d26",
    "diffEditor.insertedLineBackground": "#5fd4a814",
    "diffEditor.removedLineBackground": "#ff6b7d14",
  },
});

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
  theme: "celeste",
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
