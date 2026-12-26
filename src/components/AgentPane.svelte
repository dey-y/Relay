<script lang="ts">
  import { tick } from 'svelte';
  import { attachmentStore } from '../lib/attachments.svelte';
  import { renderMarkdown } from '../lib/markdown';
  import {
    EFFORT_LEVELS,
    type ModelChoice,
    type ReasoningEffort,
    type TerminalSlot,
  } from '../lib/types';

  interface Props {
    slot: TerminalSlot;
    label: string;
    indexNumber: number;
    availableModels: ModelChoice[];
    isDirector: boolean;
    isActive: boolean;
    showDragHandle: boolean;
    canMaximize: boolean;
    isMaximized: boolean;
    onSelectModelEffort: (modelId: string, modelLabel: string, effort: ReasoningEffort) => void;
    onCancelTurn: () => void;
    onResetSession: () => void;
    onRetryAutonomous: (prompt: string) => void;
    onClose: () => void;
    onFocusPane: () => void;
    onToggleMaximize: () => void;
    onDragStartPane: (e: DragEvent) => void;
  }

  let {
    slot,
    label,
    indexNumber,
    availableModels,
    isDirector,
    isActive,
    showDragHandle,
    canMaximize,
    isMaximized,
    onSelectModelEffort,
    onCancelTurn,
    onResetSession,
    onRetryAutonomous,
    onClose,
    onFocusPane,
    onToggleMaximize,
    onDragStartPane,
  }: Props = $props();

  let scrollEl: HTMLDivElement | undefined = $state();
  let openTools = $state<Record<string, boolean>>({});
  let modelMenuOpen = $state(false);
  let liveNow = $state(Date.now());

  $effect(() => {
    if (!slot.isBusy) return;
    liveNow = Date.now();
    const timer = setInterval(() => {
      liveNow = Date.now();
    }, 1000);
    return () => clearInterval(timer);
  });

  // Live token telemetry for this pane (conversation total + active running turn)
  let tokenStats = $derived.by(() => {
    let convIn = 0;
    let convCached = 0;
    let convOut = 0;
    let convThink = 0;
    let convTotal = 0;

    let turnIn = 0;
    let turnCached = 0;
    let turnOut = 0;
    let turnThink = 0;
    let turnTotal = 0;
    let isEstimated = false;

    for (const t of slot.turns) {
      const exactIn = t.inputTokens ?? 0;
      const exactCached = t.cachedTokens ?? 0;
      const exactThink = t.thinkingTokens ?? 0;
      const exactOut = t.outputTokens ?? 0;
      const estOut =
        t.status === 'running' && exactOut === 0 && t.responseText.length > 0
          ? Math.ceil(t.responseText.length / 4)
          : exactOut;
      const rowTotal = t.totalTokens ?? exactIn + estOut;

      convIn += exactIn;
      convCached += exactCached;
      convOut += estOut;
      convThink += exactThink;
      convTotal += rowTotal;

      if (t.status === 'running') {
        turnIn = exactIn;
        turnCached = exactCached;
        turnOut = estOut;
        turnThink = exactThink;
        turnTotal = rowTotal;
        isEstimated = exactIn === 0 && exactOut === 0 && estOut > 0;
      }
    }

    return {
      convIn,
      convCached,
      convOut,
      convThink,
      convTotal,
      turnIn,
      turnCached,
      turnOut,
      turnThink,
      turnTotal,
      isEstimated,
    };
  });

  let headerTokenText = $derived.by(() => {
    if (slot.isBusy) {
      if (tokenStats.turnIn > 0 || tokenStats.turnOut > 0) {
        if (tokenStats.isEstimated) {
          return `~${formatTokens(tokenStats.turnOut)} out`;
        }
        return `↑${formatTokens(tokenStats.turnIn)} ↓${formatTokens(tokenStats.turnOut)}`;
      }
      if (tokenStats.convTotal > 0) {
        return `${formatTokens(tokenStats.convTotal)} tok`;
      }
      return 'midiendo…';
    }
    if (tokenStats.convTotal > 0) {
      return `${formatTokens(tokenStats.convTotal)} tok`;
    }
    return '';
  });

  let headerTokenTooltip = $derived.by(() => {
    const lines: string[] = [];
    if (slot.isBusy && (tokenStats.turnTotal > 0 || tokenStats.turnOut > 0)) {
      const parts = [
        `in ${tokenStats.turnIn.toLocaleString('es-ES')}`,
        ...(tokenStats.turnCached > 0
          ? [`caché ${tokenStats.turnCached.toLocaleString('es-ES')}`]
          : []),
        ...(tokenStats.turnThink > 0
          ? [`thinking ${tokenStats.turnThink.toLocaleString('es-ES')}`]
          : []),
        `${tokenStats.isEstimated ? '~' : ''}out ${tokenStats.turnOut.toLocaleString('es-ES')}`,
      ];
      lines.push(`Turno en vivo: ${parts.join(' · ')}`);
    }
    if (tokenStats.convTotal > 0) {
      const parts = [
        `total ${tokenStats.convTotal.toLocaleString('es-ES')}`,
        `in ${tokenStats.convIn.toLocaleString('es-ES')}`,
        ...(tokenStats.convCached > 0
          ? [`caché ${tokenStats.convCached.toLocaleString('es-ES')}`]
          : []),
        ...(tokenStats.convThink > 0
          ? [`thinking ${tokenStats.convThink.toLocaleString('es-ES')}`]
          : []),
        `out ${tokenStats.convOut.toLocaleString('es-ES')}`,
      ];
      lines.push(`Conversación en panel: ${parts.join(' · ')}`);
    }
    return lines.join('\n') || 'Consumo de tokens en vivo';
  });

  // Deduplicate model families for clean picker display
  let uniqueModels = $derived.by(() => {
    const seen = new Set<string>();
    const list: ModelChoice[] = [];
    for (const m of availableModels) {
      const key = m.label.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(m);
      }
    }
    return list;
  });

  function isModelSelected(m: ModelChoice): boolean {
    return slot.modelId === m.id || slot.modelLabel.toLowerCase() === m.label.toLowerCase();
  }

  function handleWindowClick(e: MouseEvent) {
    const el = e.target as HTMLElement | null;
    if (!el?.closest('.model-anchor')) {
      modelMenuOpen = false;
    }
  }

  let lastTurnTextLen = $derived.by(() => {
    const last = slot.turns[slot.turns.length - 1];
    return last ? last.responseText.length + last.tools.length * 10 : 0;
  });

  $effect(() => {
    void slot.turns.length;
    void lastTurnTextLen;
    void tick().then(() => {
      if (scrollEl) {
        scrollEl.scrollTop = scrollEl.scrollHeight;
      }
    });
  });

  function toggleTool(toolId: string) {
    openTools[toolId] = !openTools[toolId];
  }

  function formatTokens(n: number | null): string {
    if (!n) return '0';
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
    return n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n);
  }

  function formatTurnLiveLine(turn: TerminalSlot['turns'][number]): string {
    const elapsedSec = Math.max(0, Math.floor((liveNow - turn.startedAt) / 1000));
    const elapsed = elapsedSec > 0 ? `${elapsedSec}s` : '';
    const hasExact = (turn.inputTokens ?? 0) > 0 || (turn.outputTokens ?? 0) > 0;
    if (hasExact) {
      const parts = [`↑${formatTokens(turn.inputTokens)} ↓${formatTokens(turn.outputTokens)}`];
      if (turn.cachedTokens && turn.cachedTokens > 0) {
        parts.push(`${formatTokens(turn.cachedTokens)} caché`);
      }
      if (turn.thinkingTokens && turn.thinkingTokens > 0) {
        parts.push(`${formatTokens(turn.thinkingTokens)} think`);
      }
      return elapsed ? `${elapsed} · ${parts.join(' · ')}` : parts.join(' · ');
    }
    if (turn.responseText.length > 0) {
      const est = Math.ceil(turn.responseText.length / 4);
      return elapsed ? `${elapsed} · ~${formatTokens(est)} out` : `~${formatTokens(est)} out`;
    }
    return elapsed;
  }

  function formatDuration(ms: number | null): string {
    if (!ms) return '';
    return ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
  }
</script>

<svelte:window onclick={handleWindowClick} />

<section
  class="agent-pane"
  aria-label={`Agente ${label}`}
  role="presentation"
  onclick={onFocusPane}
>
  <header class="pane-header">
    <div class="pane-left">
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
        <span class={['agent-dot', slot.kind, { pulse: slot.isBusy }]}></span>
        <span class="agent-name">{label}</span>
        {#if isDirector}
          <span class={['director-star', slot.kind]} title="Director activo">★</span>
        {/if}
      </div>

      <div class="model-anchor">
        <button
          type="button"
          class={['model-pill', { open: modelMenuOpen }]}
          title="Cambiar modelo y nivel de esfuerzo (low / medium / high / xhigh)"
          onclick={(e) => {
            e.stopPropagation();
            modelMenuOpen = !modelMenuOpen;
          }}
        >
          <span class="model-name">{slot.modelLabel || slot.modelId}</span>
          <span class={['effort-tag', slot.effort]}>{slot.effort}</span>
          <span class="caret">▾</span>
        </button>

        {#if modelMenuOpen}
          <!-- svelte-ignore a11y_click_events_have_key_events -->
          <div class="model-popover" role="menu" tabindex="-1" onclick={(e) => e.stopPropagation()}>
            <div class="pop-section">
              <span class="pop-label">Esfuerzo (reasoning effort)</span>
              <div class="effort-row">
                {#each EFFORT_LEVELS as lvl (lvl)}
                  <button
                    type="button"
                    class={['effort-btn', { selected: slot.effort === lvl }]}
                    onclick={() => {
                      onSelectModelEffort(slot.modelId, slot.modelLabel, lvl);
                      modelMenuOpen = false;
                    }}
                  >
                    {lvl}
                  </button>
                {/each}
              </div>
            </div>

            <div class="pop-divider"></div>

            <div class="pop-section">
              <span class="pop-label">Modelo ({slot.kind})</span>
              <div class="model-list">
                {#each uniqueModels as m (m.id)}
                  <button
                    type="button"
                    class={['model-opt', { selected: isModelSelected(m) }]}
                    onclick={() => {
                      onSelectModelEffort(m.id, m.label, slot.effort);
                      modelMenuOpen = false;
                    }}
                  >
                    <span>{m.label}</span>
                    {#if isModelSelected(m)}
                      <span class="check">✓</span>
                    {/if}
                  </button>
                {/each}
              </div>
            </div>
          </div>
        {/if}
      </div>

      {#if slot.isBusy}
        <span class="status-text">· pensando…</span>
      {/if}
    </div>

    <div class="pane-meta">
      {#if headerTokenText}
        <span
          class={['live-token-pill', slot.kind, { busy: slot.isBusy }]}
          title={headerTokenTooltip}
        >
          {#if slot.isBusy}
            <i class="tok-dot"></i>
          {/if}
          <span>{headerTokenText}</span>
        </span>
      {/if}

      <span class="cwd-badge" title={slot.cwd}>
        <span class="folder-glyph" aria-hidden="true"></span>
        <span class="cwd-text">{slot.displayCwd}</span>
      </span>

      {#if slot.isBusy}
        <button
          type="button"
          class="stop-btn"
          title="Detener turno actual"
          onclick={(e) => {
            e.stopPropagation();
            onCancelTurn();
          }}
        >
          ■ Detener
        </button>
      {/if}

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

      <button
        type="button"
        class="icon-btn"
        title={`Nueva conversación con ${label}`}
        aria-label={`Reiniciar sesión de ${label}`}
        onclick={(e) => {
          e.stopPropagation();
          onResetSession();
        }}
      >
        ↻
      </button>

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

  <div class="agent-body" bind:this={scrollEl}>
    {#if slot.turns.length === 0}
      <div class="empty-agent">
        <div class="empty-badge">
          <span class={['empty-dot', slot.kind]}></span>
          <strong>{slot.kind === 'agy' ? 'Antigravity' : 'Codex'}</strong>
        </div>
        <p class="empty-copy">
          Listo en <code>{slot.displayCwd}</code>. Escribe una instrucción en el
          <strong>Centro de mando</strong> para conversar sin ruido de terminal.
        </p>
      </div>
    {:else}
      <div class="turns-stream">
        {#each slot.turns as turn (turn.id)}
          <article class="turn">
            <div class="turn-prompt">
              <div class="prompt-head">
                <span class="prompt-author">Tú</span>
                <span class="prompt-ts">{turn.ts}</span>
              </div>
              <div class="prompt-text">{turn.prompt}</div>
            </div>

            {#if turn.attachments && turn.attachments.length > 0}
              <div class="turn-attachments">
                {#each turn.attachments as att (att.id)}
                  <button
                    type="button"
                    class="turn-att-thumb"
                    title={`${att.name} · Clic para ampliar`}
                    onclick={(e) => {
                      e.stopPropagation();
                      void attachmentStore.openLightbox(att);
                    }}
                  >
                    {#if attachmentStore.getPreview(att)}
                      <img src={attachmentStore.getPreview(att) ?? ''} alt={att.name} />
                    {:else}
                      <span class="turn-att-fallback">{att.name}</span>
                    {/if}
                  </button>
                {/each}
              </div>
            {/if}

            {#if turn.tools.length > 0}
              <div class="tools-list">
                {#each turn.tools as tool (tool.toolId)}
                  <div class={['tool-item', tool.status]}>
                    <button
                      type="button"
                      class="tool-head"
                      onclick={(e) => {
                        e.stopPropagation();
                        toggleTool(tool.toolId);
                      }}
                    >
                      <span class="tool-chev">{openTools[tool.toolId] ? '▾' : '▸'}</span>
                      <span class={['tool-state', tool.status]}>
                        {#if tool.status === 'running'}
                          ●
                        {:else if tool.status === 'error'}
                          ✕
                        {:else}
                          ✓
                        {/if}
                      </span>
                      <span class="tool-name">{tool.isCommand ? '$' : tool.name}</span>
                      <span class="tool-summary">{tool.summary}</span>
                      {#if tool.durationMs}
                        <span class="tool-time">{formatDuration(tool.durationMs)}</span>
                      {/if}
                    </button>

                    {#if openTools[tool.toolId] && tool.output}
                      <pre class="tool-output">{tool.output}</pre>
                    {/if}
                  </div>
                {/each}
              </div>
            {/if}

            {#if turn.mirroredInChat}
              {#if turn.status === 'running'}
                <div class="thinking-row">
                  <span class={['thinking-dot', slot.kind]}></span>
                  <span>
                    {turn.tools.some((t) => t.status === 'running')
                      ? 'Ejecutando herramienta…'
                      : turn.responseText
                        ? 'Respondiendo en Chat…'
                        : 'Pensando…'}
                  </span>
                </div>
              {:else if turn.responseText}
                <div class="chat-routed-note">↗ Respuesta enviada al Centro de mando (Chat)</div>
              {/if}
            {:else if turn.responseText}
              <div class="turn-response-wrap">
                <div class="response-head">
                  <span class={['response-dot', slot.kind]}></span>
                  <span class="response-author">{slot.kind === 'agy' ? 'Antigravity' : 'Codex'}</span>
                </div>
                <div class="turn-response">
                  {@html renderMarkdown(turn.responseText)}
                </div>
              </div>
            {:else if turn.status === 'running'}
              <div class="thinking-row">
                <span class={['thinking-dot', slot.kind]}></span>
                <span>{turn.tools.some((t) => t.status === 'running') ? 'Ejecutando herramienta…' : 'Pensando…'}</span>
              </div>
            {/if}

            {#if turn.deniedActions.length > 0}
              <div class="denied-banner">
                <span>
                  Permiso requerido ({turn.deniedActions.join(', ')}) en modo <strong>{turn.permission}</strong>.
                </span>
                <button
                  type="button"
                  class="retry-btn"
                  onclick={(e) => {
                    e.stopPropagation();
                    onRetryAutonomous(turn.prompt);
                  }}
                >
                  Reintentar en Autónomo
                </button>
              </div>
            {/if}

            {#if turn.errorMessage}
              <div class="error-banner">{turn.errorMessage}</div>
            {/if}

            {#if turn.status === 'cancelled'}
              <div class="cancelled-note">Turno detenido por el usuario.</div>
            {:else if turn.status === 'running'}
              {#if formatTurnLiveLine(turn)}
                <div class="turn-footer live">
                  <span class={['live-foot-dot', slot.kind]}></span>
                  <span>{formatTurnLiveLine(turn)}</span>
                </div>
              {/if}
            {:else if turn.status === 'done' && (turn.durationMs || turn.outputTokens || turn.inputTokens)}
              <div class="turn-footer">
                {#if turn.durationMs}
                  <span>{formatDuration(turn.durationMs)}</span>
                {/if}
                {#if turn.inputTokens || turn.outputTokens}
                  <span>
                    · {formatTokens(turn.inputTokens)} in
                    {#if turn.cachedTokens && turn.cachedTokens > 0}
                      ({formatTokens(turn.cachedTokens)} caché)
                    {/if}
                    / {formatTokens(turn.outputTokens)} out
                    {#if turn.thinkingTokens && turn.thinkingTokens > 0}
                      · {formatTokens(turn.thinkingTokens)} thinking
                    {/if}
                  </span>
                {/if}
              </div>
            {/if}
          </article>
        {/each}
      </div>
    {/if}
  </div>
</section>

<style>
  .agent-pane {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    height: 100%;
    position: relative;
    background: transparent;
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

  .pane-left {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex: 1 1 auto;
    min-width: 0;
  }

  .model-anchor {
    position: relative;
    display: inline-flex;
    align-items: center;
    flex: 0 1 auto;
    min-width: 0;
  }

  .model-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 20px;
    padding: 0 6px;
    border-radius: 5px;
    border: 1px solid var(--border);
    background: var(--bg);
    font-size: 11px;
    color: var(--text-secondary);
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
    transition: border-color var(--transition-fast), color var(--transition-fast);
  }

  .model-pill:hover,
  .model-pill.open {
    border-color: var(--border-strong);
    color: var(--text);
  }

  .model-name {
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    font-weight: 500;
  }

  .effort-tag {
    font-family: var(--font-mono);
    font-size: 9.5px;
    padding: 0 4px;
    border-radius: 3px;
    background: var(--surface-hover);
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  .effort-tag.high,
  .effort-tag.xhigh {
    background: var(--primary-soft);
    color: var(--primary);
    font-weight: 600;
  }

  .effort-tag.low {
    color: var(--muted);
  }

  .caret {
    font-size: 9.5px;
    color: var(--muted);
    flex-shrink: 0;
  }

  .model-popover {
    position: absolute;
    top: calc(100% + 5px);
    left: 0;
    width: 248px;
    padding: 8px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-strong);
    background: var(--surface-elevated);
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.22);
    z-index: 60;
    display: flex;
    animation: relay-popover-in 145ms var(--ease-out) both;
    flex-direction: column;
    gap: 8px;
  }

  .pop-section {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .pop-label {
    font-size: 10.5px;
    color: var(--muted);
    font-weight: 500;
  }

  .effort-row {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 3px;
  }

  .effort-btn {
    height: 23px;
    border-radius: 4px;
    border: 1px solid var(--border);
    background: var(--bg);
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--text-secondary);
  }

  .effort-btn:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .effort-btn.selected {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--on-primary);
    font-weight: 600;
  }

  .pop-divider {
    height: 1px;
    background: var(--border);
  }

  .model-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
    max-height: 180px;
    overflow-y: auto;
  }

  .model-opt {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 5px 7px;
    border-radius: 5px;
    font-size: 11.5px;
    color: var(--text);
    text-align: left;
  }

  .model-opt:hover {
    background: var(--surface-hover);
  }

  .model-opt.selected {
    background: var(--surface-active);
    color: var(--primary);
    font-weight: 600;
  }

  .check {
    font-size: 11px;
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

  .agent-dot.pulse {
    animation: pulse 1.2s ease-in-out infinite;
  }

  @keyframes pulse {
    0%,
    100% {
      opacity: 1;
      transform: scale(1);
    }
    50% {
      opacity: 0.4;
      transform: scale(0.82);
    }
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
    max-width: 170px;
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

  .stop-btn {
    height: 20px;
    padding: 0 7px;
    border-radius: 4px;
    border: 1px solid var(--error);
    background: var(--error-soft);
    color: var(--error);
    font-size: 10.5px;
    font-weight: 600;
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

  /* Translucent glass body matching Hyprland blur */
  .agent-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    background: var(--bg-terminal);
    padding: 18px 20px 24px;
    user-select: text;
  }

  .empty-agent {
    height: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    gap: 8px;
    padding: 20px;
  }

  .empty-badge {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 14px;
    color: var(--text);
  }

  .empty-dot {
    width: 9px;
    height: 9px;
    border-radius: 999px;
  }

  .empty-dot.agy {
    background: var(--primary);
  }

  .empty-dot.codex {
    background: var(--tertiary);
  }

  .empty-copy {
    margin: 0;
    max-width: 38ch;
    font-size: 12.5px;
    color: var(--text-secondary);
    line-height: 1.55;
  }

  .empty-copy code {
    font-family: var(--font-mono);
    font-size: 11.5px;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--surface-hover);
  }

  .turns-stream {
    max-width: 68ch;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 20px;
  }

  .turn {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-bottom: 18px;
    border-bottom: 1px solid var(--border);
    animation: relay-item-in 155ms var(--ease-out) both;
  }

  .turn:last-child {
    border-bottom: none;
  }

  .turn-prompt {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 9px 12px;
    border-radius: var(--radius-md);
    border: 1px solid color-mix(in srgb, var(--primary) 26%, var(--border));
    background: color-mix(in srgb, var(--primary-soft) 72%, var(--surface));
    font-size: 13px;
    line-height: 1.5;
    color: var(--text);
  }

  .prompt-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .prompt-author {
    font-size: 10.5px;
    font-weight: 650;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: var(--primary);
  }

  .prompt-text {
    font-weight: 500;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .prompt-ts {
    font-family: var(--font-mono);
    font-size: 10.5px;
    font-weight: 400;
    color: var(--muted);
    flex-shrink: 0;
  }

  .turn-response-wrap {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-left: 2px;
  }

  .response-head {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .response-dot {
    width: 6px;
    height: 6px;
    border-radius: 999px;
    flex-shrink: 0;
    background: var(--primary);
  }

  .response-dot.codex {
    background: var(--tertiary);
  }

  .response-author {
    font-size: 10.5px;
    font-weight: 600;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: var(--text-secondary);
  }

  .turn-attachments {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding-left: 14px;
  }

  .turn-att-thumb {
    width: 64px;
    height: 48px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--surface);
    overflow: hidden;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: border-color var(--transition-fast), transform var(--transition-fast);
  }

  .turn-att-thumb:hover {
    border-color: var(--primary);
    transform: translateY(-1px);
  }

  .turn-att-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .turn-att-fallback {
    font-family: var(--font-mono);
    font-size: 9.5px;
    color: var(--muted);
    padding: 4px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* Inline collapsible tool / command steps */
  .tools-list {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .tool-item {
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    overflow: hidden;
  }

  .tool-head {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 5px 8px;
    text-align: left;
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--text);
  }

  .tool-head:hover {
    background: var(--surface-hover);
  }

  .tool-chev {
    color: var(--muted);
    font-size: 10px;
  }

  .tool-state.running {
    color: var(--primary);
    animation: pulse 1.1s ease-in-out infinite;
  }

  .tool-state.done {
    color: var(--success);
  }

  .tool-state.error {
    color: var(--error);
  }

  .tool-name {
    color: var(--muted);
    font-weight: 600;
    flex-shrink: 0;
  }

  .tool-summary {
    flex: 1;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .tool-time {
    color: var(--muted);
    font-size: 10.5px;
    flex-shrink: 0;
  }

  .tool-output {
    margin: 0;
    padding: 7px 9px;
    border-top: 1px solid var(--border);
    background: var(--bg);
    font-family: var(--font-mono);
    font-size: 11px;
    line-height: 1.45;
    color: var(--text-secondary);
    max-height: 180px;
    overflow: auto;
    white-space: pre-wrap;
    word-break: break-word;
  }

  .thinking-row {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .chat-routed-note {
    font-size: 11.5px;
    color: var(--muted);
    font-style: italic;
  }

  .thinking-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    background: var(--primary);
    animation: pulse 1.1s ease-in-out infinite;
  }

  .thinking-dot.codex {
    background: var(--tertiary);
  }

  .denied-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    font-size: 12px;
    color: var(--text);
  }

  .retry-btn {
    flex-shrink: 0;
    padding: 4px 9px;
    border-radius: 5px;
    background: var(--primary);
    color: var(--on-primary);
    font-size: 11.5px;
    font-weight: 600;
  }

  .error-banner {
    padding: 8px 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--error);
    background: var(--error-soft);
    color: var(--error);
    font-family: var(--font-mono);
    font-size: 11.5px;
    white-space: pre-wrap;
  }

  .cancelled-note,
  .turn-footer {
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--muted);
    display: flex;
    gap: 6px;
  }

  /* Clean Caelestia Markdown rendering */
  .turn-response {
    font-size: 13px;
    line-height: 1.6;
    color: var(--text);
  }

  .turn-response :global(.md-p) {
    margin: 0 0 8px;
  }

  .turn-response :global(.md-p:last-child) {
    margin-bottom: 0;
  }

  .turn-response :global(.md-h) {
    margin: 12px 0 6px;
    font-weight: 600;
    color: var(--text);
  }

  .turn-response :global(.md-h1) {
    font-size: 16px;
  }

  .turn-response :global(.md-h2) {
    font-size: 14.5px;
  }

  .turn-response :global(.md-h3),
  .turn-response :global(.md-h4) {
    font-size: 13.5px;
  }

  .turn-response :global(.md-list) {
    margin: 4px 0 10px;
    padding-left: 20px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .turn-response :global(.md-inline-code) {
    font-family: var(--font-mono);
    font-size: 11.5px;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--surface);
    border: 1px solid var(--border);
  }

  .turn-response :global(.md-code-wrap) {
    margin: 8px 0 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    overflow: hidden;
  }

  .turn-response :global(.md-code-lang) {
    padding: 3px 9px;
    border-bottom: 1px solid var(--border);
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--muted);
  }

  .turn-response :global(.md-pre) {
    margin: 0;
    padding: 9px 11px;
    overflow-x: auto;
    font-family: var(--font-mono);
    font-size: 12px;
    line-height: 1.48;
    color: var(--text);
  }

  .turn-response :global(.md-hr) {
    border: none;
    border-top: 1px solid var(--border);
    margin: 10px 0;
  }

  .turn-response :global(.md-link) {
    color: var(--primary);
    text-decoration: underline;
  }

  .live-token-pill {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 19px;
    padding: 0 7px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--bg);
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--text-secondary);
    white-space: nowrap;
    flex-shrink: 0;
    transition: background var(--transition-fast), border-color var(--transition-fast), color var(--transition-fast);
  }

  .live-token-pill.busy.agy {
    background: var(--primary-soft);
    border-color: var(--primary);
    color: var(--primary);
  }

  .live-token-pill.busy.codex {
    background: var(--tertiary-soft);
    border-color: var(--tertiary);
    color: var(--tertiary);
  }

  .tok-dot {
    width: 5px;
    height: 5px;
    border-radius: 999px;
    background: currentColor;
    animation: tok-pulse 1.2s ease-in-out infinite;
  }

  .turn-footer.live {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    color: var(--text-secondary);
  }

  .live-foot-dot {
    width: 5px;
    height: 5px;
    border-radius: 999px;
    animation: tok-pulse 1.2s ease-in-out infinite;
  }

  .live-foot-dot.agy {
    background: var(--primary);
  }

  .live-foot-dot.codex {
    background: var(--tertiary);
  }

  @keyframes tok-pulse {
    0%,
    100% {
      opacity: 0.4;
    }
    50% {
      opacity: 1;
    }
  }
</style>
