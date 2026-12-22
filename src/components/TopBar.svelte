<script lang="ts">
  import { closeWindow, minimizeWindow, pickFolder, toggleMaximizeWindow } from '../lib/ipc';
  import {
    computeTabTitle,
    hasDualAgents,
    type AgentKind,
    type CollaborationMode,
    type QuotasSnapshot,
    type RailSection,
    type TabPreset,
    type WorkspaceTab,
  } from '../lib/types';

  interface Props {
    tabs: WorkspaceTab[];
    activeTabId: string;
    activeTab: WorkspaceTab | null;
    defaultCwd: string;
    chatCollapsed: boolean;
    quotas: QuotasSnapshot | null;
    onSelectTab: (id: string) => void;
    onCreateTab: (preset: TabPreset, cwd?: string) => void;
    onCloseTab: (id: string) => void;
    onAddPanelToActiveTab: (kind: AgentKind) => void;
    onSetCollabMode: (tabId: string, mode: CollaborationMode) => void;
    onSetDirector: (tabId: string, director: 'agy' | 'codex') => void;
    onToggleWorktree: (tabId: string) => void;
    onTogglePause: (tabId: string) => void;
    onToggleChat: () => void;
    onOpenSection: (section: RailSection) => void;
  }

  let {
    tabs,
    activeTabId,
    activeTab,
    defaultCwd,
    chatCollapsed,
    quotas,
    onSelectTab,
    onCreateTab,
    onCloseTab,
    onAddPanelToActiveTab,
    onSetCollabMode,
    onSetDirector,
    onToggleWorktree,
    onTogglePause,
    onToggleChat,
    onOpenSection,
  }: Props = $props();

  let newMenuOpen = $state(false);
  let addPanelMenuOpen = $state(false);
  let customCwd = $state('');

  let activeIsDual = $derived(hasDualAgents(activeTab));
  let activeDirectorHasWork = $derived.by(() => {
    if (!activeTab) return false;
    const dirSlot = activeTab.terminals.find((s) => s.kind === activeTab.director);
    return (
      Boolean(dirSlot && dirSlot.turns.length > 0) ||
      activeTab.tasks.length > 0 ||
      activeTab.contracts.length > 0
    );
  });
  let agy5h = $derived(quotas?.agy.min_5h_percent ?? null);
  let codex5h = $derived(quotas?.codex.min_5h_percent ?? null);
  let quotaTooltip = $derived.by(() => {
    if (!quotas) return 'Ver Cuotas y Tokens (ventana 5 h)';
    const parts: string[] = [];
    if (agy5h !== null) {
      const wk = quotas.agy.min_weekly_percent;
      parts.push(wk !== null ? `agy 5h: ${agy5h}% (sem: ${wk}%)` : `agy 5h: ${agy5h}%`);
    }
    if (codex5h !== null) {
      const wk = quotas.codex.secondary_weekly?.remaining_percent ?? null;
      parts.push(wk !== null ? `codex 5h: ${codex5h}% (sem: ${wk}%)` : `codex 5h: ${codex5h}%`);
    }
    return parts.length > 0
      ? `Cuotas restantes (ventana 5 h) — ${parts.join(' · ')}`
      : 'Ver Cuotas y Tokens';
  });

  function openNewTabMenu() {
    addPanelMenuOpen = false;
    newMenuOpen = !newMenuOpen;
    if (newMenuOpen) {
      customCwd = activeTab?.cwd || defaultCwd || '';
    }
  }

  function handleCreate(preset: TabPreset) {
    onCreateTab(preset, customCwd.trim() || undefined);
    newMenuOpen = false;
  }

  async function handleBrowseFolder() {
    const picked = await pickFolder(customCwd.trim() || defaultCwd || undefined);
    if (picked) {
      customCwd = picked;
    }
  }

  function handleWindowClick(e: MouseEvent) {
    const target = e.target as HTMLElement | null;
    if (!target?.closest('.menu-anchor')) {
      newMenuOpen = false;
      addPanelMenuOpen = false;
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      newMenuOpen = false;
      addPanelMenuOpen = false;
    }
  }

  function tabDotKind(tab: WorkspaceTab): string {
    if (hasDualAgents(tab)) return tab.dualRunState === 'paused' ? 'paused' : 'dual';
    if (tab.terminals.length === 0) return 'empty';
    const active = tab.terminals.find((t) => t.slotId === tab.activeSlotId) ?? tab.terminals[0];
    return active.kind;
  }
</script>

<svelte:window onclick={handleWindowClick} onkeydown={handleKeydown} />

<header class="topbar" data-tauri-drag-region>
  <div class="tabs-strip">
    {#each tabs as tab (tab.id)}
      <div
        class={['tab-item', { active: tab.id === activeTabId }]}
        role="tab"
        tabindex="0"
        aria-selected={tab.id === activeTabId}
        title={`${computeTabTitle(tab)} — ${tab.cwd}`}
        onclick={() => onSelectTab(tab.id)}
        onkeydown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onSelectTab(tab.id);
          }
        }}
      >
        <span class={['tab-dot', tabDotKind(tab)]}></span>
        <span class="tab-label">{computeTabTitle(tab)}</span>
        {#if tabs.length > 1}
          <button
            type="button"
            class="tab-close"
            title="Cerrar pestaña"
            aria-label={`Cerrar ${computeTabTitle(tab)}`}
            onclick={(e) => {
              e.stopPropagation();
              onCloseTab(tab.id);
            }}
          >
            ×
          </button>
        {/if}
      </div>
    {/each}

    <div class="menu-anchor">
      <button
        type="button"
        class={['add-tab-btn', { open: newMenuOpen }]}
        title="Nueva pestaña"
        aria-label="Nueva pestaña"
        aria-expanded={newMenuOpen}
        onclick={(e) => {
          e.stopPropagation();
          openNewTabMenu();
        }}
      >
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
          <line x1="12" y1="5" x2="12" y2="19" />
          <line x1="5" y1="12" x2="19" y2="12" />
        </svg>
      </button>

      {#if newMenuOpen}
        <div class="popover new-tab-popover" role="menu">
          <div class="popover-section">
            <span class="popover-eyebrow">Carpeta de la pestaña (opcional)</span>
            <div class="folder-row">
              <input
                type="text"
                class="folder-input"
                bind:value={customCwd}
                placeholder="/ruta/del/proyecto"
                spellcheck="false"
              />
              <button type="button" class="browse-btn" onclick={handleBrowseFolder} title="Elegir carpeta">
                Elegir…
              </button>
            </div>
          </div>

          <div class="popover-divider"></div>

          <div class="popover-list">
            <button type="button" class="menu-item" onclick={() => handleCreate('empty')}>
              <span class="tab-dot empty"></span>
              <span class="menu-text">
                <strong>Espacio vacío (elegir dentro)</strong>
                <small>Combina libremente agy, codex y terminales fish</small>
              </span>
            </button>
            <button type="button" class="menu-item" onclick={() => handleCreate('agy')}>
              <span class="tab-dot agy"></span>
              <span class="menu-text">
                <strong>Abrir con agy</strong>
                <small>Antigravity CLI (puedes añadir más paneles luego)</small>
              </span>
            </button>
            <button type="button" class="menu-item" onclick={() => handleCreate('codex')}>
              <span class="tab-dot codex"></span>
              <span class="menu-text">
                <strong>Abrir con codex</strong>
                <small>Codex CLI (puedes añadir más paneles luego)</small>
              </span>
            </button>
            <button type="button" class="menu-item" onclick={() => handleCreate('fish')}>
              <span class="tab-dot fish"></span>
              <span class="menu-text">
                <strong>Abrir con Terminal (fish)</strong>
                <small>Shell interactiva (añade 2, 3 o más con +)</small>
              </span>
            </button>
            <button type="button" class="menu-item" onclick={() => handleCreate('dual')}>
              <span class="tab-dot dual"></span>
              <span class="menu-text">
                <strong>Acceso rápido Dual (agy + codex)</strong>
                <small>Ambos agentes listos en la misma pestaña</small>
              </span>
            </button>
          </div>
        </div>
      {/if}
    </div>
  </div>

  <div class="topbar-drag-spacer" data-tauri-drag-region></div>

  <div class="topbar-actions">
    {#if activeTab && activeTab.terminals.length > 0}
      <div class="menu-anchor">
        <button
          type="button"
          class={['add-panel-pill', { open: addPanelMenuOpen }]}
          title="Acoplar otro panel en esta pestaña (split automático)"
          aria-expanded={addPanelMenuOpen}
          onclick={(e) => {
            e.stopPropagation();
            newMenuOpen = false;
            addPanelMenuOpen = !addPanelMenuOpen;
          }}
        >
          <span class="plus-glyph">+</span>
          <span>Panel</span>
        </button>

        {#if addPanelMenuOpen}
          <div class="popover director-popover" role="menu">
            <button
              type="button"
              class="menu-item compact"
              onclick={() => {
                onAddPanelToActiveTab('agy');
                addPanelMenuOpen = false;
              }}
            >
              <span class="tab-dot agy"></span>
              <span>Acoplar agy</span>
            </button>
            <button
              type="button"
              class="menu-item compact"
              onclick={() => {
                onAddPanelToActiveTab('codex');
                addPanelMenuOpen = false;
              }}
            >
              <span class="tab-dot codex"></span>
              <span>Acoplar codex</span>
            </button>
            <button
              type="button"
              class="menu-item compact"
              onclick={() => {
                onAddPanelToActiveTab('fish');
                addPanelMenuOpen = false;
              }}
            >
              <span class="tab-dot fish"></span>
              <span>Acoplar terminal (fish)</span>
            </button>
          </div>
        {/if}
      </div>
    {/if}

    {#if activeTab && activeIsDual}
      <div class="collab-seg" role="group" aria-label="Modo de colaboración Dual">
        <button
          type="button"
          class={['collab-btn', { active: activeTab.collabMode === 'manual' }]}
          title="Paneles independientes (sin orquestación automática)"
          onclick={() => onSetCollabMode(activeTab.id, 'manual')}
        >
          Manual
        </button>
        <button
          type="button"
          class={['collab-btn team', { active: activeTab.collabMode === 'team' }]}
          title="Orquestar en Equipo vía Broker MCP (Plan inicial obligatorio)"
          onclick={() => onSetCollabMode(activeTab.id, 'team')}
        >
          Equipo
        </button>
      </div>

      <button
        type="button"
        class={['worktree-pill', { active: Boolean(activeTab.worktreeSession) }]}
        disabled={activeTab.worktreeBusy}
        title={activeTab.worktreeSession
          ? `Modo Aislado activo (${activeTab.worktreeSession.agy_branch} / ${activeTab.worktreeSession.codex_branch}) — clic para ver diffs y aplicar/descartar`
          : 'Activar Modo Aislado con git worktree (una rama temporal por agente)'}
        onclick={() => onToggleWorktree(activeTab.id)}
      >
        <span class="wt-glyph" aria-hidden="true">⎇</span>
        <span>
          {#if activeTab.worktreeBusy}
            Worktree…
          {:else if activeTab.worktreeSession}
            Aislado · Diffs
          {:else}
            Aislado
          {/if}
        </span>
      </button>

      <button
        type="button"
        class="director-pill"
        title={activeDirectorHasWork
          ? `Líder actual: ${activeTab.director} — clic para pasar el relevo con contexto a ${activeTab.director === 'agy' ? 'codex' : 'agy'}`
          : `Líder actual: ${activeTab.director} — clic para que lidere ${activeTab.director === 'agy' ? 'codex' : 'agy'}`}
        onclick={() => onSetDirector(activeTab.id, activeTab.director === 'agy' ? 'codex' : 'agy')}
      >
        <span class="caret" aria-hidden="true">⇄</span>
        <span class="dir-action">Relevar</span>
        <span class="caret" aria-hidden="true">→</span>
        <span class={['tab-dot', activeTab.director === 'agy' ? 'codex' : 'agy']}></span>
        <span class="dir-name">{activeTab.director === 'agy' ? 'codex' : 'agy'}</span>
      </button>
    {/if}

    <button
      type="button"
      class="quota-chip"
      title={quotaTooltip}
      onclick={() => onOpenSection('quotas')}
    >
      {#if agy5h !== null || codex5h !== null}
        <span class="quota-micro">
          <span class="quota-item">
            <i class="dot agy"></i>
            <span class="quota-val">{agy5h !== null ? `${agy5h}%` : '—'}</span>
          </span>
          <span class="quota-sep">·</span>
          <span class="quota-item">
            <i class="dot codex"></i>
            <span class="quota-val">{codex5h !== null ? `${codex5h}%` : '—'}</span>
          </span>
        </span>
      {:else}
        <span class="dot-pair">
          <i class="dot agy"></i>
          <i class="dot codex"></i>
        </span>
        <span>Cuotas</span>
      {/if}
    </button>

    <button
      type="button"
      class={['chat-toggle-btn', { collapsed: chatCollapsed }]}
      title={chatCollapsed ? 'Mostrar Centro de mando (Ctrl+B)' : 'Ocultar Centro de mando (Ctrl+B)'}
      aria-label="Alternar panel de Chat"
      aria-pressed={!chatCollapsed}
      onclick={onToggleChat}
    >
      <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
        <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
        <line x1="12.5" y1="3.5" x2="12.5" y2="16.5" />
      </svg>
      {#if chatCollapsed}
        <span>Chat</span>
      {/if}
    </button>

    {#if activeTab && activeIsDual && activeTab.dualRunState !== 'idle'}
      <button
        type="button"
        class={['run-control-btn', activeTab.dualRunState]}
        title={activeTab.dualRunState === 'running'
          ? 'Pausar colaboración Dual'
          : 'Reanudar colaboración Dual'}
        onclick={() => onTogglePause(activeTab.id)}
      >
        {#if activeTab.dualRunState === 'running'}
          <span class="ctrl-glyph">■</span>
          <span>Pausa</span>
        {:else}
          <span class="ctrl-glyph">▶</span>
          <span>Reanudar</span>
        {/if}
      </button>
    {/if}

    <div class="win-controls">
      <button type="button" class="win-btn" title="Minimizar" aria-label="Minimizar" onclick={minimizeWindow}>
        <svg viewBox="0 0 12 12" width="10" height="10"><line x1="2" y1="6" x2="10" y2="6" stroke="currentColor" stroke-width="1.4" /></svg>
      </button>
      <button type="button" class="win-btn" title="Maximizar / Restaurar" aria-label="Maximizar" onclick={toggleMaximizeWindow}>
        <svg viewBox="0 0 12 12" width="10" height="10"><rect x="2.2" y="2.2" width="7.6" height="7.6" rx="1.2" fill="none" stroke="currentColor" stroke-width="1.3" /></svg>
      </button>
      <button type="button" class="win-btn close" title="Cerrar Relay" aria-label="Cerrar" onclick={closeWindow}>
        <svg viewBox="0 0 12 12" width="10" height="10"><line x1="2.5" y1="2.5" x2="9.5" y2="9.5" stroke="currentColor" stroke-width="1.4" /><line x1="9.5" y1="2.5" x2="2.5" y2="9.5" stroke="currentColor" stroke-width="1.4" /></svg>
      </button>
    </div>
  </div>
</header>

<style>
  .topbar {
    height: 36px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 0 6px 0 8px;
    background: var(--bg-topbar);
    border-bottom: 1px solid var(--border);
    z-index: 30;
  }

  .tabs-strip {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    max-width: 66%;
  }

  .tab-item {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    height: 26px;
    padding: 0 8px 0 9px;
    border-radius: var(--radius-sm);
    color: var(--text-secondary);
    border: 1px solid transparent;
    cursor: pointer;
    max-width: 220px;
    transition: background var(--transition-fast), color var(--transition-fast), border-color var(--transition-fast);
  }

  .tab-item:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .tab-item.active {
    background: var(--surface-elevated);
    border-color: var(--border);
    color: var(--text);
  }

  .tab-label {
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .tab-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    flex-shrink: 0;
    background: var(--muted);
  }

  .tab-dot.empty {
    background: transparent;
    border: 1.5px solid var(--muted);
  }

  .tab-dot.agy {
    background: var(--primary);
  }

  .tab-dot.codex {
    background: var(--tertiary);
  }

  .tab-dot.dual {
    background: linear-gradient(135deg, var(--primary) 50%, var(--tertiary) 50%);
  }

  .tab-dot.paused {
    background: var(--muted);
    box-shadow: 0 0 0 1.5px var(--primary);
  }

  .tab-dot.fish {
    background: var(--success);
  }

  .tab-close {
    width: 16px;
    height: 16px;
    border-radius: 4px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 14px;
    line-height: 1;
    color: var(--muted);
    opacity: 0.65;
    transition: background var(--transition-fast), color var(--transition-fast), opacity var(--transition-fast);
  }

  .tab-close:hover {
    opacity: 1;
    background: var(--surface-hover);
    color: var(--text);
  }

  .menu-anchor {
    position: relative;
    display: inline-flex;
    align-items: center;
  }

  .add-tab-btn {
    width: 26px;
    height: 26px;
    border-radius: var(--radius-sm);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--text-secondary);
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .add-tab-btn:hover,
  .add-tab-btn.open {
    background: var(--surface-hover);
    color: var(--text);
  }

  .topbar-drag-spacer {
    flex: 1;
    height: 100%;
    min-width: 24px;
  }

  .topbar-actions {
    display: flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
  }

  .collab-seg {
    display: inline-flex;
    align-items: center;
    height: 25px;
    padding: 2px;
    gap: 2px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
  }

  .collab-btn {
    height: 19px;
    padding: 0 7px;
    border-radius: 4px;
    font-size: 11px;
    font-weight: 500;
    color: var(--text-secondary);
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .collab-btn:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .collab-btn.active {
    background: var(--surface-elevated);
    color: var(--text);
    font-weight: 600;
  }

  .collab-btn.team.active {
    background: var(--primary);
    color: var(--on-primary);
  }

  .worktree-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 25px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    font-size: 11.5px;
    font-weight: 500;
    transition: background var(--transition-fast), color var(--transition-fast), border-color var(--transition-fast);
  }

  .worktree-pill:hover:not(:disabled) {
    background: var(--surface-hover);
    border-color: var(--border-strong);
    color: var(--text);
  }

  .worktree-pill.active {
    background: var(--primary-soft);
    border-color: var(--primary);
    color: var(--primary);
    font-weight: 600;
  }

  .worktree-pill:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .wt-glyph {
    font-size: 12px;
    line-height: 1;
  }

  .director-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 25px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    font-size: 12px;
    color: var(--text);
    transition: background var(--transition-fast), border-color var(--transition-fast);
  }

  .add-panel-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 25px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    font-size: 12px;
    color: var(--text-secondary);
    transition: background var(--transition-fast), border-color var(--transition-fast), color var(--transition-fast);
  }

  .add-panel-pill:hover,
  .add-panel-pill.open {
    background: var(--surface-hover);
    border-color: var(--border-strong);
    color: var(--text);
  }

  .plus-glyph {
    font-size: 13px;
    font-weight: 600;
    color: var(--primary);
    line-height: 1;
  }

  .director-pill:hover {
    background: var(--surface-hover);
    border-color: var(--border-strong);
  }

  .dir-action {
    color: var(--text-secondary);
    font-size: 11.5px;
    font-weight: 500;
  }

  .caret {
    color: var(--muted);
  }

  .dir-name {
    font-weight: 600;
  }

  .quota-chip {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 25px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    color: var(--text-secondary);
    font-size: 12px;
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .quota-chip:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .chat-toggle-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 25px;
    padding: 0 7px;
    border-radius: var(--radius-sm);
    color: var(--text-secondary);
    font-size: 12px;
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .chat-toggle-btn:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .chat-toggle-btn.collapsed {
    background: var(--surface-active);
    color: var(--primary);
    font-weight: 500;
  }

  .dot-pair {
    display: inline-flex;
    align-items: center;
    gap: 3px;
  }

  .dot-pair .dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    display: block;
  }

  .dot-pair .dot.agy {
    background: var(--primary);
  }

  .dot-pair .dot.codex {
    background: var(--tertiary);
  }

  .quota-micro {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-family: var(--font-mono);
    font-size: 11px;
  }

  .quota-item {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .quota-item .dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    display: block;
  }

  .quota-item .dot.agy {
    background: var(--primary);
  }

  .quota-item .dot.codex {
    background: var(--tertiary);
  }

  .quota-val {
    color: var(--text);
    font-weight: 500;
  }

  .quota-sep {
    color: var(--muted);
  }

  .run-control-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 25px;
    padding: 0 9px;
    border-radius: var(--radius-sm);
    font-size: 12px;
    font-weight: 500;
    transition: background var(--transition-fast), border-color var(--transition-fast), color var(--transition-fast);
  }

  .run-control-btn.running {
    background: var(--surface);
    border: 1px solid var(--border-strong);
    color: var(--text);
  }

  .run-control-btn.running:hover {
    background: var(--error-soft);
    border-color: var(--error);
    color: var(--error);
  }

  .run-control-btn.paused {
    background: var(--primary);
    border: 1px solid var(--primary);
    color: var(--on-primary);
  }

  .run-control-btn.paused:hover {
    filter: brightness(1.06);
  }

  .ctrl-glyph {
    font-size: 10px;
  }

  .win-controls {
    display: flex;
    align-items: center;
    gap: 2px;
    margin-left: 2px;
    padding-left: 5px;
    border-left: 1px solid var(--border);
  }

  .win-btn {
    width: 24px;
    height: 24px;
    border-radius: 5px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .win-btn:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .win-btn.close:hover {
    background: var(--error-soft);
    color: var(--error);
  }

  /* Popovers */
  .popover {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    background: var(--surface-elevated);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    padding: 8px;
    z-index: 60;
    backdrop-filter: blur(18px);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.18);
    animation: relay-popover-in 145ms var(--ease-out) both;
  }

  .new-tab-popover {
    width: 316px;
  }

  .director-popover {
    left: auto;
    right: 0;
    width: 190px;
    padding: 5px;
  }

  .popover-section {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 2px 2px 6px;
  }

  .popover-eyebrow {
    font-size: 11px;
    font-weight: 500;
    color: var(--muted);
    letter-spacing: 0.02em;
  }

  .folder-row {
    display: flex;
    gap: 5px;
  }

  .folder-input {
    flex: 1;
    min-width: 0;
    height: 28px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--text);
  }

  .browse-btn {
    height: 28px;
    padding: 0 9px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    font-size: 12px;
    color: var(--text-secondary);
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .browse-btn:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .popover-divider {
    height: 1px;
    background: var(--border);
    margin: 4px 0 6px;
  }

  .popover-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .menu-item {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 9px;
    padding: 6px 8px;
    border-radius: var(--radius-sm);
    text-align: left;
    color: var(--text);
    transition: background var(--transition-fast);
  }

  .menu-item:hover {
    background: var(--surface-hover);
  }

  .menu-item.compact {
    padding: 6px 8px;
    font-size: 12.5px;
  }

  .menu-item.selected {
    background: var(--surface-active);
    color: var(--primary);
    font-weight: 500;
  }

  .menu-text {
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .menu-text strong {
    font-size: 12.5px;
    font-weight: 550;
  }

  .menu-text small {
    font-size: 11px;
    color: var(--muted);
  }
</style>
