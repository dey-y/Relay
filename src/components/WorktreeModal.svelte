<script lang="ts">
  import { cubicOut } from 'svelte/easing';
  import { fade, scale } from 'svelte/transition';
  import { inspectWorktreeDiffs } from '../lib/ipc';
  import type { WorktreeComparison, WorktreeSession } from '../lib/types';

  interface Props {
    open: boolean;
    session: WorktreeSession | null;
    busy: boolean;
    onClose: () => void;
    onApply: (winner: 'agy' | 'codex') => Promise<void>;
    onDiscard: () => Promise<void>;
  }

  let { open, session, busy, onClose, onApply, onDiscard }: Props = $props();

  let loading = $state(false);
  let comparison = $state.raw<WorktreeComparison | null>(null);
  let activeAgent = $state<'agy' | 'codex'>('agy');
  let errorMsg = $state<string | null>(null);
  let workingAction = $state<string | null>(null);

  let selectedDiff = $derived(
    comparison ? (activeAgent === 'agy' ? comparison.agy : comparison.codex) : null,
  );

  let diffLines = $derived.by(() => {
    if (!selectedDiff?.diff_patch) return [] as { idx: number; text: string; kind: string }[];
    return selectedDiff.diff_patch.split('\n').map((line, idx) => {
      let kind = 'ctx';
      if (line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff --git')) {
        kind = 'meta';
      } else if (line.startsWith('@@')) {
        kind = 'hunk';
      } else if (line.startsWith('+')) {
        kind = 'add';
      } else if (line.startsWith('-')) {
        kind = 'del';
      }
      return { idx, text: line, kind };
    });
  });

  async function refreshDiffs() {
    if (!session) return;
    loading = true;
    errorMsg = null;
    try {
      comparison = await inspectWorktreeDiffs(session);
    } catch (err) {
      errorMsg = String(err);
    } finally {
      loading = false;
    }
  }

  $effect(() => {
    if (open && session) {
      void refreshDiffs();
    }
  });

  async function handleApply(winner: 'agy' | 'codex') {
    if (workingAction || busy) return;
    workingAction = `apply-${winner}`;
    errorMsg = null;
    try {
      await onApply(winner);
      onClose();
    } catch (err) {
      errorMsg = String(err);
    } finally {
      workingAction = null;
    }
  }

  async function handleDiscard() {
    if (workingAction || busy) return;
    workingAction = 'discard';
    errorMsg = null;
    try {
      await onDiscard();
      onClose();
    } catch (err) {
      errorMsg = String(err);
    } finally {
      workingAction = null;
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (open && e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open && session}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    class="wt-backdrop"
    role="presentation"
    transition:fade={{ duration: 145 }}
    onclick={onClose}
  >
    <div
      class="wt-modal"
      role="dialog"
      aria-modal="true"
      aria-label="Modo Aislado — Comparativa git worktree"
      tabindex="-1"
      transition:scale={{ start: 0.96, duration: 175, easing: cubicOut }}
      onclick={(e) => e.stopPropagation()}
    >
      <header class="wt-head">
        <div>
          <h2>Modo Aislado (git worktree)</h2>
          <p>
            Rama base: <code>{session.base_branch}</code> · Cada agente trabaja en su árbol
            independiente sin pisarse.
          </p>
        </div>

        <div class="head-actions">
          <button
            type="button"
            class="wt-btn"
            disabled={loading || Boolean(workingAction)}
            onclick={() => void refreshDiffs()}
          >
            ↻ {loading ? 'Leyendo…' : 'Actualizar diffs'}
          </button>
          <button type="button" class="wt-close" aria-label="Cerrar" onclick={onClose}>×</button>
        </div>
      </header>

      <div class="wt-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeAgent === 'agy'}
          class={['wt-tab agy', { active: activeAgent === 'agy' }]}
          onclick={() => (activeAgent = 'agy')}
        >
          <span class="dot agy"></span>
          <strong>agy</strong>
          <code>{session.agy_branch}</code>
          {#if comparison}
            <span class="count-tag">{comparison.agy.changed_files.length} archivos</span>
          {/if}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeAgent === 'codex'}
          class={['wt-tab codex', { active: activeAgent === 'codex' }]}
          onclick={() => (activeAgent = 'codex')}
        >
          <span class="dot codex"></span>
          <strong>codex</strong>
          <code>{session.codex_branch}</code>
          {#if comparison}
            <span class="count-tag">{comparison.codex.changed_files.length} archivos</span>
          {/if}
        </button>
      </div>

      {#if errorMsg}
        <div class="wt-error">{errorMsg}</div>
      {/if}

      <div class="wt-body">
        {#if loading && !comparison}
          <div class="wt-empty">Inspeccionando cambios en ambos worktrees…</div>
        {:else if selectedDiff}
          <div class="wt-summary-bar">
            <span class="wt-path" title={selectedDiff.path}>{selectedDiff.path}</span>
            {#if selectedDiff.truncated}
              <span class="trunc-tag">diff recortado a 32 KB</span>
            {/if}
          </div>

          {#if selectedDiff.changed_files.length === 0}
            <div class="wt-empty">
              <strong>Sin cambios todavía en {selectedDiff.agent}</strong>
              <p>
                Envía instrucciones a {selectedDiff.agent} para que trabaje en su copia aislada y
                pulsa <strong>Actualizar diffs</strong> para comparar resultados.
              </p>
            </div>
          {:else}
            <div class="files-strip">
              {#each selectedDiff.changed_files as file (file)}
                <code class="file-chip">{file}</code>
              {/each}
            </div>

            {#if selectedDiff.diff_stat}
              <pre class="diff-stat">{selectedDiff.diff_stat}</pre>
            {/if}

            <div class="diff-viewer">
              {#each diffLines as line (line.idx)}
                <div class={['diff-line', line.kind]}>{line.text || ' '}</div>
              {/each}
            </div>
          {/if}
        {/if}
      </div>

      <footer class="wt-foot">
        <button
          type="button"
          class="wt-btn danger"
          disabled={Boolean(workingAction) || busy}
          onclick={() => void handleDiscard()}
        >
          {workingAction === 'discard' ? 'Limpiando…' : 'Descartar y limpiar worktrees'}
        </button>

        <div class="apply-group">
          <button
            type="button"
            class="wt-btn apply-agy"
            disabled={
              Boolean(workingAction) ||
              busy ||
              !comparison ||
              comparison.agy.changed_files.length === 0
            }
            onclick={() => void handleApply('agy')}
          >
            {workingAction === 'apply-agy' ? 'Aplicando…' : `Aplicar agy → ${session.base_branch}`}
          </button>
          <button
            type="button"
            class="wt-btn apply-codex"
            disabled={
              Boolean(workingAction) ||
              busy ||
              !comparison ||
              comparison.codex.changed_files.length === 0
            }
            onclick={() => void handleApply('codex')}
          >
            {workingAction === 'apply-codex'
              ? 'Aplicando…'
              : `Aplicar codex → ${session.base_branch}`}
          </button>
        </div>
      </footer>
    </div>
  </div>
{/if}

<style>
  .wt-backdrop {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.38);
    backdrop-filter: blur(6px);
    z-index: 90;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
  }

  .wt-modal {
    width: min(920px, 100%);
    height: min(680px, 88vh);
    display: flex;
    flex-direction: column;
    border-radius: var(--radius-lg);
    border: 1px solid var(--border-strong);
    background: var(--bg);
    box-shadow: 0 20px 48px rgba(0, 0, 0, 0.28);
    overflow: hidden;
    user-select: text;
  }

  .wt-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding: 16px 20px;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
  }

  .wt-head h2 {
    margin: 0 0 3px;
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
  }

  .wt-head p {
    margin: 0;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .wt-head code,
  .wt-tab code {
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--surface-hover);
  }

  .head-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .wt-close {
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    font-size: 18px;
    color: var(--muted);
  }

  .wt-close:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .wt-tabs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    border-bottom: 1px solid var(--border);
    background: var(--surface);
  }

  .wt-tab {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 10px 16px;
    border-bottom: 2px solid transparent;
    color: var(--text-secondary);
    font-size: 12.5px;
    transition: background var(--transition-fast), color var(--transition-fast), border-color var(--transition-fast);
  }

  .wt-tab:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .wt-tab.agy.active {
    border-bottom-color: var(--primary);
    color: var(--text);
    background: var(--bg);
  }

  .wt-tab.codex.active {
    border-bottom-color: var(--tertiary);
    color: var(--text);
    background: var(--bg);
  }

  .dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
  }

  .dot.agy {
    background: var(--primary);
  }

  .dot.codex {
    background: var(--tertiary);
  }

  .count-tag {
    margin-left: auto;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--muted);
  }

  .wt-error {
    padding: 10px 18px;
    background: var(--error-soft);
    border-bottom: 1px solid var(--error);
    color: var(--text);
    font-size: 12px;
  }

  .wt-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 14px 18px;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .wt-summary-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--muted);
  }

  .wt-path {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .trunc-tag {
    padding: 1px 6px;
    border-radius: 4px;
    background: var(--surface-hover);
    flex-shrink: 0;
  }

  .files-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }

  .file-chip {
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 2px 7px;
    border-radius: 4px;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
  }

  .diff-stat {
    margin: 0;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--text-secondary);
    overflow-x: auto;
  }

  .diff-viewer {
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--surface);
    font-family: var(--font-mono);
    font-size: 11.5px;
    line-height: 1.48;
    overflow-x: auto;
    padding: 6px 0;
  }

  .diff-line {
    padding: 0 12px;
    white-space: pre;
    color: var(--text-secondary);
  }

  .diff-line.add {
    background: var(--success-soft);
    color: var(--text);
  }

  .diff-line.del {
    background: var(--error-soft);
    color: var(--text);
  }

  .diff-line.hunk {
    color: var(--primary);
    font-weight: 600;
  }

  .diff-line.meta {
    color: var(--muted);
    font-weight: 600;
  }

  .wt-empty {
    padding: 36px 20px;
    text-align: center;
    color: var(--text-secondary);
    font-size: 12.5px;
  }

  .wt-empty strong {
    display: block;
    margin-bottom: 6px;
    color: var(--text);
  }

  .wt-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 18px;
    border-top: 1px solid var(--border);
    background: var(--surface);
    flex-wrap: wrap;
  }

  .apply-group {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .wt-btn {
    height: 30px;
    padding: 0 12px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--text);
    font-size: 12px;
    font-weight: 500;
    transition: background var(--transition-fast), border-color var(--transition-fast), opacity var(--transition-fast);
  }

  .wt-btn:hover:not(:disabled) {
    background: var(--surface-hover);
    border-color: var(--border-strong);
  }

  .wt-btn:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .wt-btn.danger:hover:not(:disabled) {
    background: var(--error-soft);
    border-color: var(--error);
    color: var(--error);
  }

  .wt-btn.apply-agy {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--on-primary);
  }

  .wt-btn.apply-codex {
    background: var(--tertiary);
    border-color: var(--tertiary);
    color: var(--on-tertiary);
  }
</style>
