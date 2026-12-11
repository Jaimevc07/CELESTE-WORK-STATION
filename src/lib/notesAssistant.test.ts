import { expect, test } from "vitest";
import { buildPrompt, decideTool, isInsideNotes, stripContext } from "./notesAssistant";

const R = "C:\\Proj";

test("dentro de notas, absoluta con \\", () => expect(isInsideNotes(R, "C:\\Proj\\.celeste\\notas\\Ventas\\a.md")).toBe(true));
test("mayúsculas distintas", () => expect(isInsideNotes(R, "c:/proj/.Celeste/Notas/a.md")).toBe(true));
test("relativa", () => expect(isInsideNotes(R, ".celeste/notas/x.md")).toBe(true));
test("traversal", () => expect(isInsideNotes(R, ".celeste/notas/../../src/main.tsx")).toBe(false));
test("fuera", () => expect(isInsideNotes(R, "C:\\Proj\\src\\a.ts")).toBe(false));
test("la carpeta en sí no cuenta como prefijo de otra", () => expect(isInsideNotes(R, "C:\\Proj\\.celeste\\notas-x\\a.md")).toBe(false));
test("ruta vacía o ausente", () => expect(isInsideNotes(R, "")).toBe(false));

test("Edit dentro → allow con el mismo input", () =>
  expect(decideTool(R, "Edit", { file_path: ".celeste/notas/a.md" })).toEqual({ behavior: "allow", updatedInput: { file_path: ".celeste/notas/a.md" } }));
test("Write fuera → deny", () => expect(decideTool(R, "Write", { file_path: "src/a.ts" }).behavior).toBe("deny"));
test("MultiEdit con traversal → deny", () => expect(decideTool(R, "MultiEdit", { file_path: ".celeste/notas/../x.ts" }).behavior).toBe("deny"));
test("Bash → deny", () => expect(decideTool(R, "Bash", { command: "dir" }).behavior).toBe("deny"));
test("Read → allow", () => expect(decideTool(R, "Read", { file_path: "src/a.ts" }).behavior).toBe("allow"));

test("prompt incluye nota actual y lista", () => {
  const p = buildPrompt("agrega X", ".celeste/notas/Ventas/Plan.md", [{ rel: ".celeste/notas/Ventas/Plan.md", path: "", title: "Plan", folder: "Ventas" }]);
  expect(p).toContain("Nota actual: .celeste/notas/Ventas/Plan.md");
  expect(p).toContain("Ventas / Plan");
  expect(p.endsWith("agrega X")).toBe(true);
});
test("prompt sin nota actual", () => expect(buildPrompt("hola", null, [])).not.toContain("Nota actual"));

test("stripContext devuelve solo el texto del usuario", () => {
  const p = buildPrompt("línea 1\n\nlínea 2", ".celeste/notas/a.md", [{ rel: ".celeste/notas/a.md", path: "", title: "a", folder: "" }]);
  expect(stripContext(p)).toBe("línea 1\n\nlínea 2");
  expect(stripContext("sin contexto")).toBe("sin contexto");
});
