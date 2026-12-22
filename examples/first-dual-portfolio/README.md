# Primera prueba real en Modo Equipo (`agy` ★ + `codex`)

Este ejemplo recoge el resultado íntegro de la **primera sesión colaborativa Dual ejecutada en vivo desde Relay (Fase 2 / `v0.2`)** el 22 de diciembre de 2026, donde Antigravity (`agy`, rol **Director ★**) y Codex (`codex`, rol **Colaborador**) diseñaron, construyeron y verificaron en paralelo un portfolio web completo sin pisarse archivos.

## Prompt original (Mente Maestra)

> *"necesito construir un portfolio, inventate la informacio, quiero queprepaes un boceto y que os repartais el trabao"*

## Plan inicial aprobado (Fase de solo lectura)

Antes de crear ningún archivo, el Director (`agy`) analizó el workspace y publicó mediante la herramienta MCP `propose_plan` el siguiente reparto para aprobación del usuario:

- **Objetivo:** Construir un portfolio web completo con información ficticia coherente (*Mateo Soler — Ingeniero de Producto & Arquitecto Frontend*) en una carpeta aislada, repartiendo diseño/maquetado e interactividad/datos en paralelo.
- **T1 (`agy`):** Boceto semántico HTML y sistema de diseño CSS (`index.html`, `css/tokens.css`, `css/styles.css`).
- **T2 (`codex`):** Datos ficticios y lógica interactiva en ES Modules (`js/data.js`, `js/app.js`).
- **T3 (`codex`):** Script automatizado de verificación de contrato y datos (`verify.mjs`).
- **T4 (`agy`):** Integración final, accesibilidad y revisión visual.

## Contrato compartido (`portfolio_dom_and_data_contract`)

Nada más aprobarse el plan, `agy` publicó en el Broker MCP local (`relay_bus`) el contrato técnico compartido para permitir trabajo en paralelo desde el minuto 1:

- **DOM (`index.html`):** `data-theme="light"|"dark"`, `#theme-toggle`, `#site-nav`, `#hero-metrics`, `#project-filters`, `#projects-grid`, `#experience-list`, `#skills-grid`, `#testimonials-grid`, `#project-modal` (`#modal-body`, `#modal-close`), `#contact-form` y `#form-status`.
- **Datos (`js/data.js`):** `export const PORTFOLIO_DATA = { profile, metrics, projects, experience, skills, testimonials }` con 6 proyectos en 3 categorías (`Sistemas UI`, `Web Apps`, `Herramientas`), 3 experiencias, 4 grupos de capacidades y 3 testimonios.
- **Entrypoint:** `<script type="module" src="./js/app.js"></script>`.

## Cronología de la sesión (resumen de la traza registrada por Relay)

1. **02:25:23** — El usuario envía el objetivo en **Modo Equipo**.
2. **02:25:49** — `agy` (Director) propone el plan `T1`–`T4` en solo lectura.
3. **02:26:31** — El usuario aprueba el plan; Relay arranca a `agy` y `codex` en paralelo conectados a `relay_bus`.
4. **02:27:09** — `agy` publica el contrato `portfolio_dom_and_data_contract`, asigna `T2`/`T3` a `codex` y arranca `T1`.
5. **02:28:25** — `agy` completa `T1` (`index.html`, `css/tokens.css`, `css/styles.css`) y avisa a `codex`.
6. **02:28:28 – 02:28:53** — `codex` entrega `js/data.js`, `js/app.js` y `verify.mjs`, y valida la integración con `node verify.mjs` (`exit 0`).
7. **02:29:50 – 02:30:45** — `agy` ejecuta `T4` (auditoría de accesibilidad, foco de modal, `aria-pressed`, navegación activa al scroll), revalida `verify.mjs` y envía el mensaje `DONE` a la Mente Maestra en el Chat.
8. **02:32:48 – 02:33:12** — A petición del usuario, el equipo levanta un servidor estático local y verifica HTTP `200 OK` y tipos MIME (`text/html`, `text/css`, `text/javascript`) en todos los recursos.

*(La traza cruda completa `.jsonl` + `.log` se guarda localmente fuera de Git en `~/.local/share/relay/sessions/relay/`, visible desde la pestaña **Historial** de Relay.)*

## Cómo probar este ejemplo

```bash
# Verificar contrato DOM + datos con Node
node examples/first-dual-portfolio/verify.mjs

# Servir en local y abrir en el navegador
python3 -m http.server 8080 --bind 127.0.0.1 --directory examples/first-dual-portfolio
# -> http://127.0.0.1:8080
```
