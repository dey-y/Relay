---
name: relay-runtime
description: >-
  Guía técnica del backend Rust de Relay (Tauri v2, portable-pty, adaptadores
  agy/codex/fish, watcher Caelestia, NixOS/Hyprland y frontera SSOT).
---

# Relay Runtime (Rust + Tauri v2 + Agentes JSON + PTY + NixOS)

Aplica esta skill siempre que trabajes en `src-tauri/`, `flake.nix`, IPC entre Svelte y Rust, o integración con `agy`, `codex`, `fish` y Caelestia.

## 1. Ejecución estructurada de agentes (`src-tauri/src/agents.rs` — ADR 14)
- **`agy` y `codex` NO se renderizan como TUIs crudos**, sino vía sus protocolos JSON locales (100 % BYOS):
  - `agy`: `--mode <mode> --output-format stream-json [--conversation <id>] --print=<prompt>` (emite `text_delta`, `tool`, `result` con `conversation_id` y `usage`).
  - `codex`: `codex exec --json --skip-git-repo-check -c sandbox_mode="<mode>" -` y en turnos siguientes `codex exec resume <thread_id> --json ... -` (prompt por stdin; emite `thread.started`, `item.started`/`item.completed` de `command_execution` y `agent_message`, `turn.completed.usage`).
- Guardar el `Child` activo por `slot_id` en `AgentRunner` para soportar cancelación inmediata (`cancel_agent_turn`) y limpieza total en `RunEvent::Exit`.

## 2. Gestión de PTYs para `fish` (`portable-pty`)
- Cada terminal tiene un identificador único (`pty_id`) gestionado en un registro concurrente seguro (`Arc<Mutex<HashMap<String, PtySession>>>`).
- **Streaming UTF-8 seguro:** las lecturas de bytes del PTY pueden cortar secuencias UTF-8 multibyte (Nerd Fonts, emojis, caracteres de caja). Mantener un buffer residual de hasta 3 bytes incompletos entre lecturas antes de emitir `pty:data` al frontend.
- **Limpieza garantizada:** al cerrar una pestaña, reiniciar una terminal o salir de la app, cerrar el escritor PTY y terminar ordenadamente el proceso hijo (`child.kill()`).
- **Subcarpeta activa (`cwd`):** en Linux, resolver `/proc/<pid>/cwd` (y si hay un proceso hijo en primer plano, priorizar su `cwd` cuando sea legible) para emitir cambios reales de carpeta sin depender de secuencias OSC 7 del TUI.

## 2. Adaptadores CLI e inyección de prompts
Centralizar toda lógica específica de cada CLI en `src-tauri/src/adapters.rs`:

| Modo permiso | `agy` | `codex` |
| :--- | :--- | :--- |
| `plan` | `--mode plan` | `-s read-only -a on-request` |
| `ask` | *(sin flag extra)* | `-s workspace-write -a untrusted` |
| `auto-edit` | `--mode accept-edits` | `-s workspace-write -a on-request` |
| `autonomous` | `--mode auto` | `-s workspace-write -a never` |

- **Inyección limpia de prompts (`send_prompt`):** para `agy` y `codex` (TUIs interactivos), envolver el texto en *bracketed paste* (`\x1b[200~<prompt>\x1b[201~`), esperar brevemente (~40–60 ms) y enviar `\r` para que prompts multilínea no se fragmenten ni ejecuten prematuramente. Para `fish`, enviar texto + `\r` directamente (o bracketed paste limpio).
- Configurar siempre `TERM=xterm-256color` y `COLORTERM=truecolor` en el entorno de cada PTY.

## 3. Watcher en vivo de Caelestia
- Observar el **directorio padre** `~/.local/state/caelestia/` con `notify` (no solo el archivo `scheme.json`), porque las actualizaciones atómicas por `rename` invalidan watchers directos de archivo.
- Filtrar eventos sobre `scheme.json`, aplicar debounce corto (~60–100 ms) y validar el parseo JSON antes de emitir `caelestia:scheme-changed`.
- Si `scheme.json` no existe o falla temporalmente, entregar un esquema fallback sobrio sin romper el arranque.

## 4. Entorno NixOS + Hyprland y frontera SSOT
- **No forzar `WEBKIT_DISABLE_DMABUF_RENDERER=1`** en `flake.nix` ni en `main.rs`: en WebKitGTK `2.54+` (NixOS 26.05) con `transparent: true` bajo Hyprland/Wayland rompe el *damage tracking* y deja la ventana sin pintar salvo las zonas animadas. Usar el renderizador nativo por defecto de WebKitGTK.
- En `pnpm-workspace.yaml` mantener `allowBuilds: { esbuild: true }` por compatibilidad con `pnpm 11`.
- Nunca escribir logs crudos ni sesiones dentro del repositorio ni en `MyVault`; los datos locales de runtime van en `~/.local/share/relay/` y la configuración en `~/.config/relay/`.
