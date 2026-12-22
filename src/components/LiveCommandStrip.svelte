<script lang="ts">
  import type { LiveCommandRecord } from '../lib/types';

  interface Props {
    commands: LiveCommandRecord[];
    onClearFinished: () => void;
  }

  let { commands, onClearFinished }: Props = $props();

  let expanded = $state(false);
  let nowTick = $state(Date.now());

  let running = $derived(commands.filter((c) => c.status === 'running'));
  let finishedCount = $derived(commands.length - running.length);

  $effect(() => {
    if (running.length === 0) return;
    nowTick = Date.now();
    const timer = setInterval(() => {
      nowTick = Date.now();
    }, 300);
    return () => clearInterval(timer);
  });

  function formatDuration(cmd: LiveCommandRecord): string {
    const end = cmd.finishedAt ?? nowTick;
    const ms = Math.max(0, end - cmd.startedAt);
    if (ms < 1000) return `${ms}ms`;
    const secs = ms / 1000;
    if (secs < 60) return `${secs.toFixed(1)}s`;
    const mins = Math.floor(secs / 60);
    const rem = Math.round(secs % 60);
    return `${mins}m ${rem}s`;
  }
</script>

{#if commands.length > 0}
  <section class={['cmd-strip', { active: running.length > 0, expanded }]} aria-label="Comandos en vivo">
    <div class="strip-bar">
      <button
        type="button"
        class="strip-toggle"
        onclick={() => (expanded = !expanded)}
        aria-expanded={expanded}
        title="Expandir o plegar comandos de fondo"
      >
        <span class="chev">{expanded ? '▾' : '▸'}</span>

        {#if running.length > 0}
          <span class={['live-dot', running[0].agent]}></span>
          <span class="strip-agent">{running[0].slotLabel}</span>
          <span class="strip-cmd">{running[0].cmd}</span>
          {#if running.length > 1}
            <span class="strip-badge">+{running.length - 1}</span>
          {/if}
          <span class="strip-time">{formatDuration(running[0])}</span>
        {:else}
          <span class="done-check">✓</span>
          <span class="strip-muted">Último:</span>
          <span class="strip-agent">{commands[0].slotLabel}</span>
          <span class="strip-cmd">{commands[0].cmd}</span>
          {#if commands.length > 1}
            <span class="strip-badge">{commands.length}</span>
          {/if}
          <span class="strip-time">{formatDuration(commands[0])}</span>
        {/if}
      </button>

      {#if finishedCount > 0}
        <button
          type="button"
          class="clear-btn"
          title="Limpiar comandos finalizados"
          aria-label="Limpiar historial de comandos"
          onclick={onClearFinished}
        >
          ×
        </button>
      {/if}
    </div>

    {#if expanded}
      <div class="cmd-list">
        {#each commands as item (item.id)}
          <div class={['cmd-row', item.status]}>
            <span class={['row-dot', item.status === 'running' ? item.agent : 'done']}></span>
            <span class={['row-agent', item.agent]}>{item.slotLabel}</span>
            <span class="row-cwd" title={item.displayCwd}>{item.displayCwd}</span>
            <span class="row-cmd" title={item.cmd}>{item.cmd}</span>
            <span class="row-time">{formatDuration(item)}</span>
          </div>
        {/each}
      </div>
    {/if}
  </section>
{/if}

<style>
  .cmd-strip {
    border-top: 1px solid var(--border);
    background: var(--bg);
    flex-shrink: 0;
  }

  .cmd-strip.active {
    background: var(--primary-soft);
  }

  .strip-bar {
    display: flex;
    align-items: center;
    height: 27px;
    padding: 0 6px 0 8px;
    gap: 4px;
  }

  .strip-toggle {
    flex: 1;
    min-width: 0;
    height: 100%;
    display: flex;
    align-items: center;
    gap: 6px;
    text-align: left;
    font-size: 11.5px;
    color: var(--text);
  }

  .chev {
    color: var(--muted);
    font-size: 10px;
    flex-shrink: 0;
  }

  .live-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    flex-shrink: 0;
    background: var(--primary);
    animation: pulse 1.3s ease-in-out infinite;
  }

  .live-dot.codex {
    background: var(--tertiary);
  }

  .live-dot.fish {
    background: var(--success);
  }

  @keyframes pulse {
    0%,
    100% {
      opacity: 1;
      transform: scale(1);
    }
    50% {
      opacity: 0.45;
      transform: scale(0.84);
    }
  }

  .done-check {
    color: var(--success);
    font-size: 11px;
    font-weight: 700;
    flex-shrink: 0;
  }

  .strip-muted {
    color: var(--muted);
    flex-shrink: 0;
  }

  .strip-agent {
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 600;
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  .strip-cmd {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    min-width: 0;
    flex: 1;
  }

  .strip-badge {
    font-family: var(--font-mono);
    font-size: 10px;
    padding: 0 5px;
    border-radius: 999px;
    background: var(--surface-hover);
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  .strip-time {
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--muted);
    flex-shrink: 0;
  }

  .clear-btn {
    width: 18px;
    height: 18px;
    border-radius: 4px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
    font-size: 13px;
    flex-shrink: 0;
  }

  .clear-btn:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .cmd-list {
    max-height: 144px;
    overflow-y: auto;
    border-top: 1px solid var(--border);
    padding: 5px 8px 6px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    background: var(--surface);
  }

  .cmd-row {
    display: grid;
    grid-template-columns: auto auto auto 1fr auto;
    align-items: center;
    gap: 6px;
    font-size: 11px;
  }

  .cmd-row.done {
    opacity: 0.78;
  }

  .row-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
  }

  .row-dot.agy {
    background: var(--primary);
  }

  .row-dot.codex {
    background: var(--tertiary);
  }

  .row-dot.fish {
    background: var(--success);
  }

  .row-dot.done {
    background: var(--muted);
  }

  .row-agent {
    font-family: var(--font-mono);
    font-size: 10.5px;
    font-weight: 600;
  }

  .row-agent.agy {
    color: var(--primary);
  }

  .row-agent.codex {
    color: var(--tertiary);
  }

  .row-agent.fish {
    color: var(--success);
  }

  .row-cwd {
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--muted);
    max-width: 72px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .row-cmd {
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .row-time {
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--muted);
  }
</style>
