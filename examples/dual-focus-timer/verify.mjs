import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = new URL('.', import.meta.url);
const file = (name) => resolve(root.pathname, name);
const errors = [];
const appPath = file('app.js');
const htmlPath = file('index.html');
const appSource = await readFile(appPath, 'utf8');
const syntax = spawnSync(process.execPath, ['--check', appPath], { encoding: 'utf8' });
if (syntax.status !== 0) errors.push(`app.js no tiene sintaxis válida: ${syntax.stderr.trim()}`);

const html = await readFile(htmlPath, 'utf8').catch(() => '');
for (const id of ['app', 'timer-display', 'btn-toggle', 'btn-reset', 'mode-tabs', 'theme-toggle', 'task-form', 'task-input', 'task-list', 'stats-completed']) {
  if (!new RegExp(`id=["']${id}["']`).test(html)) errors.push(`DOM Contract: falta #${id} en index.html.`);
  if (!appSource.includes(`#${id}`)) errors.push(`Entrypoint Contract: app.js no referencia #${id}.`);
}
for (const mode of ['focus', 'short', 'long']) {
  if (!new RegExp(`data-mode=["']${mode}["']`).test(html)) errors.push(`DOM Contract: falta data-mode="${mode}" en #mode-tabs.`);
}
if (!/data-theme=["'](?:light|dark)["']/.test(html)) errors.push('DOM Contract: el documento debe declarar data-theme="light" o "dark".');
if (!appSource.includes("relay-dual-focus-v1")) errors.push('Persistencia Contract: falta la clave relay-dual-focus-v1.');
if (!/<script\b[^>]*\bsrc=["']\.\/app\.js["']/.test(html)) errors.push('Entrypoint Contract: falta el script ./app.js.');

const moduleCheck = spawnSync(process.execPath, ['--input-type=module', '--eval', `import(${JSON.stringify(appPath)}).then(() => {
  const { MODES, formatTime, createInitialState } = globalThis.FocusTimer;
  if (MODES.focus !== 1500 || MODES.short !== 300 || MODES.long !== 900) throw new Error('duraciones incorrectas');
  if (formatTime(1500) !== '25:00' || formatTime(0) !== '00:00') throw new Error('formato de tiempo incorrecto');
  const state = createInitialState({ mode: 'short', theme: 'light', tasks: [{ id: 'a', text: 'Leer', done: true }], completedSessions: 2 });
  if (state.remainingSeconds !== 300 || state.tasks.length !== 1 || !state.tasks[0].done) throw new Error('estado inicial incorrecto');
})`], { encoding: 'utf8' });
if (moduleCheck.status !== 0) errors.push(`Prueba lógica base fallida: ${moduleCheck.stderr.trim() || moduleCheck.stdout.trim()}`);

if (errors.length) {
  console.error(`✗ Focus Timer verification failed\n- ${errors.join('\n- ')}`);
  process.exitCode = 1;
} else {
  console.log('✓ Focus Timer verified: contratos DOM, sintaxis, duraciones, formato y estado inicial correctos.');
}
