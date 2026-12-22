# Relay

Aplicación de escritorio nativa (Tauri v2 + Rust + Svelte 5 + `portable-pty` + `xterm.js`) para trabajar con Antigravity (`agy`), Codex (`codex`) y terminales `fish` desde una interfaz unificada adaptada dinámicamente a Caelestia en NixOS + Hyprland.

## Instalación local en NixOS / Hyprland (`Win+R`)

Compila el binario *release* optimizado, instala los iconos vectoriales (`hicolor`) y registra la entrada de escritorio (`~/.local/share/applications/relay.desktop` + `~/.local/bin/relay`):

```bash
./scripts/install-local.sh
```

Tras instalar, puedes abrirlo directamente desde **`Win+R` → `relay`** (Caelestia launcher) o ejecutando `relay` / `relay .` desde cualquier terminal.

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
nix develop -c cargo test --manifest-path src-tauri/Cargo.toml
```

## Ejemplos

- [`examples/first-dual-portfolio/`](examples/first-dual-portfolio/README.md): primera prueba real ejecutada en vivo en **Modo Equipo** (`agy` ★ Director + `codex` Colaborador), incluyendo el reparto de tareas, el contrato compartido vía `relay_bus`, el código generado y su verificador automático.
- [`examples/snkrs-store/`](examples/snkrs-store/README.md): segunda prueba real en **Modo Equipo** ya con comunicación MCP bidireccional completa (`agy ↔ codex`), tienda de sneakers con catálogo de 10 pares (J1 High/Mid/Low, Dunk SB, J4), SVGs por silueta, filtros, selector de talla EU y carrito persistente verificado.
- [`examples/dual-focus-timer/`](examples/dual-focus-timer/index.html): tercera prueba real en **Modo Equipo** (`agy` HTML/CSS + contrato `dual-focus-timer-dom-contract` vía MCP; `codex` lógica JS, persistencia y verificador [`verify.mjs`](examples/dual-focus-timer/verify.mjs)), validando además la telemetría de tokens en vivo y `config.toml` de Fase 3.
