<script lang="ts">
  import { cubicOut } from 'svelte/easing';
  import { fade, scale } from 'svelte/transition';
  import type { AgentKind } from '../lib/types';

  interface Props {
    open: boolean;
    onClose: () => void;
    onAddPanel: (kind: AgentKind) => void;
    onAddDual: () => void;
    onNewTab: () => void;
  }

  let { open, onClose, onAddPanel, onAddDual, onNewTab }: Props = $props();

  let selectedIdx = $state(0);

  const actions = [
    {
      id: 'agy',
      key: 'A',
      dot: 'agy',
      title: 'Acoplar Antigravity (agy)',
      desc: 'Panel nativo con Google AI Pro en split automático',
      run: () => onAddPanel('agy'),
    },
    {
      id: 'codex',
      key: 'C',
      dot: 'codex',
      title: 'Acoplar Codex (codex)',
      desc: 'Panel nativo con ChatGPT en split automático',
      run: () => onAddPanel('codex'),
    },
    {
      id: 'fish',
      key: 'F',
      dot: 'fish',
      title: 'Acoplar Terminal (fish)',
      desc: 'Terminal real transparente (arrastrable abajo, arriba o lateral)',
      run: () => onAddPanel('fish'),
    },
    {
      id: 'dual',
      key: 'D',
      dot: 'dual',
      title: 'Acoplar Dual (agy + codex)',
      desc: 'Añade ambos agentes y activa el selector de Director',
      run: () => onAddDual(),
    },
    {
      id: 'tab',
      key: 'T',
      dot: 'empty',
      title: 'Nueva pestaña vacía',
      desc: 'Abre una zona de trabajo independiente',
      run: () => onNewTab(),
    },
  ];

  $effect(() => {
    if (open) {
      selectedIdx = 0;
    }
  });

  function execute(idx: number) {
    const item = actions[idx];
    if (!item) return;
    onClose();
    item.run();
  }

  function handleKeydown(e: KeyboardEvent) {
    if (!open) return;

    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      e.stopPropagation();
      selectedIdx = (selectedIdx + 1) % actions.length;
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      selectedIdx = (selectedIdx - 1 + actions.length) % actions.length;
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      execute(selectedIdx);
      return;
    }

    if (!e.ctrlKey && !e.altKey && !e.metaKey) {
      const k = e.key.toUpperCase();
      const byLetter = actions.findIndex((a) => a.key === k);
      if (byLetter !== -1) {
        e.preventDefault();
        e.stopPropagation();
        execute(byLetter);
        return;
      }
      if (e.key >= '1' && e.key <= String(actions.length)) {
        e.preventDefault();
        e.stopPropagation();
        execute(parseInt(e.key, 10) - 1);
      }
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
  <div
    class="modal-backdrop"
    role="presentation"
    transition:fade={{ duration: 140 }}
    onclick={onClose}
  >
    <div
      class="modal-card"
      role="dialog"
      aria-modal="true"
      aria-label="Desplegar panel rápido"
      tabindex="-1"
      transition:scale={{ start: 0.96, duration: 165, easing: cubicOut }}
      onclick={(e) => e.stopPropagation()}
      onkeydown={(e) => e.stopPropagation()}
    >
      <header class="modal-head">
        <strong>Desplegar panel</strong>
        <span class="head-hint">Ctrl+N · pulsa tecla o Enter</span>
      </header>

      <div class="modal-list">
        {#each actions as item, idx (item.id)}
          <button
            type="button"
            class={['modal-item', { selected: idx === selectedIdx }]}
            onmouseenter={() => (selectedIdx = idx)}
            onclick={() => execute(idx)}
          >
            <span class={['item-dot', item.dot]}></span>
            <span class="item-copy">
              <strong>{item.title}</strong>
              <small>{item.desc}</small>
            </span>
            <kbd class="item-key">{item.key}</kbd>
          </button>
        {/each}
      </div>
    </div>
  </div>
{/if}

<style>
  .modal-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.22);
    backdrop-filter: blur(4px);
    display: flex;
    align-items: flex-start;
    justify-content: center;
    padding-top: 86px;
    z-index: 100;
  }

  .modal-card {
    width: 390px;
    max-width: calc(100% - 32px);
    background: var(--surface-elevated);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
    overflow: hidden;
    box-shadow: 0 18px 42px rgba(0, 0, 0, 0.24);
  }

  .modal-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 10px 13px;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
  }

  .modal-head strong {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text);
  }

  .head-hint {
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--muted);
  }

  .modal-list {
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .modal-item {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    text-align: left;
    transition: background var(--transition-fast);
  }

  .modal-item.selected {
    background: var(--surface-active);
  }

  .item-dot {
    width: 8px;
    height: 8px;
    border-radius: 999px;
    flex-shrink: 0;
  }

  .item-dot.agy {
    background: var(--primary);
  }

  .item-dot.codex {
    background: var(--tertiary);
  }

  .item-dot.fish {
    background: var(--success);
  }

  .item-dot.dual {
    background: linear-gradient(135deg, var(--primary) 50%, var(--tertiary) 50%);
  }

  .item-dot.empty {
    background: transparent;
    border: 1.5px solid var(--muted);
  }

  .item-copy {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .item-copy strong {
    font-size: 12.5px;
    font-weight: 550;
    color: var(--text);
  }

  .item-copy small {
    font-size: 11px;
    color: var(--text-secondary);
  }

  .item-key {
    font-family: var(--font-mono);
    font-size: 10.5px;
    padding: 2px 6px;
    border-radius: 4px;
    border: 1px solid var(--border-strong);
    background: var(--bg);
    color: var(--text-secondary);
  }
</style>
