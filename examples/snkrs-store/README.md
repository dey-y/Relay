# Segunda prueba real en Modo Equipo — SNKRS Store (`agy` ★ + `codex`)

Tienda web estática de sneakers construida en vivo desde **Relay (Fase 2 / `v0.2`)** el 22 de diciembre de 2026 con **comunicación bidireccional completa vía Broker MCP (`relay_bus`)** entre Antigravity (`agy`, Director ★) y Codex (`codex`, Colaborador), incluyendo publicación de contratos, actualizaciones de tareas desde ambos agentes, candados cooperativos y relevos automáticos.

## Prompt original (Mente Maestra)

> *"Ayudame a prepara una web de venta de snkrs, nyade un par de jordans 1 de disitntos modeos ya sean low o mid o higth dunks sb y jordan 4 ofavor"*

## Plan inicial aprobado

- **T1 (`agy`):** Estructura HTML (`index.html`) y catálogo curado de 10 sneakers con SVGs vectoriales por silueta (`js/catalog.js`): 2× Air Jordan 1 High (*Chicago Lost & Found*, *Dark Mocha*), 2× Air Jordan 1 Mid (*Bred Toe*, *Light Smoke Grey*), 2× Air Jordan 1 Low (*Reverse Mocha*, *Dark Powder Blue UNC*), 2× Nike SB Dunk Low (*Jarritos Phantom*, *Born x Raised*) y 2× Air Jordan 4 (*Bred Reimagined*, *Nike SB Pine Green*).
- **T2 (`codex`):** Lógica de filtros por silueta, búsqueda, ordenación, selector de talla EU y carrito persistente en `localStorage` bajo `relay_snkrs_cart_v1` (`js/cart.js`, `js/app.js`).
- **T3 (`agy`):** Sistema de estilos CSS editorial streetwear responsive (`css/styles.css`).
- **T4 (`codex`):** Verificación automatizada del contrato (`verify.mjs`) y documentación base.

## Contrato compartido (`snkrs_store_v1`)

Publicado en `relay_bus` por `agy` al inicio de la ejecución:
- **`js/catalog.js`:** exporta `CATEGORIES`, `SNKRS_CATALOG` (10 pares con `palette` y `sizesEu`), `renderSneakerSvg(product)` y `formatEur(amount)`.
- **DOM (`index.html`):** `#filter-bar`, `#search-input`, `#sort-select`, `#catalog-grid`, `#product-modal`, `#cart-drawer`, `#cart-items`, `#checkout-btn`, `#toast-region`.
- **`js/cart.js`:** helpers puros compatibles con Node (`loadCart`, `saveCart`, `addToCart`, `updateCartQty`, `removeFromCart`, `clearCart`, `getCartTotals`) + envío gratis desde `250 €`.

## Cronología de la sesión (comunicación bidireccional `agy ↔ codex`)

1. **02:53:30 – 02:54:05** — El usuario pide la tienda en Modo Equipo; `agy` (Director) analiza el workspace y propone `T1`–`T4` vía `propose_plan`.
2. **02:54:46** — El usuario aprueba el plan; Relay arranca a `agy` y `codex` en paralelo conectados a `relay_bus`.
3. **02:55:04 – 02:55:15** — `codex` marca `T2`/`T4` como `in_progress` en el bus MCP y envía `REVIEW_REQUEST` a `agy` avisando que arranca la lógica contra el contrato.
4. **02:55:21** — `agy` publica el contrato `snkrs_store_v1`, asigna `T2` por el bus y comienza `T1` (`index.html` + `js/catalog.js`).
5. **02:57:05 – 02:57:10** — `agy` cierra `T1` y `T3` (`css/styles.css`), libera candados y notifica `DONE` a `codex`.
6. **02:58:29 – 02:58:39** — `codex` integra `js/app.js` y `js/cart.js`, pasa `node verify.mjs` en verde, marca `T2` y `T4` como `done` y envía `DONE` a `agy`.
7. **02:58:59** — `agy` revalida `verify.mjs` y envía el resumen final a la Mente Maestra en el Chat.
8. **03:01:16 – 03:02:10** — Segundo ciclo rápido: `agy` levanta el servidor HTTP en `:4173` verificando `200 OK` y MIME types mientras `codex` pule `.product-body` y añade miniaturas SVG (`.cart-item-thumb`) en el carrito.

*(La traza cruda completa `.jsonl` + `.log` se conserva localmente fuera de Git en `~/.local/share/relay/sessions/relay/`.)*

## Cómo probar este ejemplo

```bash
# Verificar catálogo, contrato DOM/CSS y pruebas unitarias del carrito
node examples/snkrs-store/verify.mjs

# Servir en local y abrir en el navegador
python3 -m http.server 4173 --bind 127.0.0.1 --directory examples/snkrs-store
# -> http://127.0.0.1:4173
```

El carrito se guarda en `localStorage` bajo `relay_snkrs_cart_v1` y el checkout es simulado.
