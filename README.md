<p align="center">
  <img src="src-tauri/icons/relay-banner.png" alt="Relay" width="100%" />
</p>

<h1 align="center">Relay</h1>

<p align="center">
  <strong>Orquestador de escritorio nativo (BYOS) para trabajar y colaborar en vivo con Antigravity (<code>agy</code>), Codex (<code>codex</code>) y terminales <code>fish</code> en NixOS + Hyprland.</strong>
</p>

> **Nota sobre el desarrollo:** Este proyecto fue **desarrollado íntegramente con inteligencia artificial**, diseñado, dirigido y validado en vivo mediante agentes de IA.

---

## ¿Por qué nace Relay?

Relay nació de una necesidad práctica del día a día: aprovechar al máximo dos suscripciones ya pagadas (**Google AI Pro** con `agy` y **ChatGPT** con `codex`, enfoque **BYOS — *Bring Your Own Subscription*** sin pagar API keys extra por token) desde una única ventana nativa, cómoda y visualmente integrada con **Hyprland + Caelestia**.

Antes de Relay, combinar ambos agentes en un mismo proyecto obligaba a abrir varias terminales, copiar y pegar contexto a mano entre un CLI y otro, convivir con interfaces ASCII ruidosas o perder de vista qué comandos estaba ejecutando cada agente y cuánta cuota quedaba.

**El objetivo de Relay es invertir esa dinámica:**
- **Tú actúas como Mente Maestra:** defines el objetivo desde un único Centro de mando, apruebas el plan antes de tocar archivos y solo intervienes para decidir o redirigir.
- **Colaboración real en vivo (`agy ↔ codex`):** un **Broker MCP local embebido** (`relay_bus`) permite que ambos agentes compartan contratos, se repartan subtareas, bloqueen archivos compartidos y se pasen el relevo con contexto (`⇄ Relevar`) sin convertirte en mensajero entre terminales.
- **Transparencia y control total:** ves en directo el trabajo estructurado de cada agente, los comandos en segundo plano, el consumo de tokens paso a paso y tus cuotas reales sin salir de la app.

---

## Qué incluye (`v0.4.0`)

- **Estética Caelestia en vivo + Hyprland:** sincronización automática con `~/.local/state/caelestia/scheme.json` (modo claro/oscuro y cambios de wallpaper), transparencia selectiva con *blur* solo en los paneles de trabajo y animaciones suaves (`Ctrl+B`, auto-tiling y modales).
- **Renderizado estructurado + `fish` PTY real:** `agy --output-format stream-json` y `codex exec --json` con Markdown limpio, herramientas desplegables y selector de modelo/*effort*, combinados con terminales reales `fish` (`portable-pty` + `xterm.js`) en un árbol binario de splits con *drag & drop* direccional.
- **Modo Manual y Modo Equipo (Broker MCP `relay_bus`):** arranque en Manual por defecto; al pasar a **Equipo** (o con `/dual <objetivo>`), el agente líder propone un **Plan inicial obligatorio** antes de editar nada y coordina subtareas, contratos y candados con el segundo agente.
- **Relevo inteligente (`⇄ Relevar`) y Modo Aislado (`git worktree`):** traspasa el liderazgo con resumen de turnos, estado Git y tareas pendientes en un clic, o activa `⎇ Aislado` para que cada agente trabaje en su propio *worktree* temporal con visor comparativo de diffs y merge seguro.
- **Cuotas, Tokens en vivo y Mapa de calor:** anillos SVG leyendo `agy usage --json` y rollouts de `~/.codex/sessions/`, micro-lectura 5 h en la barra superior, telemetría de tokens en directo en cada panel, mapa de calor de los últimos 6 meses y trazas locales en `~/.local/share/relay/` con exportación manual a Obsidian (`MyVault`).
- **Proyectos y Chats:** cajón lateral con `Ctrl+Shift+B` para organizar proyectos fijados y conversaciones guardadas; las pestañas vacías muestran `Ctrl+N` para empezar a crear sin ruido visual.
- **Imágenes y capturas en Chat:** pega capturas con `Ctrl+V` (con respaldo `wl-paste` en Wayland/Hyprland), adjunta desde el selector nativo o arrastra imágenes al Centro de mando; se envían nativamente a `codex` (`-i`) y `agy` (`--add-dir` + `read_file`), se muestran en miniaturas con visor ampliado (*lightbox*) y se conservan al restaurar sesiones.

---

## Atajos rápidos

| Atajo / Comando | Acción |
| :--- | :--- |
| `Ctrl+N` | Abrir la paleta rápida para acoplar `agy`, `codex`, `fish`, `Dual` o nueva pestaña; también inicia desde el estado vacío |
| `Ctrl+Shift+B` | Abrir / cerrar el cajón lateral de Proyectos y Chats |
| `Ctrl+B` | Plegar / desplegar el Centro de mando (Chat) |
| `Alt+1` … `Alt+9` / `Alt+←` `Alt+→` | Cambiar de foco entre paneles |
| `Alt+Z` | Maximizar / restaurar el panel activo |
| `Ctrl+=` / `Ctrl+-` | Ajustar tamaño de fuente de terminales |
| `/dual <objetivo>` | Iniciar sesión colaborativa en Modo Equipo con Plan obligatorio |
| `/handover [nota]` | Pasar el relevo con contexto al otro agente |
| `/` y `Tab` (en Chat) | Menú de comandos slash y autocompletado nativo (`fish` / rutas / `@panel`) |
| `Ctrl+V` / arrastrar (en Chat) | Pegar capturas del portapapeles o adjuntar imágenes para `agy`, `codex` y `fish` |

---

## Stack y entorno (NixOS)

- **Backend:** Rust + Tauri v2 + `portable-pty` + Broker MCP Streamable HTTP + `notify` (watcher de Caelestia).
- **Frontend:** Svelte 5 (Runes) + TypeScript + CSS nativo (sin librerías externas) + `xterm.js`.
- **Entorno reproducible:** definido en `flake.nix` (`rustc`, `cargo`, `cargo-tauri`, `nodejs_22`, `pnpm`, `webkitgtk_4_1`).

## Instalación local en NixOS / Hyprland (`Win+R`)

Compila el binario *release* optimizado, instala el icono vectorial (`hicolor`) y registra el lanzador (`~/.local/bin/relay` + `~/.local/share/applications/relay.desktop`):

```bash
./scripts/install-local.sh
```

Tras instalar, puedes abrirlo directamente desde **`Win+R` → `relay`** (Caelestia launcher) o ejecutando `relay` / `relay .` desde cualquier terminal.
El instalador sustituye el binario de forma atómica, por lo que también es seguro actualizar Relay mientras está abierto.

## Desarrollo y validación

```bash
# Entrar al entorno reproducible Nix
nix develop

# Instalar dependencias frontend
pnpm install

# Ejecutar en modo desarrollo (Tauri + Vite)
cargo tauri dev

# Pasar una carpeta inicial opcional
cargo tauri dev -- -- /ruta/al/proyecto
```

```bash
# Comprobación de tipos, build y tests unitarios
nix develop -c pnpm check
nix develop -c pnpm build
nix develop -c cargo test --manifest-path src-tauri/Cargo.toml
```

---

## Ejemplos creados en vivo en Modo Equipo

- [`examples/first-dual-portfolio/`](examples/first-dual-portfolio/README.md): primera prueba real ejecutada en vivo (`agy` ★ Director + `codex` Colaborador), incluyendo el reparto de tareas, el contrato compartido vía `relay_bus`, el código generado y su verificador automático.
- [`examples/snkrs-store/`](examples/snkrs-store/README.md): segunda prueba real con comunicación MCP bidireccional completa (`agy ↔ codex`): tienda de sneakers con catálogo de 10 pares (J1 High/Mid/Low, Dunk SB, J4), SVGs por silueta, filtros, selector de talla EU y carrito persistente verificado.
- [`examples/dual-focus-timer/`](examples/dual-focus-timer/index.html): tercera prueba real (`agy` HTML/CSS + contrato `dual-focus-timer-dom-contract` vía MCP; `codex` lógica JS, persistencia y [`verify.mjs`](examples/dual-focus-timer/verify.mjs)), validando además la telemetría de tokens en vivo y `~/.config/relay/config.toml`.
