# Chat rápido desde el inicio — diseño

## Intención
Hacer preguntas rápidas a Claude desde la pantalla de inicio sin crear un proyecto. Si la
conversación crece y vale la pena, convertirla en proyecto en cualquier momento sin perder
ni la conversación ni los archivos que Claude haya creado.

## Objetivos
- La barra del inicio (hoy la animación `Typewriter`) pasa a ser un campo de texto real,
  rediseñado de forma sutil. Mientras está vacía y sin foco sigue mostrando la animación como placeholder.
- Al enviar (Enter) el inicio hace una transición a una **vista de chat**: barra lateral izquierda
  con "Nuevo chat", la lista de chats rápidos y "← Inicio"; a la derecha el chat.
- **Convertir en proyecto** desde la cabecera del chat, en cualquier momento.
- La ventana de inicio abre **maximizada**, como las ventanas de proyecto.

## No-objetivos / anti-objetivos
- No es un segundo editor: la vista de chat no tiene árbol de archivos, git ni terminal.
- Los chats rápidos no aparecen en "Recientes" ni en la gráfica de actividad de proyectos.
- Fallo aunque "funcione": perder la conversación o los archivos al convertir; que un chat rápido
  escriba en una carpeta del usuario sin que él lo haya decidido.

## Enfoques considerados
- **A. Carpeta propia por chat, que se mueve al convertir (elegido por el usuario).**
  Cada chat rápido vive en `%APPDATA%/com.celeste.workstation/quick/<id>/`. Al convertirlo se
  mueve esa carpeta a la ubicación elegida y la conversación sigue como pestaña del proyecto.
- B. Convertir sobre una carpeta existente: los archivos creados en el chat se quedan atrás.
- C. Proyecto nuevo con un resumen del chat: pierde el historial exacto.

## Diseño
**Datos (Rust, `store.rs`).** `StoreFile` gana `quick_chats: Vec<QuickChat>` con
`{ id, created, last_used, tab: TabMeta }` (se reutiliza `TabMeta`: etiqueta, sessionId, modelo,
modo, esfuerzo). Comandos nuevos: `list_quick_chats`, `create_quick_chat` (crea la carpeta),
`save_quick_chat` (meta), `delete_quick_chat` (borra entrada y carpeta) y
`quick_chat_to_project(id, parent, name, git_init)`. Emite `quick-chats-changed`.

**Conversión (`quick_chat_to_project`).**
1. Detiene el proceso `claude` del chat.
2. Mueve la carpeta a `parent/name` (`rename`; si falla por estar en otro disco, copiar y borrar).
   Si el destino existe y no está vacío, error (como en `create_project`).
3. Copia `~/.claude/projects/<cwd-codificado-viejo>/<sessionId>.jsonl` a la carpeta codificada
   del nuevo cwd (misma codificación que `sessions_dir`), para que `--resume` la encuentre.
4. `git init` opcional, registra el proyecto con el chat como única pestaña (mismo `sessionId`),
   elimina el chat rápido de la lista y abre la ventana del proyecto (que cierra el inicio, como hoy).

**UI (`Home.tsx` + `src/home/QuickChat.tsx` nuevo).**
- Barra: input con el mismo estilo de "terminal" (prompt `›`), borde algo más visible al enfocarse
  y una pista `Enter ↵` a la derecha. Debajo, un enlace discreto "Chats rápidos (N)" si hay alguno.
- Transición: tarjetas, recientes y actividad se desvanecen y bajan; la barra sube y se convierte en
  el compositor del chat; la barra lateral entra desde la izquierda (~350 ms, respeta
  `prefers-reduced-motion`). "← Inicio" o Esc con el chat vacío hace lo inverso.
- Chat: `ChatPanel` existente con `cwd` = carpeta del chat y un `WorkspaceCtx` mínimo (sin abrir
  archivos en editor). Se le añade una prop opcional `initialPrompt` que envía el primer mensaje
  al arrancar. El título se toma del primer mensaje, como en las pestañas.
- Cabecera del chat: título, botón "Convertir en proyecto" → modal como "Nuevo proyecto"
  (nombre sugerido desde el título, ubicación por defecto, casilla Git).
- Lista lateral: clic abre; clic derecho → Renombrar / Eliminar (con confirmación).

**Ventana.** `maximized: true` en `tauri.conf.json` y `.maximized(true)` en `open_home_window`.

## Lo que queda al implementador
Detalles de estilo y tiempos de la animación; textos exactos; si el chat rápido en curso sigue
vivo al volver al inicio (propuesta: sí, mientras la ventana esté abierta).
