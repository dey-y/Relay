import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = new URL('.', import.meta.url);
const file = (name) => resolve(root.pathname, name);
const errors = [];
const requiredShape = ['profile', 'metrics', 'projects', 'experience', 'skills', 'testimonials'];

const dataSource = await readFile(file('js/data.js'), 'utf8');
const dataCheck = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: dataSource, encoding: 'utf8' });
if (dataCheck.status !== 0) errors.push(`data.js no tiene sintaxis válida: ${dataCheck.stderr.trim()}`);
const appCheck = spawnSync(process.execPath, ['--check', file('js/app.js')], { encoding: 'utf8' });
if (appCheck.status !== 0) errors.push(`app.js no tiene sintaxis válida: ${appCheck.stderr.trim()}`);

const dataModule = await import(new URL('./js/data.js', root));
const data = dataModule.PORTFOLIO_DATA;
if (!data || typeof data !== 'object') errors.push('PORTFOLIO_DATA debe exportar un objeto.');
for (const key of requiredShape) {
  if (!(key in data)) errors.push(`Falta PORTFOLIO_DATA.${key}.`);
}
for (const collection of ['metrics', 'projects', 'experience', 'skills', 'testimonials']) {
  if (!Array.isArray(data?.[collection]) || data[collection].length === 0) errors.push(`${collection} debe ser un array no vacío.`);
}
const projectIds = new Set();
for (const project of data?.projects ?? []) {
  for (const key of ['id', 'title', 'category', 'summary', 'challenge', 'approach', 'result']) if (!project[key]) errors.push(`Proyecto inválido (${project.id ?? 'sin id'}): falta ${key}.`);
  if (projectIds.has(project.id)) errors.push(`ID de proyecto duplicado: ${project.id}.`);
  projectIds.add(project.id);
}

const html = await readFile(file('index.html'), 'utf8').catch(() => '');
const app = await readFile(file('js/app.js'), 'utf8');
for (const id of ['projects-grid', 'project-filters', 'experience-list', 'skills-grid', 'testimonials-grid', 'project-modal', 'modal-body', 'theme-toggle', 'contact-form', 'form-status']) {
  if (!new RegExp(`id=["']${id}["']`).test(html)) errors.push(`DOM Contract: falta #${id} en index.html.`);
  if (!app.includes(`#${id}`)) errors.push(`Entrypoint Contract: app.js no referencia #${id}.`);
}
if (!/<html\b[^>]*data-theme=["'](?:light|dark)["']/.test(html)) errors.push('DOM Contract: <html> debe declarar data-theme="light" o "dark".');
if (!/<script\s+type=["']module["']\s+src=["']\.\/js\/app\.js["']/.test(html)) errors.push('Entrypoint Contract: falta el script module ./js/app.js.');

if (errors.length) { console.error(`✗ Portfolio verification failed\n- ${errors.join('\n- ')}`); process.exitCode = 1; }
else console.log(`✓ Portfolio verified: ${data.projects.length} proyectos, ${data.experience.length} experiencias, ${data.skills.length} grupos de capacidades y ${data.testimonials.length} testimonios.`);
