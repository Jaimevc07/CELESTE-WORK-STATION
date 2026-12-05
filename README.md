# Celeste Work Station

Editor de escritorio (Tauri 2 + Rust + React) para trabajar cada proyecto en su propio entorno con
varias pestañas de chat de Claude Code en paralelo.

## Requisitos

- Rust (`rustup`) y Visual Studio Build Tools (C++)
- Node 20+
- Claude Code instalado y con sesión iniciada (`claude` en `~/.local/bin` o en el PATH)

## Instalar (sin compilar)

1. Ve a **Releases** en GitHub y descarga `Celeste Work Station_<versión>_x64-setup.exe`.
2. Instálalo y ábrelo. La pantalla de inicio comprueba el equipo y, con un botón, instala
   **Claude Code** e inicia sesión con tu cuenta de Claude. Git es opcional.

Para publicar una versión nueva: sube `version` en `src-tauri/tauri.conf.json` y ejecuta el workflow
**Release** desde la pestaña *Actions* (o empuja un tag `v0.2.0`). Compila en Windows y adjunta el
`.exe` y el `.msi` al release.

## Desarrollo

```bash
npm install
npm run tauri dev      # app en modo desarrollo
npm run tauri build    # instalador en src-tauri/target/release/bundle
```

## Arquitectura

| Parte | Archivo | Qué hace |
|---|---|---|
| Proyectos | `src-tauri/src/store.rs` | Lista de proyectos y pestañas, en `%APPDATA%/com.celeste.workstation/projects.json` |
| Sesiones | `src-tauri/src/claude.rs` | Un proceso `claude` por pestaña, con el protocolo `stream-json`; reenvía cada línea a la ventana |
| Comandos | `src-tauri/src/lib.rs` | Crear/clonar/abrir proyectos, ventanas por proyecto, historial y archivos |
| Inicio | `src/home/Home.tsx` | Tarjetas: New Project, Add Repo, último proyecto, recientes, “+N” |
| Proyecto | `src/workspace/Workspace.tsx` | Barra lateral de proyectos y pestañas con etiqueta y color |
| Chat | `src/chat/*` | Mensajes, herramientas (diffs, comandos, tareas, subagentes), permisos, preguntas, planes |
| Protocolo | `src/lib/chat.ts` | Convierte eventos y transcripciones guardadas en entradas del chat |

Cada ventana de proyecto tiene la etiqueta `project-<id>`; la ventana de inicio es `main`.
Las conversaciones se reanudan con `--resume <sessionId>` y el historial se lee de `~/.claude/projects`.

## Atajos

- `Ctrl+T` nueva pestaña · `Ctrl+W` cerrar · `Ctrl+Tab` siguiente · `Ctrl+1..9` ir a la pestaña
- Doble clic en una pestaña: renombrar · clic en el cuadrito de color: cambiar el color
- `Enter` enviar · `Shift+Enter` nueva línea · `Shift+Tab` cambiar modo · `Esc` interrumpir
- `/` comandos · `@` mencionar archivos · pegar o arrastrar imágenes
