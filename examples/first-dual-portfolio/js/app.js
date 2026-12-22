import { PORTFOLIO_DATA } from './data.js';

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const escapeHTML = (value) => String(value).replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[char]);

const state = { filter: 'Todos', project: null, lastTrigger: null };

function renderProfile() {
  const { profile, metrics } = PORTFOLIO_DATA;
  $$('[data-profile]').forEach((node) => {
    const key = node.dataset.profile;
    if (profile[key]) node.textContent = profile[key];
  });
  $$('[data-metric]').forEach((node) => {
    const metric = metrics[Number(node.dataset.metric)];
    if (metric) node.innerHTML = `<strong>${escapeHTML(metric.value)}</strong><span>${escapeHTML(metric.label)}</span>`;
  });
}

function renderFilters() {
  const container = $('#project-filters');
  if (!container) return;
  const categories = ['Todos', ...new Set(PORTFOLIO_DATA.projects.map(({ category }) => category))];
  container.innerHTML = categories.map((category) => `<button type="button" class="filter-button${category === state.filter ? ' is-active' : ''}" data-filter="${escapeHTML(category)}" aria-pressed="${category === state.filter}">${escapeHTML(category)}</button>`).join('');
  container.onclick = (event) => {
    const button = event.target.closest('[data-filter]');
    if (!button) return;
    state.filter = button.dataset.filter;
    renderFilters();
    renderProjects();
  };
}

function renderProjects() {
  const grid = $('#projects-grid');
  if (!grid) return;
  const projects = state.filter === 'Todos' ? PORTFOLIO_DATA.projects : PORTFOLIO_DATA.projects.filter(({ category }) => category === state.filter);
  grid.innerHTML = projects.length ? projects.map((project) => `<article class="project-card project-card--${escapeHTML(project.color)}"><div class="project-card__visual" aria-hidden="true"><span>${escapeHTML(project.year)}</span></div><div class="project-card__body"><p class="eyebrow">${escapeHTML(project.category)}</p><h3>${escapeHTML(project.title)}</h3><p>${escapeHTML(project.summary)}</p><div class="project-card__footer"><span>${escapeHTML(project.outcome)}</span><button type="button" data-project="${escapeHTML(project.id)}" aria-label="Ver caso de estudio de ${escapeHTML(project.title)}">Ver caso <span aria-hidden="true">↗</span></button></div></div></article>`).join('') : '<p class="empty-state">No hay proyectos en esta categoría todavía.</p>';
  grid.onclick = (event) => {
    const button = event.target.closest('[data-project]');
    if (button) openModal(button.dataset.project, button);
  };
}

function renderCollections() {
  const experience = $('#experience-list');
  if (experience) experience.innerHTML = PORTFOLIO_DATA.experience.map((item) => `<article class="experience-item"><p class="experience-item__period">${escapeHTML(item.period)}</p><div><h3>${escapeHTML(item.role)}</h3><p class="experience-item__company">${escapeHTML(item.company)}</p><p>${escapeHTML(item.description)}</p></div></article>`).join('');
  const skills = $('#skills-grid');
  if (skills) skills.innerHTML = PORTFOLIO_DATA.skills.map((skill) => `<article class="skill-card"><h3>${escapeHTML(skill.title)}</h3><ul>${skill.items.map((item) => `<li>${escapeHTML(item)}</li>`).join('')}</ul></article>`).join('');
  const testimonials = $('#testimonials-grid');
  if (testimonials) testimonials.innerHTML = PORTFOLIO_DATA.testimonials.map((item) => `<figure class="testimonial"><blockquote>“${escapeHTML(item.quote)}”</blockquote><figcaption><strong>${escapeHTML(item.author)}</strong><span>${escapeHTML(item.role)}</span></figcaption></figure>`).join('');
}

function openModal(projectId, trigger = null) {
  const project = PORTFOLIO_DATA.projects.find(({ id }) => id === projectId);
  const modal = $('#project-modal');
  const body = $('#modal-body');
  if (!project || !modal || !body) return;
  state.project = project;
  state.lastTrigger = trigger || document.activeElement;
  body.innerHTML = `<p class="eyebrow">${escapeHTML(project.category)} · ${escapeHTML(project.year)}</p><h2 id="modal-title">${escapeHTML(project.title)}</h2><p class="modal-lead">${escapeHTML(project.summary)}</p><dl class="case-meta"><div><dt>Rol</dt><dd>${escapeHTML(project.role)}</dd></div><div><dt>Resultado</dt><dd>${escapeHTML(project.outcome)}</dd></div></dl><div class="case-copy"><div><h3>El reto</h3><p>${escapeHTML(project.challenge)}</p></div><div><h3>El enfoque</h3><p>${escapeHTML(project.approach)}</p></div><div><h3>El resultado</h3><p>${escapeHTML(project.result)}</p></div></div>`;
  modal.hidden = false;
  document.body.classList.add('modal-open');
  const closeButton = $('[data-close-modal], [data-modal-close]', modal);
  if (closeButton) closeButton.focus();
}

function closeModal() {
  const modal = $('#project-modal');
  if (!modal) return;
  modal.hidden = true;
  document.body.classList.remove('modal-open');
  state.project = null;
  if (state.lastTrigger && typeof state.lastTrigger.focus === 'function') {
    state.lastTrigger.focus();
    state.lastTrigger = null;
  }
}

function setupModal() {
  const modal = $('#project-modal');
  if (!modal) return;
  $$('[data-close-modal], [data-modal-close]', modal).forEach((button) => button.addEventListener('click', closeModal));
  modal.addEventListener('click', (event) => { if (event.target === modal) closeModal(); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && !modal.hidden) closeModal(); });
}

function setupTheme() {
  const button = $('#theme-toggle');
  const label = button ? $('.theme-toggle__label', button) : null;
  const root = document.documentElement;
  const saved = localStorage.getItem('mateo-theme');
  if (saved === 'dark' || saved === 'light') root.dataset.theme = saved;
  const updateLabel = () => {
    const isDark = root.dataset.theme === 'dark';
    if (button) {
      button.setAttribute('aria-pressed', String(isDark));
      button.setAttribute('aria-label', isDark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro');
    }
    if (label) label.textContent = isDark ? 'Claro' : 'Oscuro';
  };
  if (button) button.addEventListener('click', () => { root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'; localStorage.setItem('mateo-theme', root.dataset.theme); updateLabel(); });
  updateLabel();
}

function setupActiveNav() {
  const links = $$('#site-nav a[href^="#"]');
  if (!links.length || typeof IntersectionObserver === 'undefined') return;
  const map = new Map(links.map((link) => [link.getAttribute('href').slice(1), link]));
  const observer = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (!entry.isIntersecting) return;
        links.forEach((link) => {
          const active = link === map.get(entry.target.id);
          link.classList.toggle('is-active', active);
          if (active) link.setAttribute('aria-current', 'location');
          else link.removeAttribute('aria-current');
        });
      });
    },
    { rootMargin: '-30% 0px -55% 0px' }
  );
  map.forEach((_, id) => {
    const section = document.getElementById(id);
    if (section) observer.observe(section);
  });
}

function setupForm() {
  const form = $('#contact-form');
  const status = $('#form-status');
  if (!form || !status) return;
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!form.checkValidity()) { status.textContent = 'Revisa los campos marcados antes de enviar.'; status.dataset.state = 'error'; form.reportValidity(); return; }
    status.textContent = '¡Gracias! Te responderé en un plazo de 2 días laborables.';
    status.dataset.state = 'success';
    form.reset();
  });
}

function init() {
  renderProfile(); renderFilters(); renderProjects(); renderCollections(); setupModal(); setupTheme(); setupActiveNav(); setupForm();
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init, { once: true }); else init();

export { init, renderProjects, openModal, closeModal };
