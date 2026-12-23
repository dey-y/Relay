<script lang="ts">
  import { FitAddon } from '@xterm/addon-fit';
  import { WebLinksAddon } from '@xterm/addon-web-links';
  import { Terminal } from '@xterm/xterm';
  import { onDestroy, onMount } from 'svelte';
  import { buildXtermTheme } from '../lib/caelestia';
  import {
    killPty,
    onPtyData,
    readClipboardText,
    resizePty,
    spawnPty,
    writeClipboardText,
    writePty,
  } from '../lib/ipc';
  import type { CaelestiaScheme, PermissionMode, TerminalSlot } from '../lib/types';

  interface Props {
    slot: TerminalSlot;
    label: string;
    indexNumber: number;
    tabPermission: PermissionMode;
    isDirector: boolean;
    isActive: boolean;
    showDragHandle: boolean;
    canMaximize: boolean;
    isMaximized: boolean;
    visible: boolean;
    scheme: CaelestiaScheme;
    fontSize: number;
    onSpawned: (ptyId: string, cwd: string, displayCwd: string) => void;
    onError: (message: string) => void;
    onRestart: () => void;
    onClose: () => void;
    onFocusPane: () => void;
    onToggleMaximize: () => void;
    onDragStartPane: (e: DragEvent) => void;
  }

  let {
    slot,
    label,
    indexNumber,
    tabPermission,
    isDirector,
    isActive,
    showDragHandle,
    canMaximize,
    isMaximized,
    visible,
    scheme,
    fontSize,
    onSpawned,
    onError,
    onRestart,
    onClose,
    onFocusPane,
    onToggleMaximize,
    onDragStartPane,
  }: Props = $props();

  let containerEl: HTMLDivElement | undefined = $state();

  let term: Terminal | null = null;
  let fitAddon: FitAddon | null = null;
  let resizeObserver: ResizeObserver | null = null;
  let unlistenData: (() => void) | null = null;
  let activePtyId: string | null = null;
  let lastHandledNonce = -1;
  let resizeTimer: ReturnType<typeof setTimeout> | null = null;

  let needsPermissionRestart = $derived(
    slot.kind !== 'fish' && slot.appliedPermission !== tabPermission && slot.status === 'running',
  );

  let statusLabel = $derived.by(() => {
    switch (slot.status) {
      case 'starting':
        return 'iniciando…';
      case 'running':
        return 'activo';
      case 'exited':
        return 'cerrado';
      case 'error':
        return 'error';
    }
  });

  function fitAndSync() {
    if (!term || !fitAddon || !containerEl) return;
    if (containerEl.clientWidth < 30 || containerEl.clientHeight < 30) return;
    try {
      fitAddon.fit();
      if (activePtyId && term.cols > 0 && term.rows > 0) {
        void resizePty(activePtyId, term.cols, term.rows).catch(() => {});
      }
    } catch {
      // ignore transient layout errors
    }
  }

  function scheduleFit() {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null;
      fitAndSync();
    }, 35);
  }

  async function bootTerminal() {
    if (!containerEl) return;

    if (activePtyId) {
      const oldId = activePtyId;
      activePtyId = null;
      await killPty(oldId).catch(() => {});
    }

    if (!term) {
      term = new Terminal({
        allowTransparency: true,
        cursorBlink: true,
        cursorStyle: 'bar',
        fontFamily: "'JetBrainsMono Nerd Font', 'CaskaydiaCove Nerd Font Mono', monospace",
        fontSize,
        lineHeight: 1.22,
        scrollback: 5000,
        theme: buildXtermTheme(scheme),
        macOptionIsMeta: true,
      });

      fitAddon = new FitAddon();
      term.loadAddon(fitAddon);
      term.loadAddon(new WebLinksAddon());
      term.open(containerEl);

      term.attachCustomKeyEventHandler((ev) => {
        const key = ev.key.toLowerCase();
        const isCopy =
          (ev.ctrlKey && ev.shiftKey && !ev.altKey && !ev.metaKey && key === 'c') ||
          (ev.ctrlKey && !ev.shiftKey && !ev.altKey && !ev.metaKey && ev.key === 'Insert');
        const isPaste =
          (ev.ctrlKey && ev.shiftKey && !ev.altKey && !ev.metaKey && key === 'v') ||
          (!ev.ctrlKey && ev.shiftKey && !ev.altKey && !ev.metaKey && ev.key === 'Insert');

        if (isCopy) {
          if (ev.type === 'keydown' && term?.hasSelection()) {
            ev.preventDefault();
            void writeClipboardText(term.getSelection());
          }
          return false;
        }

        if (isPaste) {
          if (ev.type === 'keydown') {
            ev.preventDefault();
            void readClipboardText().then((text) => {
              if (text && term) {
                term.paste(text);
              }
            });
          }
          return false;
        }

        return true;
      });

      term.onData((data) => {
        if (activePtyId) {
          void writePty(activePtyId, data).catch(() => {});
        }
      });

      resizeObserver = new ResizeObserver(() => {
        scheduleFit();
      });
      resizeObserver.observe(containerEl);

      unlistenData = await onPtyData((payload) => {
        if (payload.pty_id === activePtyId && term) {
          term.write(payload.data);
        }
      });
    } else {
      term.reset();
    }

    fitAddon?.fit();
    const cols = Math.max(40, term.cols || 80);
    const rows = Math.max(12, term.rows || 24);

    try {
      const spawned = await spawnPty({
        kind: slot.kind,
        permission: slot.appliedPermission,
        cwd: slot.cwd,
        cols,
        rows,
      });
      activePtyId = spawned.pty_id;
      onSpawned(spawned.pty_id, spawned.cwd, spawned.display_cwd);
      requestAnimationFrame(() => fitAndSync());
    } catch (err) {
      const msg = String(err);
      onError(msg);
      term?.writeln(`\r\n\x1b[31m[Relay] ${msg}\x1b[0m`);
    }
  }

  onMount(() => {
    lastHandledNonce = slot.restartNonce;
    void bootTerminal();
  });

  onDestroy(() => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeObserver?.disconnect();
    unlistenData?.();
    term?.dispose();
    term = null;
    fitAddon = null;
  });

  $effect(() => {
    const nonce = slot.restartNonce;
    if (lastHandledNonce !== -1 && nonce !== lastHandledNonce) {
      lastHandledNonce = nonce;
      void bootTerminal();
    }
  });

  $effect(() => {
    const nextTheme = buildXtermTheme(scheme);
    const nextSize = fontSize;
    if (term) {
      term.options.theme = nextTheme;
      if (term.options.fontSize !== nextSize) {
        term.options.fontSize = nextSize;
        scheduleFit();
      }
    }
  });

  $effect(() => {
    if (visible) {
      requestAnimationFrame(() => fitAndSync());
    }
  });
</script>

<section
  class={['terminal-pane', { active: isActive }]}
  aria-label={`Terminal ${label}`}
>
  <header class="pane-header" role="presentation" onclick={onFocusPane}>
    <div
      class={['pane-title-group', { draggable: showDragHandle }]}
      role={showDragHandle ? 'button' : undefined}
      draggable={showDragHandle}
      title={showDragHandle ? 'Arrastra para colocar arriba, abajo, a un lado o intercambiar' : undefined}
      ondragstart={onDragStartPane}
    >
      {#if showDragHandle}
        <span class="grip" aria-hidden="true">⠿</span>
      {/if}
      <span class={['pane-num', { active: isActive }]}>{indexNumber}</span>
      <span class={['agent-dot', slot.kind]}></span>
      <span class="agent-name">{label}</span>
      {#if isDirector}
        <span class={['director-star', slot.kind]} title="Director activo">★</span>
      {/if}
      <span class={['status-text', slot.status]}>· {statusLabel}</span>
    </div>

    <div class="pane-meta">
      <span class="cwd-badge" title={slot.cwd}>
        <span class="folder-glyph" aria-hidden="true"></span>
        <span class="cwd-text">{slot.displayCwd}</span>
      </span>

      {#if canMaximize}
        <button
          type="button"
          class={['icon-btn', { active: isMaximized }]}
          title={isMaximized ? 'Restaurar split (Alt+Z)' : `Maximizar ${label} (Alt+Z)`}
          aria-label={isMaximized ? 'Restaurar split' : `Maximizar ${label}`}
          onclick={(e) => {
            e.stopPropagation();
            onToggleMaximize();
          }}
        >
          {isMaximized ? '⤡' : '⤢'}
        </button>
      {/if}

      {#if needsPermissionRestart}
        <button
          type="button"
          class="apply-perm-btn"
          title={`Reiniciar ${label} con modo ${tabPermission}`}
          onclick={(e) => {
            e.stopPropagation();
            onRestart();
          }}
        >
          Aplicar ↻
        </button>
      {:else}
        <button
          type="button"
          class="icon-btn"
          title={`Reiniciar ${label}`}
          aria-label={`Reiniciar ${label}`}
          onclick={(e) => {
            e.stopPropagation();
            onRestart();
          }}
        >
          ↻
        </button>
      {/if}

      <button
        type="button"
        class="icon-btn close-pane"
        title={`Cerrar panel ${label}`}
        aria-label={`Cerrar ${label}`}
        onclick={(e) => {
          e.stopPropagation();
          onClose();
        }}
      >
        ×
      </button>
    </div>
  </header>

  <div
    class="terminal-host"
    bind:this={containerEl}
    role="presentation"
    onclick={() => {
      onFocusPane();
      term?.focus();
    }}
  ></div>
</section>

<style>
  .terminal-pane {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    height: 100%;
    background: transparent;
    position: relative;
  }

  .pane-header {
    height: 28px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 0 8px;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
  }

  .pane-title-group {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }

  .pane-title-group.draggable {
    cursor: grab;
  }

  .pane-title-group.draggable:active {
    cursor: grabbing;
  }

  .grip {
    color: var(--muted);
    font-size: 12px;
    letter-spacing: -1px;
    opacity: 0.7;
  }

  .pane-num {
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--muted);
    padding: 0 5px;
    border-radius: 4px;
    background: var(--surface-hover);
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .pane-num.active {
    background: var(--primary-soft);
    color: var(--primary);
    font-weight: 600;
  }

  .agent-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    flex-shrink: 0;
  }

  .agent-dot.agy {
    background: var(--primary);
  }

  .agent-dot.codex {
    background: var(--tertiary);
  }

  .agent-dot.fish {
    background: var(--success);
  }

  .agent-name {
    font-family: var(--font-mono);
    font-size: 12px;
    font-weight: 600;
    color: var(--text);
    white-space: nowrap;
  }

  .director-star.agy {
    color: var(--primary);
    font-size: 11.5px;
  }

  .director-star.codex {
    color: var(--tertiary);
    font-size: 11.5px;
  }

  .status-text {
    font-size: 11px;
    color: var(--muted);
    white-space: nowrap;
  }

  .status-text.error {
    color: var(--error);
  }

  .pane-meta {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
  }

  .cwd-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--text-secondary);
    max-width: 190px;
    overflow: hidden;
  }

  .folder-glyph {
    font-family: var(--font-mono);
    color: var(--muted);
    flex-shrink: 0;
  }

  .cwd-text {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .apply-perm-btn {
    height: 20px;
    padding: 0 6px;
    border-radius: 4px;
    border: 1px solid var(--primary);
    background: var(--primary-soft);
    color: var(--primary);
    font-size: 10.5px;
    font-weight: 550;
    white-space: nowrap;
  }

  .icon-btn {
    width: 20px;
    height: 20px;
    border-radius: 4px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
    font-size: 13px;
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .icon-btn:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .icon-btn.active {
    background: var(--surface-active);
    color: var(--primary);
  }

  .icon-btn.close-pane:hover {
    background: var(--error-soft);
    color: var(--error);
  }

  .terminal-host {
    flex: 1;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
    background: var(--bg-terminal);
  }
</style>
