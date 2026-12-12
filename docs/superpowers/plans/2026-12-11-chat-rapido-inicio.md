# Chat rápido desde el inicio — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Preguntar a Claude desde el inicio sin proyecto y convertir el chat en proyecto cuando se quiera.

**Architecture:** Un módulo Rust `quick.rs` guarda los chats rápidos (cada uno con carpeta propia en
`<app_data>/quick/<id>`) y sabe convertirlos en proyecto moviendo la carpeta y la transcripción de
Claude Code. En el frontend, `Home.tsx` alterna entre la vista de inicio y `QuickChat.tsx`
(barra lateral + `ChatPanel` existente).

**Tech Stack:** Tauri 2 + Rust, React 19, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-11-chat-rapido-inicio-design.md`

## Global Constraints
- Textos en español. Carpeta de chats: `<app_data_dir>/quick/<id>/`. Evento: `quick-chats-changed`.
- Codificación de cwd para `~/.claude/projects`: cada carácter no ASCII-alfanumérico → `-` (igual que `sessions_dir`).
- Ventana de inicio maximizada (config y `open_home_window`).
- Respeta `prefers-reduced-motion` en la transición.

## Review Focus
- Destino de conversión ya existe y no está vacío → error claro, sin mover nada.
- Mover entre discos (`rename` falla) → copiar recursivo y borrar origen.
- Chat sin `sessionId` todavía (no se envió nada) → la conversión funciona sin copiar transcripción.
- Nombre con caracteres inválidos → mismo error que `create_project`.
- Enviar con texto vacío o solo espacios → no crea chat.

---

### Task 1: Backend `quick.rs`
**Files:** Create `src-tauri/src/quick.rs`; Modify `src-tauri/src/store.rs`, `src-tauri/src/lib.rs`.

**Interfaces (Produces):**
- `pub fn encode_cwd(cwd: &str) -> String`
- `pub fn move_dir(from: &Path, to: &Path) -> Result<(), String>` (rename, si no copy+remove)
- `QuickChat { id, created: u64, last_used: u64, tab: TabMeta }` (camelCase) en `StoreFile.quick_chats`
- Store: `quick_list()`, `quick_upsert(QuickChat)`, `quick_remove(id)`, `quick_get(id)`
- Comandos: `quick_list() -> Vec<QuickChatView>` (incluye `path`), `quick_create(label) -> QuickChatView`,
  `quick_save(id, tab: TabMeta)`, `quick_delete(id)`, `quick_to_project(id, parent, name, git_init) -> Project`

- [ ] Tests (`#[cfg(test)]` en quick.rs): `encode_cwd("C:\\Users\\a b\\x")=="C--Users-a-b-x"`; `move_dir` mueve un árbol con subcarpeta y archivo en un tempdir y el origen deja de existir.
- [ ] `cargo test quick` falla → implementar → pasa.
- [ ] Comandos + registro en `generate_handler!`; `.maximized(true)` en `open_home_window`, `"maximized": true` en `tauri.conf.json`.
- [ ] `cargo check` limpio. Commit.

### Task 2: Frontend — barra de inicio y vista de chat
**Files:** Create `src/home/QuickChat.tsx`, `src/lib/quick.ts` (+ `quick.test.ts`); Modify `src/home/Home.tsx`, `src/chat/ChatPanel.tsx`, `src/lib/api.ts`, `src/styles.css`.

**Interfaces:**
- `api.quickList/quickCreate/quickSave/quickDelete/quickToProject`
- `src/lib/quick.ts`: `chatTitle(text: string): string` (28 chars + "…", espacios colapsados), `suggestProjectName(label: string): string` (sin caracteres inválidos, espacios→"-", minúsculas, fallback "chat-rapido").
- `ChatPanel` prop opcional `initialPrompt?: string` — se envía una vez cuando el estado pasa a `ready`.

- [ ] Tests vitest de `chatTitle` y `suggestProjectName` (incluye `'¿Qué es X?'`→`"qué-es-x"`, vacío→`"chat-rapido"`); fallan → implementar → pasan.
- [ ] `Typewriter` → `HomeAsk`: input real; la animación se muestra como placeholder cuando vacío y sin foco; Enter con texto no vacío → `quickCreate` → vista chat.
- [ ] `QuickChat`: barra lateral (Nuevo chat, lista con clic derecho Renombrar/Eliminar, ← Inicio), cabecera con "Convertir en proyecto" (modal: nombre, ubicación, Git) que llama `quickToProject` y abre la ventana del proyecto.
- [ ] Transición CSS de entrada/salida. `npm test` y `npx tsc --noEmit` limpios. Commit.
