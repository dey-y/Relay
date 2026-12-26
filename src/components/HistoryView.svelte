<script lang="ts">
  import { onMount } from 'svelte';
  import {
    deleteHistorySession,
    exportSessionToVault,
    listHistorySessions,
    readHistorySession,
  } from '../lib/ipc';
  import type { SessionSummary } from '../lib/types';

  interface Props {
    onBackToWork: () => void;
  }

  let { onBackToWork }: Props = $props();

  let sessions = $state<SessionSummary[]>([]);
  let loadingList = $state(true);
  let selectedId = $state<string | null>(null);
  let logContent = $state('');
  let loadingLog = $state(false);
  let topicInput = $state('');
  let exporting = $state(false);
  let deleting = $state(false);
  let confirmDeleteId = $state<string | null>(null);
  let exportSuccessPath = $state<string | null>(null);
  let exportError = $state<string | null>(null);

  let selectedSession = $derived(
    sessions.find((s) => s.id === selectedId) ?? null,
  );

  function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function formatEpoch(epochSec: number): string {
    if (!epochSec) return '';
    return new Date(epochSec * 1000).toLocaleString('es-ES', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function defaultTopicFor(session: SessionSummary): string {
    const clean = session.project
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '');
    return `Relay_${clean || 'Sesion'}`;
  }

  async function selectSession(session: SessionSummary) {
    selectedId = session.id;
    topicInput = defaultTopicFor(session);
    confirmDeleteId = null;
    exportSuccessPath = null;
    exportError = null;
    loadingLog = true;
    try {
      logContent = await readHistorySession(session.log_path);
    } catch (err) {
      logContent = `No se pudo leer la sesión: ${String(err)}`;
    } finally {
      loadingLog = false;
    }
  }

  async function refreshList() {
    loadingList = true;
    exportError = null;
    try {
      const list = await listHistorySessions();
      sessions = list;
      if (list.length > 0) {
        const stillExists = list.find((s) => s.id === selectedId);
        await selectSession(stillExists ?? list[0]);
      } else {
        selectedId = null;
        logContent = '';
      }
    } finally {
      loadingList = false;
    }
  }

  async function handleExportToVault() {
    if (!selectedSession || exporting) return;
    exporting = true;
    exportSuccessPath = null;
    exportError = null;
    try {
      const createdPath = await exportSessionToVault(
        selectedSession.log_path,
        topicInput.trim() || defaultTopicFor(selectedSession),
      );
      exportSuccessPath = createdPath;
    } catch (err) {
      exportError = String(err);
    } finally {
      exporting = false;
    }
  }

  async function handleDeleteSession() {
    if (!selectedSession || deleting) return;
    if (confirmDeleteId !== selectedSession.id) {
      confirmDeleteId = selectedSession.id;
      return;
    }
    deleting = true;
    exportError = null;
    exportSuccessPath = null;
    try {
      await deleteHistorySession(selectedSession.log_path);
      confirmDeleteId = null;
      await refreshList();
    } catch (err) {
      exportError = String(err);
    } finally {
      deleting = false;
    }
  }

  onMount(() => {
    void refreshList();
  });
</script>

<section class="history-view" aria-label="Historial de sesiones">
  <aside class="history-sidebar">
    <header class="sidebar-head">
      <div>
        <h1>Historial</h1>
        <small>~/.local/share/relay/sessions/</small>
      </div>
      <div class="head-actions">
        <button
          type="button"
          class="icon-btn"
          title="Recargar sesiones"
          onclick={() => void refreshList()}
          disabled={loadingList}
        >
          ↻
        </button>
        <button type="button" class="icon-btn" title="Volver a Trabajo" onclick={onBackToWork}>
          ←
        </button>
      </div>
    </header>

    <div class="session-list">
      {#if loadingList && sessions.length === 0}
        <div class="list-empty">Buscando sesiones locales…</div>
      {:else if sessions.length === 0}
        <div class="list-empty">
          <strong>Sin sesiones grabadas todavía</strong>
          <p>
            Cada conversación o sesión en <strong>Modo Equipo</strong> se registra automáticamente
            aquí en <code>.jsonl</code> + <code>.log</code> sin ensuciar Git ni Obsidian.
          </p>
        </div>
      {:else}
        {#each sessions as session (session.id)}
          <button
            type="button"
            class={['session-row', { active: session.id === selectedId }]}
            onclick={() => void selectSession(session)}
          >
            <div class="row-top">
              <span class="project-tag">{session.project}</span>
              <span class="row-date">{formatEpoch(session.modified_epoch)}</span>
            </div>
            <div class="row-file" title={session.filename}>{session.filename}</div>
            <div class="row-size">{formatBytes(session.size_bytes)}</div>
          </button>
        {/each}
      {/if}
    </div>
  </aside>

  <div class="history-reader">
    {#if selectedSession}
      <header class="reader-bar">
        <div class="reader-meta">
          <strong>{selectedSession.project}</strong>
          <code title={selectedSession.log_path}>{selectedSession.filename}</code>
        </div>

        <div class="vault-export-bar">
          <input
            type="text"
            class="topic-input"
            bind:value={topicInput}
            placeholder="Tema para MyVault (sin espacios)"
            spellcheck="false"
          />
          <button
            type="button"
            class="export-btn"
            disabled={exporting}
            onclick={() => void handleExportToVault()}
          >
            {exporting ? 'Guardando…' : 'Guardar resumen en MyVault'}
          </button>
          <button
            type="button"
            class={['delete-btn', { confirming: confirmDeleteId === selectedSession.id }]}
            disabled={deleting}
            title="Eliminar esta sesión local (.log y .jsonl)"
            onclick={() => void handleDeleteSession()}
          >
            {deleting
              ? 'Borrando…'
              : confirmDeleteId === selectedSession.id
                ? '¿Confirmar borrado?'
                : 'Eliminar'}
          </button>
        </div>
      </header>

      {#if exportSuccessPath}
        <div class="export-banner success">
          Resumen guardado en <code>{exportSuccessPath}</code>
        </div>
      {/if}

      {#if exportError}
        <div class="export-banner error">
          Error al exportar a MyVault: {exportError}
        </div>
      {/if}

      <div class="log-wrap">
        {#if loadingLog}
          <div class="log-loading">Cargando traza…</div>
        {:else}
          <pre class="log-content">{logContent || '(Sesión vacía)'}</pre>
        {/if}
      </div>
    {:else}
      <div class="reader-empty">
        <div class="reader-empty-inner">
          <h2>Historial automático local</h2>
          <p>
            Relay guarda tus trazas estructuradas fuera del repositorio y fuera de
            <code>MyVault</code> en <code>~/.local/share/relay/sessions/&lt;proyecto&gt;/</code>.
          </p>
          <p>
            Cuando quieras conservar una decisión importante en tu memoria compartida, selecciona
            cualquier sesión y pulsa <strong>Guardar resumen en MyVault</strong> para destilarla en
            <code>MyVault/03_Conversaciones/</code>.
          </p>
          <button type="button" class="back-btn" onclick={onBackToWork}>
            ← Volver a Trabajo
          </button>
        </div>
      </div>
    {/if}
  </div>
</section>

<style>
  .history-view {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    background: var(--bg);
    user-select: text;
    animation: relay-view-in 185ms var(--ease-out) both;
  }

  .history-sidebar {
    width: 280px;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    border-right: 1px solid var(--border);
    background: var(--surface);
    min-height: 0;
  }

  .sidebar-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 12px 12px 10px;
    border-bottom: 1px solid var(--border);
  }

  .sidebar-head h1 {
    margin: 0;
    font-size: 14px;
    font-weight: 600;
    color: var(--text);
  }

  .sidebar-head small {
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--muted);
  }

  .head-actions {
    display: inline-flex;
    gap: 4px;
  }

  .icon-btn {
    width: 26px;
    height: 26px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--text-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 13px;
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .icon-btn:hover:not(:disabled) {
    background: var(--surface-hover);
    color: var(--text);
  }

  .session-list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .list-empty {
    padding: 14px 8px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    font-size: 12px;
    color: var(--text-secondary);
    line-height: 1.5;
  }

  .list-empty strong {
    color: var(--text);
  }

  .list-empty code {
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 1px 4px;
    border-radius: 4px;
    background: var(--surface-hover);
  }

  .session-row {
    width: 100%;
    text-align: left;
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 8px 9px;
    border-radius: var(--radius-sm);
    border: 1px solid transparent;
    transition: background var(--transition-fast), border-color var(--transition-fast);
  }

  .session-row:hover {
    background: var(--surface-hover);
  }

  .session-row.active {
    background: var(--surface-active);
    border-color: var(--border-strong);
  }

  .row-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .project-tag {
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 600;
    color: var(--primary);
  }

  .row-date,
  .row-size {
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--muted);
  }

  .row-file {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .history-reader {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .reader-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 10px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
  }

  .reader-meta {
    display: flex;
    align-items: baseline;
    gap: 8px;
    min-width: 0;
  }

  .reader-meta strong {
    font-size: 13px;
    color: var(--text);
  }

  .reader-meta code {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--muted);
  }

  .vault-export-bar {
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .topic-input {
    height: 27px;
    width: 210px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg);
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--text);
  }

  .topic-input:focus {
    outline: none;
    border-color: var(--primary);
  }

  .export-btn {
    height: 27px;
    padding: 0 10px;
    border-radius: var(--radius-sm);
    background: var(--primary);
    color: var(--on-primary);
    font-size: 12px;
    font-weight: 600;
    transition: filter var(--transition-fast), opacity var(--transition-fast);
  }

  .export-btn:hover:not(:disabled) {
    filter: brightness(1.07);
  }

  .export-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .delete-btn {
    padding: 6px 10px;
    border-radius: 7px;
    border: 1px solid var(--border);
    background: transparent;
    color: var(--muted);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    transition: background-color 150ms ease, color 150ms ease, border-color 150ms ease;
  }

  .delete-btn:hover {
    background: var(--error-soft);
    border-color: var(--error);
    color: var(--error);
  }

  .delete-btn.confirming {
    background: var(--error-soft);
    border-color: var(--error);
    color: var(--error);
    font-weight: 600;
  }

  .delete-btn:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .export-banner {
    padding: 8px 14px;
    font-size: 12px;
    border-bottom: 1px solid var(--border);
  }

  .export-banner.success {
    background: var(--success-soft);
    color: var(--success);
  }

  .export-banner.error {
    background: var(--error-soft);
    color: var(--error);
  }

  .export-banner code {
    font-family: var(--font-mono);
    font-size: 11px;
  }

  .log-wrap {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 14px 16px;
  }

  .log-loading {
    font-size: 12px;
    color: var(--muted);
  }

  .log-content {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 12px;
    line-height: 1.55;
    color: var(--text);
    white-space: pre-wrap;
    word-break: break-word;
  }

  .reader-empty {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 32px;
  }

  .reader-empty-inner {
    max-width: 520px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }

  .reader-empty-inner h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    color: var(--text);
  }

  .reader-empty-inner p {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.55;
    color: var(--text-secondary);
  }

  .reader-empty-inner code {
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 1px 4px;
    border-radius: 4px;
    background: var(--surface-hover);
  }

  .back-btn {
    align-self: flex-start;
    margin-top: 6px;
    height: 30px;
    padding: 0 12px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    font-size: 12.5px;
    color: var(--text);
  }

  .back-btn:hover {
    background: var(--surface-hover);
  }
</style>
