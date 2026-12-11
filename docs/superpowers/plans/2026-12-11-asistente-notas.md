# Asistente de notas Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un mini-chat flotante (carita abajo a la derecha) en el panel de Notas que pide a Claude editar las notas del proyecto.

**Architecture:** Un proceso de Claude Code propio (`tabId = "notes-" + root`) arrancado con `api.claudeStart` en modo `default`, con un system prompt añadido. La UI reutiliza `chatReducer` de `lib/chat.ts` para los mensajes y responde ella misma a `can_use_tool` con una función pura que solo deja escribir dentro de `.celeste/notas/`.

**Tech Stack:** Tauri 2 (Rust), React 19, TypeScript, Vite; Vitest (nuevo, solo dev) para la lógica pura.

**Spec:** `docs/superpowers/specs/2026-12-11-asistente-notas-design.md`

## Global Constraints

- Textos de la UI en español.
- Modelos: `sonnet` por defecto, `haiku` opcional; guardado en `localStorage` `celeste.notesAi.model.<root>`.
- Sesión guardada en `localStorage` `celeste.notesAi.session.<root>`.
- Escrituras permitidas solo bajo `<root>/.celeste/notas/` (`NOTES_DIR` de `lib/notes.ts`).
- `permissionMode` siempre `"default"` para este proceso.
- No cambiar el comportamiento del chat principal.

## Review Focus

- Ruta con `..` (`.celeste/notas/../../src/main.tsx`) → denegada (test en Task 2).
- Rutas Windows con `\` y mayúsculas distintas (`C:\Proj\.Celeste\Notas\a.md`) → permitidas si están dentro (test en Task 2).
- Ruta relativa (`.celeste/notas/x.md`) → se resuelve contra la raíz y se permite (test en Task 2).
- Claude termina inesperadamente (`claude-exit`) mientras trabaja → `busy` vuelve a false y se muestra el error; el siguiente mensaje rearranca el proceso (Task 3, verificación manual).
- Cerrar el panel de Notas con el asistente trabajando → el proceso se detiene (`claudeStop` en el cleanup) (Task 3, verificación manual).

---

### Task 1: `appendSystemPrompt` en `claude_start`

**Files:**
- Modify: `src-tauri/src/claude.rs:81-124` (nuevo parámetro `append_system_prompt: Option<String>` → `cmd.args(["--append-system-prompt", &s])` si no está vacío)
- Modify: `src-tauri/src/lib.rs:283-307` (nuevo argumento `append_system_prompt: Option<String>` pasado a `start`)
- Modify: `src/lib/api.ts:72-83` (campo opcional `appendSystemPrompt?: string | null`)

**Interfaces:**
- Produces: `api.claudeStart({ ..., appendSystemPrompt?: string | null })`

- [ ] **Step 1:** Añadir el parámetro en los tres sitios. El chat principal no lo pasa (queda `None`).
- [ ] **Step 2:** Verificar: `cd src-tauri && cargo check` → sin errores; `npx tsc --noEmit` → sin errores.
- [ ] **Step 3:** Commit `feat: claude_start acepta appendSystemPrompt`.

### Task 2: Lógica pura del asistente (`src/lib/notesAssistant.ts`)

**Files:**
- Create: `src/lib/notesAssistant.ts`
- Create: `src/lib/notesAssistant.test.ts`
- Modify: `package.json` (devDependency `vitest`, script `"test": "vitest run"`)

**Interfaces:**
- Consumes: `NOTES_DIR`, `NoteInfo` de `src/lib/notes.ts`; tipo `PermissionDecision` de `src/chat/PermissionCard.tsx`.
- Produces:
  - `NOTES_AI_MODELS: { value: "sonnet" | "haiku"; label: string }[]` (`[{sonnet,"Sonnet"},{haiku,"Haiku"}]`)
  - `NOTES_SYSTEM_PROMPT: string` — en español: eres el asistente de notas de Celeste; las notas son Markdown en `.celeste/notas/`; solo lees y escribes ahí; respeta títulos, listas, tareas `- [ ]` y `[[enlaces]]`; para crear una nota usa `.celeste/notas/<Carpeta>/<Título>.md`; responde breve en español indicando qué cambiaste.
  - `isInsideNotes(root: string, path: string): boolean`
  - `decideTool(root: string, toolName: string, input: any): PermissionDecision`
  - `buildPrompt(text: string, currentRel: string | null, notes: NoteInfo[]): string`

- [ ] **Step 1: Escribir los tests que fallan**

```ts
const R = "C:\\Proj";
test("dentro de notas, absoluta con \\", () => expect(isInsideNotes(R, "C:\\Proj\\.celeste\\notas\\Ventas\\a.md")).toBe(true));
test("mayúsculas distintas", () => expect(isInsideNotes(R, "c:/proj/.Celeste/Notas/a.md")).toBe(true));
test("relativa", () => expect(isInsideNotes(R, ".celeste/notas/x.md")).toBe(true));
test("traversal", () => expect(isInsideNotes(R, ".celeste/notas/../../src/main.tsx")).toBe(false));
test("fuera", () => expect(isInsideNotes(R, "C:\\Proj\\src\\a.ts")).toBe(false));
test("la carpeta en sí no cuenta como prefijo de otra", () => expect(isInsideNotes(R, "C:\\Proj\\.celeste\\notas-x\\a.md")).toBe(false));
test("Edit dentro → allow con el mismo input", () => expect(decideTool(R, "Edit", { file_path: ".celeste/notas/a.md" })).toEqual({ behavior: "allow", updatedInput: { file_path: ".celeste/notas/a.md" } }));
test("Write fuera → deny", () => expect(decideTool(R, "Write", { file_path: "src/a.ts" }).behavior).toBe("deny"));
test("Bash → deny", () => expect(decideTool(R, "Bash", { command: "dir" }).behavior).toBe("deny"));
test("Read → allow", () => expect(decideTool(R, "Read", { file_path: "src/a.ts" }).behavior).toBe("allow"));
test("prompt incluye nota actual y lista", () => {
  const p = buildPrompt("agrega X", ".celeste/notas/Ventas/Plan.md", [{ rel: ".celeste/notas/Ventas/Plan.md", path: "", title: "Plan", folder: "Ventas" }]);
  expect(p).toContain("Nota actual: .celeste/notas/Ventas/Plan.md");
  expect(p).toContain("Ventas / Plan");
  expect(p.endsWith("agrega X")).toBe(true);
});
test("prompt sin nota actual", () => expect(buildPrompt("hola", null, [])).not.toContain("Nota actual"));
```

- [ ] **Step 2:** `npm i -D vitest` y `npx vitest run src/lib/notesAssistant.test.ts` → FAIL (módulo inexistente).
- [ ] **Step 3: Implementar.** `isInsideNotes`: pasar `\`→`/`, resolver relativas contra `root`, colapsar `.`/`..`, comparar en minúsculas con prefijo `<root>/.celeste/notas/`. `decideTool`: `Read|Glob|Grep|LS` → allow; `Edit|Write|MultiEdit` → allow solo si `isInsideNotes(root, input.file_path)`, si no deny `"Solo puedo modificar archivos dentro de .celeste/notas/."`; cualquier otro → deny `"El asistente de notas no puede usar esta herramienta."`. `buildPrompt`: bloque `[Contexto]` con `Nota actual: <rel>` (si hay) y `Notas del proyecto:` una línea por nota `- <folder / >title (rel)`, luego línea en blanco y el texto del usuario al final.
- [ ] **Step 4:** `npx vitest run` → PASS; `npx tsc --noEmit` → sin errores (si tsc incluye el test, excluir `*.test.ts` en `tsconfig.json` o añadir tipos de vitest).
- [ ] **Step 5:** Commit `feat: lógica del asistente de notas`.

### Task 3: UI — carita flotante y ventana del asistente

**Files:**
- Create: `src/workspace/NotesAssistant.tsx`
- Modify: `src/ui/icons.tsx` (nuevo `IconSmile({ size })`, SVG de carita en el estilo de los demás iconos)
- Modify: `src/workspace/NotesPanel.tsx:37,250-322` (pasar la nota abierta; montar `<NotesAssistant currentPath={openNote} />` dentro de `<aside className="notes">`)
- Modify: `src/styles.css` (clases `.na-fab`, `.na-pop`, `.na-head`, `.na-msgs`, `.na-chip`, `.na-input`; `.notes` necesita `position: relative`)

**Interfaces:**
- Consumes: Task 1 `api.claudeStart({..., appendSystemPrompt})`; Task 2 `NOTES_AI_MODELS`, `NOTES_SYSTEM_PROMPT`, `decideTool`, `buildPrompt`; `chatReducer`, `initialChat` de `lib/chat.ts`; `listNotes` de `lib/notes.ts`; `useWorkspace()` (`root`, `toast`).
- Produces: `export function NotesAssistant({ currentPath }: { currentPath: string | null })`

- [ ] **Step 1: Componente.** Comportamiento fijado:
  - Botón `.na-fab` redondo abajo a la derecha con `IconSmile`, título "Asistente de notas". Pulsar alterna la ventana `.na-pop`.
  - Arranque perezoso al primer envío o al abrir: `claudeStart({ tabId: "notes-"+root, cwd: root, sessionId, resume, model, permissionMode: "default", appendSystemPrompt: NOTES_SYSTEM_PROMPT })`, luego `control_request { subtype: "initialize", hooks: null }` como en `ChatPanel.tsx:170`. `resume` = hay sesión guardada con historial (`api.claudeHistory(sid).length > 0`); en ese caso cargar historial con `dispatch({type:"history"})`.
  - Escuchar `claude-event`/`claude-exit` filtrando por ese `tabId` (igual que `ChatPanel.tsx:89-123`). `control_request` con `can_use_tool` → responder al instante `control_response { subtype: "success", request_id, response: decideTool(root, tool_name, input) }` sin mostrar tarjeta; otros `control_request` → error "No soportado". Resto → `dispatch({type:"event"})`.
  - Mostrar solo entradas `user` (texto que escribió el usuario, no el prompt con contexto), `text` (Markdown con `react-markdown`) y `notice`; las `tool` de Edit/Write como línea pequeña "✎ editó <título>". Indicador "Trabajando…" cuando `busy`.
  - Chip `.na-chip` "📄 <título>" cuando `currentPath` no es null; × lo oculta hasta que cambie la nota abierta.
  - Enviar: `dispatch({type:"userSend", text})`, luego `claudeSend(tabId, { type:"user", message:{ role:"user", content: buildPrompt(text, chipRel, await listNotes(root)) }, parent_tool_use_id:null, session_id })`. Enter envía, Shift+Enter salto de línea; deshabilitado vacío.
  - Cabecera: "Asistente", `<select>` Sonnet/Haiku (cambiar → guarda y reinicia el proceso con la misma sesión), botón "Nueva conversación" (stop, nueva `sessionId`, limpiar entradas), botón ×, botón detener cuando `busy` (`control_request { subtype: "interrupt" }`).
  - `claude-exit` con código ≠ 0 → notice de error; marcar no-arrancado para que el siguiente envío rearranque.
  - Cleanup al desmontar: `api.claudeStop(tabId)`.
- [ ] **Step 2: Estilos** coherentes con `.notes` actual (variables CSS existentes, animación corta de entrada).
- [ ] **Step 3: Verificar.** `npx tsc --noEmit` y `npx vitest run` → OK. `npm run tauri dev`, abrir un proyecto, panel de Notas:
  1. Con nota "Plan" abierta: "agrega a la lista: revisar precios" → la nota se actualiza sola.
  2. Sin chip: "en la nota Ventas añade una sección Resumen" → edita esa nota.
  3. "crea un archivo src/test.txt" → no se crea; el asistente dice que no puede.
  4. Cambiar a Haiku y repetir 1. "Nueva conversación" limpia el chat.
  5. Cerrar el panel mientras trabaja → no queda proceso (`claudeIsRunning` false).
- [ ] **Step 4:** Commit `feat: asistente de notas con carita flotante`.
