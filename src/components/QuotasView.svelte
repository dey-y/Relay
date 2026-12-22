<script lang="ts">
  import { onMount } from 'svelte';
  import type {
    QuotaBucket,
    QuotasSnapshot,
    SessionTokenTotals,
  } from '../lib/types';

  interface Props {
    quotas: QuotasSnapshot | null;
    loading: boolean;
    activeDirector: 'agy' | 'codex';
    activeTabIsDual: boolean;
    sessionTokens: SessionTokenTotals;
    onRefresh: () => void;
    onSelectDirector: (director: 'agy' | 'codex') => void;
    onBackToWork: () => void;
  }

  let {
    quotas,
    loading,
    activeDirector,
    activeTabIsDual,
    sessionTokens,
    onRefresh,
    onSelectDirector,
    onBackToWork,
  }: Props = $props();

  const RING_RADIUS = 38;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

  let primaryAgyGroup = $derived(quotas?.agy.groups[0] ?? null);
  let secondaryAgyGroups = $derived(quotas?.agy.groups.slice(1) ?? []);

  let agyPrimary5h = $derived(
    primaryAgyGroup?.buckets.find((b) => b.window === '5h') ?? primaryAgyGroup?.buckets[0] ?? null,
  );
  let agyPrimaryWeekly = $derived(
    primaryAgyGroup?.buckets.find((b) => b.window === 'weekly') ??
      primaryAgyGroup?.buckets[1] ??
      null,
  );

  function ringOffset(percent: number): number {
    const clamped = Math.min(100, Math.max(0, percent));
    return RING_CIRCUMFERENCE * (1 - clamped / 100);
  }

  function formatResetRelative(epochSec: number | null | undefined, expired = false): string {
    if (expired) return 'Ventana refrescada';
    if (!epochSec) return 'Sin consumo activo';
    const diff = epochSec - Math.floor(Date.now() / 1000);
    if (diff <= 0) return 'Refresca en breve';
    const days = Math.floor(diff / 86400);
    const hours = Math.floor((diff % 86400) / 3600);
    const mins = Math.floor((diff % 3600) / 60);
    if (days > 0) {
      return hours > 0 ? `Refresca en ${days}d ${hours}h` : `Refresca en ${days}d`;
    }
    if (hours > 0) {
      return mins > 0 ? `Refresca en ${hours}h ${mins}m` : `Refresca en ${hours}h`;
    }
    return `Refresca en ${Math.max(1, mins)}m`;
  }

  function formatTokens(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return String(n);
  }

  function formatFetchedTime(epochSec: number | undefined): string {
    if (!epochSec) return '—';
    return new Date(epochSec * 1000).toLocaleTimeString('es-ES', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }

  function formatEpochShort(epochSec: number | null | undefined): string {
    if (!epochSec) return '—';
    return new Date(epochSec * 1000).toLocaleString('es-ES', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function formatIsoShort(iso: string | null | undefined): string {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('es-ES', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  function windowLabel(bucket: QuotaBucket): string {
    if (bucket.window === '5h') return 'Ventana 5 h';
    if (bucket.window === 'weekly') return 'Semanal';
    return bucket.name;
  }

  onMount(() => {
    if (!quotas) {
      onRefresh();
    }
  });
</script>

{#snippet quotaRing(percent: number, title: string, resetText: string, tone: 'primary' | 'tertiary')}
  <div class="ring-unit">
    <div class="ring-svg-wrap">
      <svg viewBox="0 0 96 96" class="ring-svg" aria-hidden="true">
        <circle class="ring-track" cx="48" cy="48" r={RING_RADIUS} />
        <circle
          class={['ring-progress', tone]}
          cx="48"
          cy="48"
          r={RING_RADIUS}
          stroke-dasharray={RING_CIRCUMFERENCE}
          stroke-dashoffset={ringOffset(percent)}
        />
      </svg>
      <div class="ring-center">
        <span class="ring-pct">{percent}%</span>
        <span class="ring-sub">restante</span>
      </div>
    </div>
    <div class="ring-caption">
      <strong>{title}</strong>
      <span>{resetText}</span>
    </div>
  </div>
{/snippet}

<section class="quotas-view" aria-label="Cuotas y Tokens">
  <div class="quotas-inner">
    <header class="view-header">
      <div class="header-copy">
        <h1>Cuotas y Tokens</h1>
        <p>
          Lectura directa de tus suscripciones locales (<code>agy usage --json</code> y
          <code>~/.codex/sessions/</code>)
          {#if quotas}
            · Actualizado {formatFetchedTime(quotas.fetched_epoch)}
          {/if}
        </p>
      </div>

      <div class="header-actions">
        <button
          type="button"
          class="action-btn"
          disabled={loading}
          onclick={onRefresh}
        >
          <span class={['refresh-glyph', { spinning: loading }]}>↻</span>
          <span>{loading ? 'Consultando…' : 'Actualizar'}</span>
        </button>
        <button type="button" class="action-btn subtle" onclick={onBackToWork}>
          ← Trabajo
        </button>
      </div>
    </header>

    <div class="agents-grid">
      <!-- AGY COLUMN -->
      <article class="agent-col">
        <header class="agent-head">
          <div class="agent-ident">
            <span class="agent-dot agy"></span>
            <div>
              <h2>agy</h2>
              <span class="agent-meta">
                {primaryAgyGroup?.name ?? 'Antigravity CLI'} · Google AI Pro
              </span>
            </div>
          </div>

          {#if activeDirector === 'agy'}
            <span class="director-badge agy" title="Director activo para nuevas pestañas y Dual">
              ★ Director
            </span>
          {:else}
            <button
              type="button"
              class="promote-btn agy"
              title={activeTabIsDual
                ? 'Cambiar el Director actual y por defecto a agy'
                : 'Establecer agy como Director por defecto'}
              onclick={() => onSelectDirector('agy')}
            >
              Usar como Director
            </button>
          {/if}
        </header>

        {#if !quotas && loading}
          <div class="state-note">Consultando <code>agy usage --json</code>…</div>
        {:else if quotas?.agy.available}
          <div class="rings-row">
            {#if agyPrimary5h}
              {@render quotaRing(
                agyPrimary5h.remaining_percent,
                windowLabel(agyPrimary5h),
                formatResetRelative(agyPrimary5h.reset_epoch),
                'primary',
              )}
            {/if}
            {#if agyPrimaryWeekly}
              {@render quotaRing(
                agyPrimaryWeekly.remaining_percent,
                windowLabel(agyPrimaryWeekly),
                formatResetRelative(agyPrimaryWeekly.reset_epoch),
                'primary',
              )}
            {/if}
          </div>

          {#if primaryAgyGroup?.description}
            <p class="group-desc">{primaryAgyGroup.description}</p>
          {/if}

          {#if quotas.agy.total_usage}
            <div class="sub-block">
              <div class="sub-head-row">
                <h3>Historial de tokens en Relay ({quotas.agy.total_usage.turns} turnos)</h3>
                <span class="sub-time">{formatEpochShort(quotas.agy.total_usage.last_epoch)}</span>
              </div>
              <div class="metrics-inline">
                <div class="metric">
                  <span class="metric-label">Total</span>
                  <strong class="metric-val">{formatTokens(quotas.agy.total_usage.total_tokens)}</strong>
                </div>
                <div class="metric">
                  <span class="metric-label">Entrada</span>
                  <strong class="metric-val">{formatTokens(quotas.agy.total_usage.input_tokens)}</strong>
                </div>
                <div class="metric">
                  <span class="metric-label">Caché</span>
                  <strong class="metric-val">{formatTokens(quotas.agy.total_usage.cached_tokens)}</strong>
                </div>
                <div class="metric">
                  <span class="metric-label">Thinking</span>
                  <strong class="metric-val">{formatTokens(quotas.agy.total_usage.thinking_tokens)}</strong>
                </div>
                <div class="metric">
                  <span class="metric-label">Salida</span>
                  <strong class="metric-val">{formatTokens(quotas.agy.total_usage.output_tokens)}</strong>
                </div>
              </div>
            </div>
          {/if}

          {#if secondaryAgyGroups.length > 0}
            <div class="sub-block">
              <h3>Otros grupos en agy</h3>
              {#each secondaryAgyGroups as group (group.name)}
                <div class="secondary-group">
                  <div class="secondary-head">
                    <strong>{group.name}</strong>
                    {#if group.description}
                      <span class="secondary-desc">{group.description}</span>
                    {/if}
                  </div>
                  <div class="mini-bars">
                    {#each group.buckets as bucket (bucket.id)}
                      <div class="mini-bar-row">
                        <span class="mini-label">{windowLabel(bucket)}</span>
                        <div class="mini-track">
                          <div
                            class="mini-fill primary"
                            style:width={`${bucket.remaining_percent}%`}
                          ></div>
                        </div>
                        <span class="mini-pct">{bucket.remaining_percent}%</span>
                      </div>
                    {/each}
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        {:else}
          <div class="state-note error">
            {quotas?.agy.error ?? 'No se pudieron leer las cuotas de agy.'}
          </div>
        {/if}

        <div class="sub-block">
          <h3>Sesión actual en Relay</h3>
          <div class="metrics-inline">
            <div class="metric">
              <span class="metric-label">Turnos</span>
              <strong class="metric-val">{sessionTokens.agyTurns}</strong>
            </div>
            <div class="metric">
              <span class="metric-label">Entrada</span>
              <strong class="metric-val">{formatTokens(sessionTokens.agyInput)}</strong>
            </div>
            {#if sessionTokens.agyCached > 0}
              <div class="metric">
                <span class="metric-label">Caché</span>
                <strong class="metric-val">{formatTokens(sessionTokens.agyCached)}</strong>
              </div>
            {/if}
            {#if sessionTokens.agyThinking > 0}
              <div class="metric">
                <span class="metric-label">Thinking</span>
                <strong class="metric-val">{formatTokens(sessionTokens.agyThinking)}</strong>
              </div>
            {/if}
            <div class="metric">
              <span class="metric-label">Salida</span>
              <strong class="metric-val">{formatTokens(sessionTokens.agyOutput)}</strong>
            </div>
          </div>
        </div>
      </article>

      <!-- CODEX COLUMN -->
      <article class="agent-col">
        <header class="agent-head">
          <div class="agent-ident">
            <span class="agent-dot codex"></span>
            <div>
              <h2>codex</h2>
              <span class="agent-meta">
                OpenAI Codex CLI
                {#if quotas?.codex.plan_type}
                  · Plan {quotas.codex.plan_type}
                {/if}
              </span>
            </div>
          </div>

          {#if activeDirector === 'codex'}
            <span class="director-badge codex" title="Director activo para nuevas pestañas y Dual">
              ★ Director
            </span>
          {:else}
            <button
              type="button"
              class="promote-btn codex"
              title={activeTabIsDual
                ? 'Cambiar el Director actual y por defecto a codex'
                : 'Establecer codex como Director por defecto'}
              onclick={() => onSelectDirector('codex')}
            >
              Usar como Director
            </button>
          {/if}
        </header>

        {#if !quotas && loading}
          <div class="state-note">Leyendo último rollout en <code>~/.codex/sessions/</code>…</div>
        {:else if quotas?.codex.available}
          <div class="rings-row">
            {#if quotas.codex.primary_5h}
              {@render quotaRing(
                quotas.codex.primary_5h.remaining_percent,
                'Ventana 5 h',
                formatResetRelative(
                  quotas.codex.primary_5h.resets_at,
                  quotas.codex.primary_5h.window_expired,
                ),
                'tertiary',
              )}
            {/if}
            {#if quotas.codex.secondary_weekly}
              {@render quotaRing(
                quotas.codex.secondary_weekly.remaining_percent,
                'Semanal',
                formatResetRelative(
                  quotas.codex.secondary_weekly.resets_at,
                  quotas.codex.secondary_weekly.window_expired,
                ),
                'tertiary',
              )}
            {/if}
          </div>

          {#if quotas.codex.last_usage}
            <div class="sub-block">
              <div class="sub-head-row">
                <h3>Último rollout local</h3>
                <span class="sub-time">{formatIsoShort(quotas.codex.last_timestamp)}</span>
              </div>
              <div class="metrics-inline">
                <div class="metric">
                  <span class="metric-label">Total</span>
                  <strong class="metric-val">{formatTokens(quotas.codex.last_usage.total_tokens)}</strong>
                </div>
                <div class="metric">
                  <span class="metric-label">Entrada</span>
                  <strong class="metric-val">{formatTokens(quotas.codex.last_usage.input_tokens)}</strong>
                </div>
                <div class="metric">
                  <span class="metric-label">Caché</span>
                  <strong class="metric-val">{formatTokens(quotas.codex.last_usage.cached_input_tokens)}</strong>
                </div>
                <div class="metric">
                  <span class="metric-label">Salida</span>
                  <strong class="metric-val">{formatTokens(quotas.codex.last_usage.output_tokens)}</strong>
                </div>
                {#if quotas.codex.last_usage.model_context_window}
                  <div class="metric">
                    <span class="metric-label">Contexto</span>
                    <strong class="metric-val">
                      {formatTokens(quotas.codex.last_usage.model_context_window)}
                    </strong>
                  </div>
                {/if}
              </div>
            </div>
          {/if}
        {:else}
          <div class="state-note error">
            {quotas?.codex.error ?? 'No se encontraron datos recientes de Codex.'}
          </div>
        {/if}

        <div class="sub-block">
          <h3>Sesión actual en Relay</h3>
          <div class="metrics-inline">
            <div class="metric">
              <span class="metric-label">Turnos</span>
              <strong class="metric-val">{sessionTokens.codexTurns}</strong>
            </div>
            <div class="metric">
              <span class="metric-label">Entrada</span>
              <strong class="metric-val">{formatTokens(sessionTokens.codexInput)}</strong>
            </div>
            {#if sessionTokens.codexCached > 0}
              <div class="metric">
                <span class="metric-label">Caché</span>
                <strong class="metric-val">{formatTokens(sessionTokens.codexCached)}</strong>
              </div>
            {/if}
            {#if sessionTokens.codexThinking > 0}
              <div class="metric">
                <span class="metric-label">Razonamiento</span>
                <strong class="metric-val">{formatTokens(sessionTokens.codexThinking)}</strong>
              </div>
            {/if}
            <div class="metric">
              <span class="metric-label">Salida</span>
              <strong class="metric-val">{formatTokens(sessionTokens.codexOutput)}</strong>
            </div>
          </div>
        </div>
      </article>
    </div>

    <footer class="quotas-foot">
      <span>
        La barra superior muestra siempre el <strong>mínimo restante en ventana de 5 h</strong> de
        cada agente. Las métricas se refrescan al arrancar y al finalizar turnos.
      </span>
    </footer>
  </div>
</section>

<style>
  .quotas-view {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    padding: 28px 32px;
    background: var(--bg);
    user-select: text;
  }

  .quotas-inner {
    max-width: 960px;
    display: flex;
    flex-direction: column;
    gap: 24px;
    animation: relay-view-in 185ms var(--ease-out) both;
  }

  .view-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 16px;
    padding-bottom: 18px;
    border-bottom: 1px solid var(--border);
  }

  .header-copy h1 {
    margin: 0 0 4px;
    font-size: 18px;
    font-weight: 600;
    color: var(--text);
  }

  .header-copy p {
    margin: 0;
    font-size: 12.5px;
    color: var(--text-secondary);
  }

  .header-copy code,
  .state-note code {
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--surface-hover);
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .action-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 11px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text);
    font-size: 12px;
    font-weight: 500;
    transition: background var(--transition-fast), border-color var(--transition-fast);
  }

  .action-btn:hover:not(:disabled) {
    background: var(--surface-hover);
    border-color: var(--border-strong);
  }

  .action-btn:disabled {
    opacity: 0.6;
    cursor: default;
  }

  .action-btn.subtle {
    color: var(--text-secondary);
  }

  .refresh-glyph {
    display: inline-block;
    font-size: 13px;
  }

  .refresh-glyph.spinning {
    animation: spin 0.9s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .agents-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 28px;
  }

  @media (max-width: 780px) {
    .agents-grid {
      grid-template-columns: 1fr;
    }
  }

  .agent-col {
    display: flex;
    flex-direction: column;
    gap: 20px;
    padding: 20px;
    border-radius: var(--radius-lg);
    border: 1px solid var(--border);
    background: var(--surface);
  }

  .agent-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 14px;
    border-bottom: 1px solid var(--border);
  }

  .agent-ident {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .agent-dot {
    width: 9px;
    height: 9px;
    border-radius: 999px;
    flex-shrink: 0;
  }

  .agent-dot.agy {
    background: var(--primary);
  }

  .agent-dot.codex {
    background: var(--tertiary);
  }

  .agent-ident h2 {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
  }

  .agent-meta {
    display: block;
    font-size: 11.5px;
    color: var(--text-secondary);
  }

  .director-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding: 0 9px;
    border-radius: 999px;
    font-size: 11.5px;
    font-weight: 600;
    flex-shrink: 0;
  }

  .director-badge.agy {
    background: var(--primary-soft);
    color: var(--primary);
  }

  .director-badge.codex {
    background: var(--tertiary-soft);
    color: var(--tertiary);
  }

  .promote-btn {
    height: 26px;
    padding: 0 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: transparent;
    color: var(--text-secondary);
    font-size: 11.5px;
    font-weight: 500;
    flex-shrink: 0;
    transition: background var(--transition-fast), color var(--transition-fast), border-color var(--transition-fast);
  }

  .promote-btn.agy:hover {
    background: var(--primary-soft);
    border-color: var(--primary);
    color: var(--primary);
  }

  .promote-btn.codex:hover {
    background: var(--tertiary-soft);
    border-color: var(--tertiary);
    color: var(--tertiary);
  }

  .rings-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 16px;
    padding: 6px 0;
  }

  .ring-unit {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }

  .ring-svg-wrap {
    position: relative;
    width: 108px;
    height: 108px;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .ring-svg {
    width: 100%;
    height: 100%;
    transform: rotate(-90deg);
  }

  .ring-track {
    fill: none;
    stroke: var(--border);
    stroke-width: 3.4;
  }

  .ring-progress {
    fill: none;
    stroke-width: 3.8;
    stroke-linecap: round;
    transition: stroke-dashoffset 420ms ease;
  }

  .ring-progress.primary {
    stroke: var(--primary);
  }

  .ring-progress.tertiary {
    stroke: var(--tertiary);
  }

  .ring-center {
    position: absolute;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    pointer-events: none;
  }

  .ring-pct {
    font-family: var(--font-mono);
    font-size: 20px;
    font-weight: 600;
    color: var(--text);
    line-height: 1.1;
  }

  .ring-sub {
    font-size: 10px;
    color: var(--muted);
    margin-top: 2px;
  }

  .ring-caption {
    text-align: center;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .ring-caption strong {
    font-size: 12.5px;
    font-weight: 550;
    color: var(--text);
  }

  .ring-caption span {
    font-size: 11px;
    color: var(--muted);
  }

  .group-desc {
    margin: -6px 0 0;
    font-size: 11.5px;
    line-height: 1.45;
    color: var(--muted);
  }

  .sub-block {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-top: 14px;
    border-top: 1px solid var(--border);
  }

  .sub-block h3 {
    margin: 0;
    font-size: 11px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--muted);
  }

  .sub-head-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .sub-time {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--muted);
  }

  .secondary-group {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .secondary-head {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .secondary-head strong {
    font-size: 12.5px;
    font-weight: 550;
    color: var(--text);
  }

  .secondary-desc {
    font-size: 11px;
    color: var(--muted);
  }

  .mini-bars {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .mini-bar-row {
    display: grid;
    grid-template-columns: 82px 1fr 38px;
    align-items: center;
    gap: 10px;
  }

  .mini-label {
    font-size: 11.5px;
    color: var(--text-secondary);
  }

  .mini-track {
    height: 4px;
    border-radius: 999px;
    background: var(--border);
    overflow: hidden;
  }

  .mini-fill {
    height: 100%;
    border-radius: 999px;
    transition: width 360ms ease;
  }

  .mini-fill.primary {
    background: var(--primary);
  }

  .mini-pct {
    font-family: var(--font-mono);
    font-size: 11.5px;
    text-align: right;
    color: var(--text-secondary);
  }

  .metrics-inline {
    display: flex;
    flex-wrap: wrap;
    gap: 12px 22px;
  }

  .metric {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .metric-label {
    font-size: 11px;
    color: var(--muted);
  }

  .metric-val {
    font-family: var(--font-mono);
    font-size: 13.5px;
    font-weight: 600;
    color: var(--text);
  }

  .state-note {
    padding: 14px 12px;
    border-radius: var(--radius-md);
    border: 1px dashed var(--border-strong);
    font-size: 12px;
    color: var(--text-secondary);
  }

  .state-note.error {
    border-color: var(--error);
    background: var(--error-soft);
    color: var(--text);
  }

  .quotas-foot {
    font-size: 11.5px;
    color: var(--muted);
    padding-top: 6px;
  }
</style>
