---
name: relay-desktop-ui
description: >-
  Reglas de diseño, layout, tokens Caelestia, transparencia Hyprland e invariantes
  de interacción de la interfaz Svelte 5 + CSS nativo + xterm.js de Relay.
---

# Relay Desktop UI (Svelte 5 + Caelestia + Hyprland)

Aplica esta skill siempre que crees o modifiques componentes visuales, estilos o interacciones en `src/`.

## 1. Sistema de tokens Caelestia y transparencia
- **Nunca hardcodear colores** en componentes; consumir siempre las variables CSS semánticas generadas desde `~/.local/state/caelestia/scheme.json` (`--bg`, `--surface`, `--surface-elevated`, `--surface-hover`, `--text`, `--muted`, `--border`, `--primary`, `--on-primary`, `--tertiary`, `--on-tertiary`, `--error`, `--success`).
- **Transparencia real en Hyprland:** las superficies base usan canales RGB de Caelestia combinados con `--window-opacity`, manteniendo contraste AA+ en `mode: "light"` y `mode: "dark"`.
- **Acentos semánticos:** `primary` identifica a `agy`, `tertiary` identifica a `codex`, `success` identifica a `fish`, y `error` / `outline` reservado a alertas o pausa.
- **`xterm.js` sincronizado y compatible con OSC 11:** mapear `term0`–`term15` + `onSurface` + `primary` de `scheme.json` con `background: rgba(<RGB de Caelestia>, 0)` y `allowTransparency: true` (así se mantiene 100 % transparente pero responde a OSC 11 con el color real claro/oscuro).

## 2. Invariantes de layout (Diseño v4)
- **Estética *soft* y espaciosa sin "carditis":** estructurar con líneas divisorias de `1px solid var(--border)` y espaciado limpio; evitar sombras pesadas y neones.
- **Ventana sin barra nativa:** `decorations: false` con `data-tauri-drag-region` en espacios vacíos de la barra superior.
- **Tira vertical fina (*Icon Rail*, ~42 px):** 5 secciones (`Trabajo`, `Cuotas`, `Actividad`, `Historial`, `Ajustes`).
- **Pestañas composables (sin modos rígidos forzados):**
  - Cada pestaña está ligada a una carpeta (`cwd`) y arranca con un lanzador limpio para elegir qué desplegar (`+ agy`, `+ codex`, `+ fish`, `+ Dual`), permitiendo además añadir cualquier combinación dentro de la misma pestaña (`agy + fish`, `3× fish`, `agy + codex + fish`, etc.).
  - **Prohibido** añadir un desplegable fijo de carpetas en la barra superior.
  - Los controles de **Director (`★`)** y **`■ Pausa / ▶ Reanudar`** solo aparecen cuando la pestaña contiene tanto `agy` como `codex`.
- **Área de terminales con auto-tiling (sin barras extra intermedias):**
  - Las pestañas de la barra superior separan zonas de trabajo; el botón `+ Panel` acopla más paneles (`agy`, `codex`, `fish`) dentro de la pestaña actual y se acomodan automáticamente (1 = 100 %, 2 = 50/50, 3 = Hyprland `dwindle` 1 izq + 2 der, 4 = 2×2).
  - Foco rápido con clic, `Alt+1..9` o `Alt+←/→`; maximizar/restaurar un panel puntual con `⤢` / `Alt+Z` sin desmontar los demás.
- **Panel de Chat:**
  - Arrastrable izquierda ↔ derecha desde su cabecera (`⠿`), borde interior redimensionable y plegable (`Ctrl+B`).
  - **Franja viva colapsable de comandos de fondo** encima del conmutador `Chat | Agentes | Actividad` (nunca una 4.ª pestaña oculta).
  - Autocompletado con **`Tab`** (`fish complete -C` para `fish`; rutas del workspace y `@menciones` para `agy`/`codex`).
  - Desplegable unificado de permisos: `Plan`, `Preguntar`, `Auto-editar`, `Autónomo`.

## 3. Reglas técnicas Svelte 5 y terminales
- Usar únicamente **Svelte 5 Runes** (`$state`, `$derived`, `$effect`, `$props`); nada de sintaxis legacy (`export let`, `$:`, `{@const}`).
- Usar **CSS nativo encapsulado** por componente + `src/app.css` para tokens globales; no introducir librerías CSS externas.
- **Preservar terminales vivas:** al cambiar entre paneles, pestañas o vistas del Icon Rail, ocultar con CSS (`display: none`) en lugar de desmontar `TerminalPane`, manteniendo vivos PTY y scrollback.
- Recalcular `fitAddon.fit()` y sincronizar `resize_pty` con `ResizeObserver` cuando un panel cambia de tamaño o vuelve a ser visible.
