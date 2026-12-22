# Relay

Aplicación de escritorio nativa (Tauri v2 + Rust + Svelte 5 + `portable-pty` + `xterm.js`) para trabajar con Antigravity (`agy`), Codex (`codex`) y terminales `fish` desde una interfaz unificada adaptada dinámicamente a Caelestia en NixOS + Hyprland.

## Requisitos (NixOS)

El entorno reproducible está definido en `flake.nix` (`rustc`, `cargo`, `cargo-tauri`, `nodejs_22`, `pnpm`, `webkitgtk_4_1`).

## Desarrollo

```bash
# Entrar al entorno Nix
nix develop

# Instalar dependencias frontend
pnpm install

# Ejecutar en modo desarrollo (Tauri + Vite)
cargo tauri dev

# Pasar una carpeta inicial opcional
cargo tauri dev -- -- /ruta/al/proyecto
```

## Validación

```bash
nix develop -c pnpm check
nix develop -c pnpm build
nix develop -c cargo check --manifest-path src-tauri/Cargo.toml
```
