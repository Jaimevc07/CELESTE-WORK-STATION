# Asistente de notas — diseño corto

## Intención
Un chat aparte dentro del panel de Notas para pedirle a Claude tareas sobre las notas
("del listado de la nota 2 agrega y organiza esta información", "la sección 3 usó X, que afecta
a la sección 4…") sin pasar por el chat principal. Se abre con una carita flotante abajo a la
derecha del panel, al estilo Notion.

## Objetivos
- Trabaja sobre la nota abierta **o** sobre cualquier/todas las notas del proyecto.
- Aplica los cambios directamente; el editor ya recarga la nota al cambiar en disco (`ws.fsVersion`).
- Conversación con memoria mientras se trabaja; botón "Nueva conversación".
- Modelo **Sonnet por defecto**, con opción de cambiar a **Haiku** (guardado por proyecto).

## No-objetivos / anti-objetivos
- No toca código ni archivos fuera de `.celeste/notas/` — sería un fallo aunque "funcione".
- No ensucia el chat principal ni necesita una pestaña de chat abierta.
- No es un segundo chat completo (sin comandos `/`, sin adjuntar archivos, sin modo plan).

## Enfoques considerados
- **A. Proceso propio de Claude Code (elegido):** reutiliza `claudeStart` con un `tabId` oculto
  (`notes-<root>`), cwd = raíz del proyecto. Independiente y con contexto de notas.
  Coste: unos segundos de arranque la primera vez y uso de la cuenta.
- B. Reenviar la orden al chat principal: más simple, pero mezcla conversaciones y exige un chat abierto.
- (Descartado) Llamada directa a la API: la app usa la sesión de Claude Code, no hay API key.

## Diseño
- **UI:** botón flotante redondo con carita en la esquina inferior derecha de `<aside class="notes">`.
  Al pulsarlo se abre una ventanita (≈ 60% del alto del panel) con: cabecera (título "Asistente",
  selector Sonnet/Haiku, "Nueva conversación", cerrar), lista de mensajes (respuestas en Markdown
  sencillo, indicador "trabajando…", nota de qué archivos tocó), y caja de texto (Enter envía,
  Shift+Enter salto de línea). Encima de la caja, un chip "📄 Nota actual: X" cuando hay nota
  abierta; se puede quitar con ×.
- **Contexto que se envía:** cada mensaje lleva la ruta de la nota actual (si el chip está) y la
  lista de títulos/carpetas de todas las notas, para que "la nota 2" o "la nota de Ventas" se resuelvan.
- **Reglas (system prompt añadido):** eres el asistente de notas de Celeste; solo lees/escribes
  Markdown dentro de `.celeste/notas/`; respeta el formato existente (títulos, listas, tareas,
  `[[enlaces]]`); responde breve en español diciendo qué cambiaste.
- **Seguridad:** el proceso arranca en modo de permisos `default` (no `acceptEdits`, que saltaría
  el filtro) y el asistente responde él mismo a las peticiones de permiso (`can_use_tool`):
  permite Edit/Write/MultiEdit solo si la ruta está dentro de `.celeste/notas/`; deniega todo lo
  demás (Bash, web, escrituras fuera de notas). Las lecturas (Read/Glob/Grep) las permite Claude
  Code sin preguntar; son de solo lectura y el system prompt le indica limitarse a las notas.
  Además el proceso arranca restringido: `--tools Read,Glob,Grep,Edit,Write,MultiEdit`,
  `--strict-mcp-config`, `--setting-sources user` y sin `--allow-dangerously-skip-permissions`,
  para que reglas "permitir siempre" del proyecto o servidores MCP no salten el filtro.
- **Backend:** `claude_start` acepta un parámetro opcional `appendSystemPrompt`
  (→ `--append-system-prompt`). Nada más cambia en Rust.
- **Ciclo de vida:** el proceso arranca al abrir la ventanita por primera vez y se detiene al
  cerrar el panel de Notas o el proyecto. La sesión se recuerda por proyecto (localStorage) para
  retomar la conversación.

## Decisiones dejadas al implementador
- Icono exacto de la carita (SVG propio en `ui/icons.tsx`), animaciones y estilos, siguiendo el
  diseño actual de la app.
- Reutilizar `lib/chat.ts` para interpretar eventos o un lector mínimo propio.
