import { expect, test } from "vitest";
import { chatTitle, suggestProjectName } from "./quick";

test("título corto se queda igual", () => expect(chatTitle("  hola   mundo ")).toBe("hola mundo"));
test("título largo se corta a 28 con …", () => expect(chatTitle("a".repeat(40))).toBe("a".repeat(28) + "…"));
test("título vacío", () => expect(chatTitle("   ")).toBe("Nuevo chat"));

test("nombre de proyecto sin signos", () => expect(suggestProjectName("¿Qué es X?")).toBe("qué-es-x"));
test("nombre sin caracteres inválidos", () => expect(suggestProjectName('a/b:c*"d')).toBe("a-b-c-d"));
test("nombre vacío", () => expect(suggestProjectName("…")).toBe("chat-rapido"));
