const STORAGE_KEY = 'relay-dual-focus-v1';

const MODES = Object.freeze({
  focus: 25 * 60,
  short: 5 * 60,
  long: 15 * 60,
});

const DEFAULT_MODE = 'focus';
const DEFAULT_THEME = 'dark';

function formatTime(totalSeconds) {
  const seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function makeId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `task-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function createInitialState(saved = {}) {
  const mode = Object.hasOwn(MODES, saved.mode) ? saved.mode : DEFAULT_MODE;
  const theme = saved.theme === 'light' ? 'light' : DEFAULT_THEME;
  const tasks = Array.isArray(saved.tasks)
    ? saved.tasks
        .filter((task) => task && typeof (task.title ?? task.text) === 'string' && (task.title ?? task.text).trim())
        .map((task) => ({
          id: String(task.id || makeId()),
          text: String(task.title ?? task.text).trim().slice(0, 160),
          done: Boolean(task.done),
        }))
    : [];

  return {
    mode,
    theme,
    tasks,
    completedSessions: Number.isFinite(saved.completedSessions) ? Math.max(0, saved.completedSessions) : 0,
    remainingSeconds: Number.isFinite(saved.remainingSeconds)
      ? Math.min(MODES[mode], Math.max(0, Math.floor(saved.remainingSeconds)))
      : MODES[mode],
    running: false,
  };
}

function loadState(storage = globalThis.localStorage) {
  if (!storage) return createInitialState();
  try {
    const raw = storage.getItem(STORAGE_KEY);
    return raw ? createInitialState(JSON.parse(raw)) : createInitialState();
  } catch {
    return createInitialState();
  }
}

function saveState(state, storage = globalThis.localStorage) {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({
      mode: state.mode,
      theme: state.theme,
      tasks: state.tasks.map((task) => ({ id: task.id, title: task.text, done: task.done })),
      completedSessions: state.completedSessions,
      remainingSeconds: state.remainingSeconds,
    }));
  } catch {
    // Private browsing or a disabled storage backend should not break the timer.
  }
}

function createApp(doc = globalThis.document, storage = globalThis.localStorage) {
  if (!doc) return null;
  const app = doc.querySelector('#app');
  const display = doc.querySelector('#timer-display');
  const toggle = doc.querySelector('#btn-toggle');
  const reset = doc.querySelector('#btn-reset');
  const tabs = doc.querySelector('#mode-tabs');
  const themeToggle = doc.querySelector('#theme-toggle');
  const taskForm = doc.querySelector('#task-form');
  const taskInput = doc.querySelector('#task-input');
  const taskList = doc.querySelector('#task-list');
  const taskEmpty = doc.querySelector('#task-empty');
  const progress = doc.querySelector('#timer-progress');
  const completedStats = doc.querySelector('#stats-completed');
  const state = loadState(storage);
  let intervalId = null;

  const persist = () => saveState(state, storage);

  function renderTasks() {
    if (!taskList) return;
    taskList.replaceChildren();
    if (taskEmpty) taskEmpty.hidden = state.tasks.length > 0;
    for (const task of state.tasks) {
      const item = doc.createElement('li');
      item.className = 'task-item';
      item.dataset.taskId = task.id;
      if (task.done) item.classList.add('is-done');

      const check = doc.createElement('label');
      check.className = 'task-check';
      const checkbox = doc.createElement('input');
      checkbox.className = 'task-checkbox';
      checkbox.type = 'checkbox';
      checkbox.checked = task.done;
      checkbox.setAttribute('aria-label', `Marcar tarea: ${task.text}`);
      checkbox.dataset.action = 'toggle-task';
      checkbox.dataset.taskId = task.id;

      const label = doc.createElement('span');
      label.className = 'task-title';
      label.textContent = task.text;

      const remove = doc.createElement('button');
      remove.type = 'button';
      remove.textContent = '×';
      remove.title = 'Eliminar tarea';
      remove.setAttribute('aria-label', `Eliminar tarea: ${task.text}`);
      remove.className = 'task-delete';
      remove.dataset.action = 'delete-task';
      remove.dataset.taskId = task.id;

      check.append(checkbox, label);
      item.append(check, remove);
      taskList.append(item);
    }
  }

  function render() {
    if (display) display.textContent = formatTime(state.remainingSeconds);
    if (progress) progress.style.width = `${((MODES[state.mode] - state.remainingSeconds) / MODES[state.mode]) * 100}%`;
    if (app) app.dataset.running = String(state.running);
    doc.documentElement.dataset.theme = state.theme;
    if (toggle) {
      toggle.textContent = state.running ? 'Pausar' : 'Iniciar';
      toggle.setAttribute('aria-label', state.running ? 'Pausar temporizador' : 'Iniciar temporizador');
    }
    if (themeToggle) themeToggle.setAttribute('aria-label', `Cambiar a tema ${state.theme === 'dark' ? 'claro' : 'oscuro'}`);
    if (completedStats) completedStats.textContent = String(state.completedSessions);
    tabs?.querySelectorAll('[data-mode]').forEach((tab) => {
      tab.classList.toggle('is-active', tab.dataset.mode === state.mode);
      tab.setAttribute('aria-selected', String(tab.dataset.mode === state.mode));
    });
    renderTasks();
  }

  function finishSession() {
    state.completedSessions += 1;
    state.remainingSeconds = MODES[state.mode];
    state.running = false;
    clearInterval(intervalId);
    intervalId = null;
    persist();
    render();
  }

  function tick() {
    if (state.remainingSeconds <= 1) finishSession();
    else {
      state.remainingSeconds -= 1;
      persist();
      render();
    }
  }

  function setRunning(running) {
    state.running = Boolean(running);
    clearInterval(intervalId);
    intervalId = state.running ? setInterval(tick, 1000) : null;
    persist();
    render();
  }

  function setMode(mode) {
    if (!Object.hasOwn(MODES, mode)) return;
    clearInterval(intervalId);
    intervalId = null;
    state.mode = mode;
    state.remainingSeconds = MODES[mode];
    state.running = false;
    persist();
    render();
  }

  function addTask(text) {
    const clean = String(text || '').trim().slice(0, 160);
    if (!clean) return false;
    state.tasks.push({ id: makeId(), text: clean, done: false });
    persist();
    render();
    return true;
  }

  function handleTaskAction(event) {
    const target = event.target.closest?.('[data-action]');
    if (!target) return;
    const task = state.tasks.find((entry) => entry.id === target.dataset.taskId);
    if (!task) return;
    if (target.dataset.action === 'toggle-task') task.done = target.checked;
    if (target.dataset.action === 'delete-task') state.tasks = state.tasks.filter((entry) => entry.id !== task.id);
    persist();
    render();
  }

  toggle?.addEventListener('click', () => setRunning(!state.running));
  reset?.addEventListener('click', () => setMode(state.mode));
  tabs?.addEventListener('click', (event) => {
    const tab = event.target.closest?.('[data-mode]');
    if (tab) setMode(tab.dataset.mode);
  });
  themeToggle?.addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    persist();
    render();
  });
  taskForm?.addEventListener('submit', (event) => {
    event.preventDefault();
    if (addTask(taskInput?.value)) {
      if (taskInput) taskInput.value = '';
      taskInput?.focus();
    }
  });
  taskList?.addEventListener('change', handleTaskAction);
  taskList?.addEventListener('click', handleTaskAction);

  render();
  return { state, addTask, setMode, setRunning, render, tick };
}

globalThis.FocusTimer = { MODES, STORAGE_KEY, formatTime, createInitialState, loadState, saveState, createApp };
if (typeof window !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => createApp());
  else createApp();
}
