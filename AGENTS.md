# AGENTS.md — Relay (Reglas del repositorio)

## Fuente Única de Verdad (SSOT)
- Toda la documentación viva del proyecto (arquitectura, diseño UI/UX v3, ADRs, roadmap y estado actual) vive exclusivamente en `/home/dey/Workspace/MyVault/01_Proyectos/Relay/`.
- **No crear** carpetas `docs/`, planes ni diarios paralelos dentro de este repositorio.
- **No guardar** trazas crudas ni sesiones dentro del repo; pertenecen a `~/.local/share/relay/sessions/`.

## Reglas de código
- **Stack:** Tauri v2 (`src-tauri/`, Rust) + Svelte 5 Runes + TypeScript + CSS nativo + `xterm.js` (`src/`).
- **Entorno NixOS:** ejecutar comandos de desarrollo (`pnpm`, `cargo`, `cargo tauri`) dentro de `nix develop`.
- **Estética:** consumir siempre los tokens dinámicos de Caelestia (`scheme.json`) vía variables CSS semánticas; sin colores fijos ni librerías CSS externas.
- **Skills compartidas:** consultar `.agents/skills/` (`svelte-core-bestpractices`, `relay-desktop-ui`, `relay-runtime`) antes de modificar UI o el runtime Rust/PTY.
