<script lang="ts">
  import { tick } from 'svelte';
  import { pickFolder } from '../lib/ipc';
  import type { RelayProjectSummary, RelaySessionSummary } from '../lib/types';

  interface Props {
    open: boolean;
    projects: RelayProjectSummary[];
    activeTabId: string;
    activeCwd?: string;
    onClose: () => void;
    onNewChat: (cwd?: string) => void;
    onCreateProject: (path: string) => void;
    onOpenSession: (projectId: string, sessionId: string) => void;
    onRenameSession: (projectId: string, sessionId: string, title: string) => void;
    onDeleteSession: (projectId: string, sessionId: string) => Promise<void>;
    onRemoveProject: (projectId: string) => void;
  }

  let {
    open,
    projects,
    activeTabId,
    activeCwd = '',
    onClose,
    onNewChat,
    onCreateProject,
    onOpenSession,
    onRenameSession,
    onDeleteSession,
    onRemoveProject,
  }: Props = $props();

  let collapsed = $state<Record<string, boolean>>({});
  let query = $state('');

  // Inline rename state (zero native window.prompt)
  let editingKey = $state<string | null>(null);
  let editingTitle = $state('');
  let renameInputEl = $state<HTMLInputElement | null>(null);

  // Inline delete confirmation state (zero native window.confirm)
  let confirmingDeleteKey = $state<string | null>(null);

  // Compact width (narrower than Chat) with optional right-edge resize
  const DEFAULT_WIDTH = 204;
  const MIN_WIDTH = 172;
  const MAX_WIDTH = 280;
  let drawerWidth = $state(DEFAULT_WIDTH);
  let resizing = $state(false);
  let resizeStartX = 0;
  let resizeStartWidth = DEFAULT_WIDTH;

  function handleResizeDown(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    resizing = true;
    resizeStartX = e.clientX;
    resizeStartWidth = drawerWidth;
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }

  function handleResizeMove(e: PointerEvent) {
    if (!resizing) return;
    const next = Math.round(resizeStartWidth + (e.clientX - resizeStartX));
    drawerWidth = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, next));
  }

  function handleResizeUp(e: PointerEvent) {
    if (!resizing) return;
    resizing = false;
    const target = e.currentTarget as HTMLElement;
    if (target.hasPointerCapture(e.pointerId)) {
      target.releasePointerCapture(e.pointerId);
    }
  }

  let normalizedQuery = $derived(query.trim().toLowerCase());

  let filteredProjects = $derived.by(() => {
    if (!normalizedQuery) return projects;
    const out: RelayProjectSummary[] = [];
    for (const project of projects) {
      const projectMatches =
        project.name.toLowerCase().includes(normalizedQuery) ||
        project.path.toLowerCase().includes(normalizedQuery);
      const matchingSessions = project.sessions.filter((s) =>
        s.title.toLowerCase().includes(normalizedQuery),
      );
      if (projectMatches) {
        out.push(project);
      } else if (matchingSessions.length > 0) {
        out.push({ ...project, sessions: matchingSessions });
      }
    }
    return out;
  });

  let showSearch = $derived(
    projects.length > 2 || projects.some((p) => p.sessions.length > 2) || query.length > 0,
  );

  function sessionKey(projectId: string, sessionId: string): string {
    return `${projectId}::${sessionId}`;
  }

  function isExpanded(projectId: string): boolean {
    if (normalizedQuery) return true;
    return !collapsed[projectId];
  }

  function toggleProject(projectId: string) {
    collapsed[projectId] = !collapsed[projectId];
  }

  function formatPath(path: string): string {
    if (!path) return 'Sesiones locales';
    return path.replace(/^\/home\/[^/]+/, '~');
  }

  function isActiveProject(project: RelayProjectSummary): boolean {
    if (!project.path || !activeCwd) return false;
    return activeCwd === project.path || activeCwd.startsWith(`${project.path}/`);
  }

  function formatRelativeTime(updatedAt: number): string {
    if (!updatedAt) return '';
    const epochMs = updatedAt > 1_000_000_000_000 ? updatedAt : updatedAt * 1000;
    const diffSec = Math.max(0, Math.floor((Date.now() - epochMs) / 1000));
    if (diffSec < 60) return 'ahora';
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m`;
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return `${diffHour}h`;
    const diffDay = Math.floor(diffHour / 24);
    if (diffDay === 1) return 'ayer';
    if (diffDay < 7) return `${diffDay}d`;
    return new Date(epochMs).toLocaleDateString('es-ES', {
      day: '2-digit',
      month: 'short',
    });
  }

  async function handleAddProject() {
    const picked = await pickFolder(activeCwd || undefined);
    if (picked) onCreateProject(picked);
  }

  async function startRename(projectId: string, session: RelaySessionSummary) {
    confirmingDeleteKey = null;
    editingKey = sessionKey(projectId, session.id);
    editingTitle = session.title;
    await tick();
    renameInputEl?.focus();
    renameInputEl?.select();
  }

  function commitRename(projectId: string, sessionId: string, originalTitle: string) {
    const next = editingTitle.trim();
    editingKey = null;
    if (next && next !== originalTitle) {
      onRenameSession(projectId, sessionId, next);
    }
  }

  function cancelRename() {
    editingKey = null;
    editingTitle = '';
  }

  function requestDelete(projectId: string, sessionId: string) {
    editingKey = null;
    confirmingDeleteKey = sessionKey(projectId, sessionId);
  }

  let deleteError = $state('');
  async function confirmDelete(projectId: string, sessionId: string) {
    confirmingDeleteKey = null;
    deleteError = '';
    try {
      await onDeleteSession(projectId, sessionId);
    } catch (error) {
      deleteError = String(error);
    }
  }
</script>

<aside
  class={['projects-drawer', { closed: !open, resizing }]}
  style:width={open ? `${drawerWidth}px` : '0px'}
  style:flex-basis={open ? `${drawerWidth}px` : '0px'}
  aria-label="Proyectos y Chats"
  aria-hidden={!open}
  inert={!open || undefined}
>
  <div class="projects-drawer-inner" style:width={`${drawerWidth}px`}>
    <header class="drawer-header">
      <h2 class="drawer-title">Proyectos</h2>
      <div class="header-actions">
        <button
          type="button"
          class="icon-btn"
          title="Añadir carpeta de proyecto"
          aria-label="Añadir carpeta de proyecto"
          onclick={handleAddProject}
        >
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3.5 6.5a2 2 0 0 1 2-2h4.2l1.8 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
            <line x1="12" y1="11" x2="12" y2="16" />
            <line x1="9.5" y1="13.5" x2="14.5" y2="13.5" />
          </svg>
        </button>
        <button
          type="button"
          class="icon-btn"
          title="Ocultar panel (Ctrl+Shift+B)"
          aria-label="Ocultar panel de proyectos"
          onclick={onClose}
        >
          <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <line x1="18" y1="6" x2="6" y2="18" />
            <line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>
      </div>
    </header>
    {#if deleteError}<p role="alert">{deleteError}</p>{/if}

    <div class="drawer-toolbar">
      <button type="button" class="new-chat-btn" onclick={() => onNewChat()}>
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
        <span>Nuevo chat</span>
      </button>

      {#if showSearch}
        <div class="search-box">
          <svg class="search-icon" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="11" cy="11" r="7" />
            <line x1="20" y1="20" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="text"
            class="search-input"
            placeholder="Filtrar carpetas o chats…"
            bind:value={query}
            aria-label="Filtrar proyectos o chats"
          />
          {#if query}
            <button
              type="button"
              class="search-clear"
              title="Limpiar filtro"
              aria-label="Limpiar filtro"
              onclick={() => (query = '')}
            >
              <svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
                <line x1="18" y1="6" x2="6" y2="18" />
                <line x1="6" y1="6" x2="18" y2="18" />
              </svg>
            </button>
          {/if}
        </div>
      {/if}
    </div>

    <div class="drawer-body">
      {#if projects.length === 0}
        <div class="empty-state">
          <div class="empty-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3.5 6.5a2 2 0 0 1 2-2h4.2l1.8 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
            </svg>
          </div>
          <p class="empty-title">Sin carpetas todavía</p>
          <p class="empty-copy">
            Añade una carpeta para organizar tus chats por proyecto.
          </p>
          <button type="button" class="empty-action" onclick={handleAddProject}>
            Añadir carpeta
          </button>
        </div>
      {:else if filteredProjects.length === 0}
        <div class="empty-state compact">
          <p class="empty-copy">Sin coincidencias para «{query}»</p>
        </div>
      {:else}
        <div class="section-meta">
          <span>Carpetas</span>
          <span class="section-count">{filteredProjects.length}</span>
        </div>

        <div class="project-list" role="tree" aria-label="Carpetas de proyectos">
          {#each filteredProjects as project (project.id)}
            <section
              class="project-group"
              role="treeitem"
              aria-expanded={isExpanded(project.id)}
              aria-selected={isActiveProject(project)}
            >
              <div class={['project-row', { current: isActiveProject(project) }]}>
                <button
                  type="button"
                  class="project-toggle"
                  title={formatPath(project.path)}
                  onclick={() => toggleProject(project.id)}
                >
                  <svg
                    class={['chevron', { expanded: isExpanded(project.id) }]}
                    viewBox="0 0 24 24"
                    width="13"
                    height="13"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    <polyline points="9 6 15 12 9 18" />
                  </svg>

                  <svg
                    class={['folder-icon', { current: isActiveProject(project) }]}
                    viewBox="0 0 24 24"
                    width="15"
                    height="15"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.65"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  >
                    {#if isExpanded(project.id)}
                      <path d="M3.5 7a2 2 0 0 1 2-2h3.8l1.7 2h7.5a2 2 0 0 1 2 2v1H5.8a2 2 0 0 0-1.9 1.4L3.5 13z" />
                      <path d="M3.5 18.2a1.3 1.3 0 0 0 1.3 1.3h13.7a2 2 0 0 0 1.9-1.4l1.2-4.6a1.4 1.4 0 0 0-1.35-1.75H6.2a2 2 0 0 0-1.9 1.4z" />
                    {:else}
                      <path d="M3.5 6.5a2 2 0 0 1 2-2h4.2l1.8 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
                    {/if}
                  </svg>

                  <span class="project-name">{project.name}</span>
                  {#if !isExpanded(project.id) && project.sessions.length > 0}
                    <span class="folder-count">{project.sessions.length}</span>
                  {/if}
                </button>

                <div class="row-actions">
                  {#if project.path}
                    <button
                      type="button"
                      class="mini-btn"
                      title={`Nuevo chat en ${project.name}`}
                      aria-label={`Nuevo chat en ${project.name}`}
                      onclick={(e) => {
                        e.stopPropagation();
                        onNewChat(project.path);
                      }}
                    >
                      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
                        <line x1="12" y1="5" x2="12" y2="19" />
                        <line x1="5" y1="12" x2="19" y2="12" />
                      </svg>
                    </button>
                  {/if}
                  {#if project.pinned}
                    <button
                      type="button"
                      class="mini-btn danger"
                      title="Quitar carpeta de la lista"
                      aria-label={`Quitar carpeta ${project.name}`}
                      onclick={(e) => {
                        e.stopPropagation();
                        onRemoveProject(project.id);
                      }}
                    >
                      <svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
                        <line x1="18" y1="6" x2="6" y2="18" />
                        <line x1="6" y1="6" x2="18" y2="18" />
                      </svg>
                    </button>
                  {/if}
                </div>
              </div>

              {#if isExpanded(project.id)}
                <div class="session-list" role="group">
                  {#if project.sessions.length === 0}
                    <button
                      type="button"
                      class="empty-folder-cta"
                      onclick={() => onNewChat(project.path || undefined)}
                    >
                      <span>Iniciar chat aquí…</span>
                    </button>
                  {:else}
                    {#each project.sessions as session (session.id)}
                      <div
                        class={[
                          'session-row',
                          {
                            active: activeTabId === session.id,
                            confirming: confirmingDeleteKey === sessionKey(project.id, session.id),
                          },
                        ]}
                      >
                        {#if editingKey === sessionKey(project.id, session.id)}
                          <input
                            bind:this={renameInputEl}
                            type="text"
                            class="rename-input"
                            bind:value={editingTitle}
                            aria-label="Renombrar conversación"
                            onkeydown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                commitRename(project.id, session.id, session.title);
                              } else if (e.key === 'Escape') {
                                e.preventDefault();
                                cancelRename();
                              }
                            }}
                            onblur={() => commitRename(project.id, session.id, session.title)}
                          />
                        {:else if confirmingDeleteKey === sessionKey(project.id, session.id)}
                          <div class="confirm-bar">
                            <span class="confirm-label">¿Borrar chat e historial?</span>
                            <div class="confirm-actions">
                              <button
                                type="button"
                                class="confirm-btn danger"
                                onclick={() => confirmDelete(project.id, session.id)}
                              >
                                Sí
                              </button>
                              <button
                                type="button"
                                class="confirm-btn"
                                onclick={() => (confirmingDeleteKey = null)}
                              >
                                No
                              </button>
                            </div>
                          </div>
                        {:else}
                          <button
                            type="button"
                            class="session-open"
                            title={session.title}
                            onclick={() => onOpenSession(project.id, session.id)}
                            ondblclick={() => void startRename(project.id, session)}
                          >
                            <span class="session-title">{session.title}</span>
                          </button>

                          <span class="session-time">{formatRelativeTime(session.updated_at)}</span>

                          <div class="row-actions session-actions">
                            <button
                              type="button"
                              class="mini-btn"
                              title="Renombrar chat"
                              aria-label={`Renombrar ${session.title}`}
                              onclick={(e) => {
                                e.stopPropagation();
                                void startRename(project.id, session);
                              }}
                            >
                              <svg viewBox="0 0 24 24" width="12.5" height="12.5" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                                <path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z" />
                              </svg>
                            </button>
                            <button
                              type="button"
                              class="mini-btn danger"
                              title="Borrar chat"
                              aria-label={`Borrar ${session.title}`}
                              onclick={(e) => {
                                e.stopPropagation();
                                requestDelete(project.id, session.id);
                              }}
                            >
                              <svg viewBox="0 0 24 24" width="12.5" height="12.5" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
                                <polyline points="3 6 5 6 21 6" />
                                <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
                                <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                              </svg>
                            </button>
                          </div>
                        {/if}
                      </div>
                    {/each}
                  {/if}
                </div>
              {/if}
            </section>
          {/each}
        </div>
      {/if}
    </div>

  </div>

  {#if open}
    <div
      class="drawer-resizer"
      role="separator"
      aria-orientation="vertical"
      aria-label="Ajustar ancho del panel de proyectos"
      title="Arrastra para ajustar el ancho (doble clic para restablecer)"
      onpointerdown={handleResizeDown}
      onpointermove={handleResizeMove}
      onpointerup={handleResizeUp}
      onpointercancel={handleResizeUp}
      ondblclick={() => (drawerWidth = DEFAULT_WIDTH)}
    ></div>
  {/if}
</aside>

<style>
  .projects-drawer {
    position: relative;
    flex: 0 0 204px;
    width: 204px;
    display: flex;
    flex-direction: row;
    min-height: 0;
    background: var(--bg-rail);
    border-right: 1px solid var(--border);
    overflow: hidden;
    opacity: 1;
    z-index: 18;
    transition:
      width var(--transition-panel),
      flex-basis var(--transition-panel),
      opacity 180ms ease,
      border-right-color 180ms ease;
    will-change: width, opacity;
  }

  .projects-drawer.closed {
    opacity: 0;
    border-right-color: transparent;
    pointer-events: none;
  }

  .projects-drawer.resizing {
    user-select: none;
    transition: none;
  }

  .projects-drawer-inner {
    height: 100%;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
    transform: translateX(0);
    transition: transform var(--transition-panel);
    will-change: transform;
  }

  .projects-drawer.closed .projects-drawer-inner {
    transform: translateX(-14px);
  }

  .projects-drawer.resizing .projects-drawer-inner {
    transition: none;
  }

  .drawer-resizer {
    position: absolute;
    top: 0;
    right: -3px;
    bottom: 0;
    width: 6px;
    cursor: col-resize;
    z-index: 22;
  }

  .drawer-resizer::after {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: 2px;
    width: 2px;
    background: transparent;
    transition: background var(--transition-fast);
  }

  .drawer-resizer:hover::after,
  .projects-drawer.resizing .drawer-resizer::after {
    background: var(--primary);
  }

  .drawer-header {
    height: 38px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 8px 0 11px;
    border-bottom: 1px solid var(--border);
  }

  .drawer-title {
    margin: 0;
    font-size: 12.5px;
    font-weight: 600;
    letter-spacing: 0.01em;
    color: var(--text);
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 2px;
  }

  .icon-btn {
    width: 26px;
    height: 26px;
    border-radius: var(--radius-sm);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .icon-btn:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .drawer-toolbar {
    display: flex;
    flex-direction: column;
    gap: 7px;
    padding: 8px 8px 6px;
    flex-shrink: 0;
  }

  .new-chat-btn {
    height: 30px;
    padding: 0 9px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    font-size: 12px;
    font-weight: 500;
    display: flex;
    align-items: center;
    gap: 7px;
    transition:
      background var(--transition-fast),
      border-color var(--transition-fast),
      color var(--transition-fast);
  }

  .new-chat-btn svg {
    color: var(--primary);
    flex-shrink: 0;
  }

  .new-chat-btn:hover {
    background: var(--surface-elevated);
    border-color: var(--border-strong);
  }

  .search-box {
    position: relative;
    display: flex;
    align-items: center;
  }

  .search-icon {
    position: absolute;
    left: 9px;
    color: var(--muted);
    pointer-events: none;
  }

  .search-input {
    width: 100%;
    height: 30px;
    padding: 0 26px 0 28px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: color-mix(in srgb, var(--surface) 65%, transparent);
    color: var(--text);
    font-size: 12px;
    transition: border-color var(--transition-fast), background var(--transition-fast);
  }

  .search-input::placeholder {
    color: var(--muted);
  }

  .search-input:focus {
    border-color: var(--primary);
    background: var(--surface);
    outline: none;
  }

  .search-clear {
    position: absolute;
    right: 5px;
    width: 20px;
    height: 20px;
    border-radius: 4px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
  }

  .search-clear:hover {
    color: var(--text);
    background: var(--surface-hover);
  }

  .drawer-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 6px 12px;
  }

  .section-meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 6px 8px 5px;
    font-size: 11px;
    font-weight: 550;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--muted);
  }

  .section-count {
    font-family: var(--font-mono);
    font-size: 10.5px;
    opacity: 0.8;
  }

  .project-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .project-group {
    display: flex;
    flex-direction: column;
  }

  .project-row {
    display: flex;
    align-items: center;
    gap: 2px;
    height: 32px;
    padding: 0 4px 0 5px;
    border-radius: var(--radius-sm);
    color: var(--text);
    transition: background var(--transition-fast);
  }

  .project-row:hover {
    background: var(--surface-hover);
  }

  .project-toggle {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
    gap: 6px;
    text-align: left;
  }

  .chevron {
    flex-shrink: 0;
    color: var(--muted);
    transition: transform 160ms var(--ease-out);
  }

  .chevron.expanded {
    transform: rotate(90deg);
  }

  .folder-icon {
    flex-shrink: 0;
    color: var(--text-secondary);
    transition: color var(--transition-fast);
  }

  .folder-icon.current {
    color: var(--primary);
  }

  .project-name {
    flex: 1;
    min-width: 0;
    font-size: 12.5px;
    font-weight: 550;
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .folder-count {
    flex-shrink: 0;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--muted);
    padding-right: 4px;
  }

  .row-actions {
    display: flex;
    align-items: center;
    gap: 1px;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--transition-fast);
  }

  .project-row:hover .row-actions,
  .project-row:focus-within .row-actions,
  .session-row:hover .session-actions,
  .session-row:focus-within .session-actions {
    opacity: 1;
    pointer-events: auto;
  }

  .mini-btn {
    width: 22px;
    height: 22px;
    border-radius: 5px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .mini-btn:hover {
    background: var(--surface-elevated);
    color: var(--text);
  }

  .mini-btn.danger:hover {
    background: var(--error-soft);
    color: var(--error);
  }

  .session-list {
    display: flex;
    flex-direction: column;
    gap: 1px;
    margin: 1px 0 5px 11px;
    padding-left: 8px;
    border-left: 1px solid var(--border);
  }

  .empty-folder-cta {
    height: 28px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    text-align: left;
    font-size: 12px;
    color: var(--muted);
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .empty-folder-cta:hover {
    background: var(--surface-hover);
    color: var(--primary);
  }

  .session-row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 4px;
    height: 30px;
    padding: 0 4px 0 8px;
    border-radius: var(--radius-sm);
    transition: background var(--transition-fast);
  }

  .session-row:hover {
    background: var(--surface-hover);
  }

  .session-row.active {
    background: var(--surface-active);
  }

  .session-row.active::before {
    content: '';
    position: absolute;
    left: -10px;
    top: 6px;
    bottom: 6px;
    width: 2px;
    border-radius: 2px;
    background: var(--primary);
  }

  .session-open {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
    text-align: left;
  }

  .session-title {
    font-size: 12px;
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    transition: color var(--transition-fast);
  }

  .session-row:hover .session-title,
  .session-row.active .session-title {
    color: var(--text);
  }

  .session-row.active .session-title {
    font-weight: 550;
  }

  .session-time {
    flex-shrink: 0;
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--muted);
    padding-right: 4px;
  }

  .session-actions {
    position: absolute;
    right: 4px;
    top: 50%;
    transform: translateY(-50%);
    background: var(--bg-rail);
    padding-left: 4px;
    border-radius: 5px;
  }

  .session-row:hover .session-time,
  .session-row:focus-within .session-time {
    opacity: 0;
  }

  .session-row.active .session-actions {
    background: color-mix(in srgb, var(--bg-rail) 82%, var(--primary) 18%);
  }

  .rename-input {
    width: 100%;
    height: 24px;
    padding: 0 6px;
    border-radius: 4px;
    border: 1px solid var(--primary);
    background: var(--surface);
    color: var(--text);
    font-size: 12px;
  }

  .rename-input:focus {
    outline: none;
  }

  .confirm-bar {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .confirm-label {
    font-size: 12px;
    color: var(--text);
  }

  .confirm-actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .confirm-btn {
    height: 21px;
    padding: 0 7px;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 550;
    color: var(--text-secondary);
    background: var(--surface);
    border: 1px solid var(--border);
  }

  .confirm-btn:hover {
    color: var(--text);
    background: var(--surface-elevated);
  }

  .confirm-btn.danger {
    color: var(--error);
    background: var(--error-soft);
    border-color: color-mix(in srgb, var(--error) 40%, transparent);
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    text-align: center;
    padding: 36px 18px;
    gap: 8px;
  }

  .empty-state.compact {
    padding: 24px 12px;
  }

  .empty-icon {
    color: var(--muted);
    opacity: 0.65;
    margin-bottom: 2px;
  }

  .empty-title {
    margin: 0;
    font-size: 13px;
    font-weight: 550;
    color: var(--text);
  }

  .empty-copy {
    margin: 0;
    font-size: 12px;
    line-height: 1.45;
    color: var(--muted);
  }

  .empty-action {
    margin-top: 6px;
    height: 30px;
    padding: 0 12px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    font-size: 12px;
    font-weight: 500;
    transition: background var(--transition-fast), border-color var(--transition-fast);
  }

  .empty-action:hover {
    background: var(--surface-elevated);
    border-color: var(--primary);
  }

  @media (prefers-reduced-motion: reduce) {
    .projects-drawer,
    .projects-drawer-inner {
      transition: none;
    }
  }
</style>
