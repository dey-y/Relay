<script lang="ts">
  import type { RailSection } from '../lib/types';

  interface Props {
    activeSection: RailSection;
    onSelect: (section: RailSection) => void;
    projectsOpen: boolean;
    onToggleProjects: () => void;
  }

  let { activeSection, onSelect, projectsOpen, onToggleProjects }: Props = $props();

  const mainItems: { id: RailSection; label: string }[] = [
    { id: 'work', label: 'Trabajo' },
    { id: 'quotas', label: 'Cuotas y Tokens' },
    { id: 'activity', label: 'Actividad (Mapa de calor)' },
    { id: 'history', label: 'Historial' },
  ];
</script>

<aside class="rail" aria-label="Navegación principal">
  <div class="brand" data-tauri-drag-region title="Relay v0.4">
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path
        d="M12 10.6 L12 12.7 M12 12.7 L7.6 16.4 M12 12.7 L16.4 16.4"
        fill="none"
        stroke="var(--muted)"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      <rect
        x="9.3"
        y="3.3"
        width="5.4"
        height="5.4"
        rx="1.3"
        transform="rotate(45 12 6)"
        fill="var(--text)"
      />
      <rect x="4" y="14.5" width="6" height="6" rx="1.6" fill="currentColor" />
      <rect x="14" y="14.5" width="6" height="6" rx="1.6" fill="var(--tertiary)" />
    </svg>
  </div>

  <nav class="rail-nav">
    <button
      type="button"
      class={['rail-btn', { active: projectsOpen }]}
      title="Proyectos y Chats (Ctrl+Shift+B)"
      aria-label="Proyectos y Chats"
      aria-pressed={projectsOpen}
      onclick={onToggleProjects}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
        <path d="M3.5 6.5a2 2 0 0 1 2-2h4.2l1.8 2h7a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
      </svg>
    </button>
    <div class="rail-divider" aria-hidden="true"></div>
    {#each mainItems as item (item.id)}
      <button
        type="button"
        class={['rail-btn', { active: activeSection === item.id }]}
        title={item.label}
        aria-label={item.label}
        aria-current={activeSection === item.id ? 'page' : undefined}
        onclick={() => onSelect(item.id)}
      >
        {#if item.id === 'work'}
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <rect x="3" y="4" width="18" height="16" rx="2.5" />
            <line x1="12" y1="4" x2="12" y2="20" />
            <polyline points="6.5 9.5 8.5 11.5 6.5 13.5" />
          </svg>
        {:else if item.id === 'quotas'}
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round">
            <circle cx="12" cy="12" r="8.2" stroke-opacity="0.28" />
            <path d="M12 3.8 A8.2 8.2 0 1 1 5.2 16.5" />
            <circle cx="12" cy="12" r="3.6" stroke-opacity="0.55" />
          </svg>
        {:else if item.id === 'activity'}
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round">
            <rect x="4" y="4" width="4.2" height="4.2" rx="1" />
            <rect x="9.9" y="4" width="4.2" height="4.2" rx="1" fill="currentColor" fill-opacity="0.35" />
            <rect x="15.8" y="4" width="4.2" height="4.2" rx="1" />
            <rect x="4" y="9.9" width="4.2" height="4.2" rx="1" fill="currentColor" fill-opacity="0.22" />
            <rect x="9.9" y="9.9" width="4.2" height="4.2" rx="1" fill="currentColor" fill-opacity="0.7" />
            <rect x="15.8" y="9.9" width="4.2" height="4.2" rx="1" fill="currentColor" fill-opacity="0.35" />
            <rect x="4" y="15.8" width="4.2" height="4.2" rx="1" />
            <rect x="9.9" y="15.8" width="4.2" height="4.2" rx="1" fill="currentColor" fill-opacity="0.22" />
            <rect x="15.8" y="15.8" width="4.2" height="4.2" rx="1" fill="currentColor" fill-opacity="0.5" />
          </svg>
        {:else if item.id === 'history'}
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            <line x1="5" y1="7" x2="19" y2="7" />
            <line x1="5" y1="12" x2="15" y2="12" />
            <line x1="5" y1="17" x2="17" y2="17" />
          </svg>
        {/if}
      </button>
    {/each}
  </nav>

  <div class="rail-spacer" data-tauri-drag-region></div>

  <div class="rail-footer">
    <button
      type="button"
      class={['rail-btn', { active: activeSection === 'settings' }]}
      title="Ajustes"
      aria-label="Ajustes"
      aria-current={activeSection === 'settings' ? 'page' : undefined}
      onclick={() => onSelect('settings')}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
        <circle cx="12" cy="12" r="3" />
        <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
      </svg>
    </button>
  </div>
</aside>

<style>
  .rail {
    width: 42px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    background: var(--bg-rail);
    border-right: 1px solid var(--border);
    padding: 4px 0 8px;
    z-index: 20;
  }

  .brand {
    width: 42px;
    height: 32px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--primary);
    margin-bottom: 4px;
  }

  .rail-nav,
  .rail-footer {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
    width: 100%;
  }

  .rail-spacer {
    flex: 1;
    width: 100%;
  }

  .rail-divider {
    width: 18px;
    height: 1px;
    background: var(--border);
    margin: 3px 0;
  }

  .rail-btn {
    position: relative;
    width: 30px;
    height: 30px;
    border-radius: var(--radius-md);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .rail-btn:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .rail-btn.active {
    background: var(--surface-active);
    color: var(--primary);
  }

  .rail-btn.active::before {
    content: '';
    position: absolute;
    left: -6px;
    top: 7px;
    bottom: 7px;
    width: 2.5px;
    border-radius: 0 3px 3px 0;
    background: var(--primary);
  }
</style>
