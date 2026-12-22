<script lang="ts">
  import { onMount } from 'svelte';
  import { getActivityHeatmap } from '../lib/ipc';
  import type { ActivityDay, ActivityHeatmapData, ActivityItem } from '../lib/types';

  type ActivityFilter = 'all' | 'agy' | 'codex';

  interface Props {
    onBackToWork: () => void;
  }

  let { onBackToWork }: Props = $props();

  let data = $state.raw<ActivityHeatmapData | null>(null);
  let loading = $state(true);
  let errorMsg = $state<string | null>(null);
  let filter = $state<ActivityFilter>('all');
  let selectedDate = $state<string | null>(null);

  const MONTHS_ES = [
    'Ene',
    'Feb',
    'Mar',
    'Abr',
    'May',
    'Jun',
    'Jul',
    'Ago',
    'Sep',
    'Oct',
    'Nov',
    'Dic',
  ];

  function countForFilter(day: ActivityDay, f: ActivityFilter): number {
    if (f === 'agy') return day.agy_count;
    if (f === 'codex') return day.codex_count;
    return day.total_count;
  }

  function itemMatchesFilter(item: ActivityItem, f: ActivityFilter): boolean {
    if (f === 'all') return true;
    if (f === 'agy') return item.agent === 'agy' || item.agent === 'dual';
    return item.agent === 'codex' || item.agent === 'dual';
  }

  let maxDayCount = $derived.by(() => {
    if (!data) return 1;
    let max = 0;
    for (const day of data.days) {
      const c = countForFilter(day, filter);
      if (c > max) max = c;
    }
    return Math.max(1, max);
  });

  function heatLevel(count: number): 0 | 1 | 2 | 3 | 4 {
    if (count <= 0) return 0;
    if (maxDayCount <= 4) {
      return Math.min(4, count) as 1 | 2 | 3 | 4;
    }
    const ratio = count / maxDayCount;
    if (ratio <= 0.25) return 1;
    if (ratio <= 0.5) return 2;
    if (ratio <= 0.75) return 3;
    return 4;
  }

  function cellColor(level: 0 | 1 | 2 | 3 | 4): string {
    if (level === 0) return 'var(--heat-0)';
    return filter === 'codex' ? `var(--heat-codex-${level})` : `var(--heat-${level})`;
  }

  function dayCellColor(day: ActivityDay): string {
    return cellColor(heatLevel(countForFilter(day, filter)));
  }

  let weekColumns = $derived.by(() => {
    if (!data) return [] as (ActivityDay | null)[][];
    const cols: (ActivityDay | null)[][] = [];
    for (let i = 0; i < data.days.length; i += 7) {
      const slice: (ActivityDay | null)[] = data.days.slice(i, i + 7);
      while (slice.length < 7) slice.push(null);
      cols.push(slice);
    }
    return cols;
  });

  let monthLabels = $derived.by(() => {
    let prevMonth = -1;
    return weekColumns.map((col) => {
      const first = col.find((d) => d !== null);
      if (!first) return '';
      const month = parseInt(first.date.slice(5, 7), 10) - 1;
      if (month !== prevMonth) {
        prevMonth = month;
        return MONTHS_ES[month] ?? '';
      }
      return '';
    });
  });

  let filteredStats = $derived.by(() => {
    if (!data) {
      return {
        currentStreak: 0,
        bestStreak: 0,
        activeDays: 0,
        totalCount: 0,
        codexTokens: 0,
      };
    }
    let best = 0;
    let run = 0;
    let activeDays = 0;
    let totalCount = 0;

    for (const day of data.days) {
      const c = countForFilter(day, filter);
      totalCount += c;
      if (c > 0) {
        activeDays += 1;
        run += 1;
        if (run > best) best = run;
      } else {
        run = 0;
      }
    }

    let current = 0;
    let idx = data.days.length;
    if (idx > 0 && countForFilter(data.days[idx - 1], filter) === 0) {
      idx -= 1;
    }
    while (idx > 0) {
      idx -= 1;
      if (countForFilter(data.days[idx], filter) > 0) {
        current += 1;
      } else {
        break;
      }
    }

    return {
      currentStreak: current,
      bestStreak: best,
      activeDays,
      totalCount,
      codexTokens: data.total_codex_tokens,
    };
  });

  let selectedDay = $derived.by(() => {
    if (!data || data.days.length === 0) return null;
    if (selectedDate) {
      const match = data.days.find((d) => d.date === selectedDate);
      if (match) return match;
    }
    // Default to most recent active day (or today)
    for (let i = data.days.length - 1; i >= 0; i -= 1) {
      if (countForFilter(data.days[i], filter) > 0) return data.days[i];
    }
    return data.days[data.days.length - 1];
  });

  let selectedItems = $derived.by(() => {
    if (!selectedDay) return [] as ActivityItem[];
    return selectedDay.items.filter((item) => itemMatchesFilter(item, filter));
  });

  function formatDateHuman(isoDate: string): string {
    const [y, m, d] = isoDate.split('-').map((n) => parseInt(n, 10));
    if (!y || !m || !d) return isoDate;
    const dt = new Date(y, m - 1, d);
    return dt.toLocaleDateString('es-ES', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }

  function formatTokens(n: number): string {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
    if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
    return String(n);
  }

  function cellTooltip(day: ActivityDay): string {
    const count = countForFilter(day, filter);
    const label = count === 1 ? '1 sesión' : `${count} sesiones`;
    if (filter === 'all' && count > 0) {
      const parts: string[] = [];
      if (day.agy_count > 0) parts.push(`agy: ${day.agy_count}`);
      if (day.codex_count > 0) parts.push(`codex: ${day.codex_count}`);
      if (day.relay_count > 0) parts.push(`Relay: ${day.relay_count}`);
      return `${day.date} · ${label} (${parts.join(', ')})`;
    }
    return `${day.date} · ${label}`;
  }

  async function refresh() {
    loading = true;
    errorMsg = null;
    try {
      const res = await getActivityHeatmap(26);
      data = res;
    } catch (err) {
      errorMsg = String(err);
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    void refresh();
  });
</script>

<section class="activity-view" aria-label="Mapa de calor de actividad">
  <div class="activity-inner">
    <header class="view-header">
      <div class="header-copy">
        <h1>Actividad</h1>
        <p>
          Últimos 6 meses (26 semanas) agregando sesiones de <code>Relay</code>,
          conversaciones de <code>agy</code> y rollouts de <code>codex</code>.
        </p>
      </div>

      <div class="header-actions">
        <div class="filter-seg" role="group" aria-label="Filtrar actividad por agente">
          <button
            type="button"
            class={['seg-btn', { active: filter === 'all' }]}
            onclick={() => (filter = 'all')}
          >
            Todo
          </button>
          <button
            type="button"
            class={['seg-btn agy', { active: filter === 'agy' }]}
            onclick={() => (filter = 'agy')}
          >
            agy
          </button>
          <button
            type="button"
            class={['seg-btn codex', { active: filter === 'codex' }]}
            onclick={() => (filter = 'codex')}
          >
            codex
          </button>
        </div>

        <button
          type="button"
          class="action-btn"
          disabled={loading}
          onclick={() => void refresh()}
        >
          <span class={['refresh-glyph', { spinning: loading }]}>↻</span>
          <span>Actualizar</span>
        </button>
        <button type="button" class="action-btn subtle" onclick={onBackToWork}>
          ← Trabajo
        </button>
      </div>
    </header>

    {#if errorMsg}
      <div class="state-note error">No se pudo cargar la actividad: {errorMsg}</div>
    {:else if loading && !data}
      <div class="state-note">Agregando historial local de los últimos 6 meses…</div>
    {:else if data}
      <div class="kpi-strip">
        <div class="kpi">
          <span class="kpi-label">Racha actual</span>
          <strong class="kpi-val">{filteredStats.currentStreak} d</strong>
        </div>
        <div class="kpi">
          <span class="kpi-label">Mejor racha</span>
          <strong class="kpi-val">{filteredStats.bestStreak} d</strong>
        </div>
        <div class="kpi">
          <span class="kpi-label">Días activos</span>
          <strong class="kpi-val">{filteredStats.activeDays}</strong>
        </div>
        <div class="kpi">
          <span class="kpi-label">Sesiones registradas</span>
          <strong class="kpi-val">{filteredStats.totalCount}</strong>
        </div>
        {#if filter !== 'agy' && filteredStats.codexTokens > 0}
          <div class="kpi">
            <span class="kpi-label">Tokens Codex (6m)</span>
            <strong class="kpi-val">{formatTokens(filteredStats.codexTokens)}</strong>
          </div>
        {/if}
      </div>

      <div class="heatmap-panel">
        <div class="heatmap-scroll">
          <div class="heatmap-grid-wrap">
            <div class="month-row">
              <span class="day-axis-spacer"></span>
              {#each monthLabels as label, idx (idx)}
                <span class="month-label">{label}</span>
              {/each}
            </div>

            <div class="grid-body">
              <div class="day-axis" aria-hidden="true">
                <span>L</span>
                <span></span>
                <span>X</span>
                <span></span>
                <span>V</span>
                <span></span>
                <span></span>
              </div>

              <div class="weeks-row" role="grid" aria-label="Mapa de calor diario">
                {#each weekColumns as col, wIdx (wIdx)}
                  <div class="week-col" role="row">
                    {#each col as day, dIdx (day ? day.date : `empty-${wIdx}-${dIdx}`)}
                      {#if day}
                        <button
                          type="button"
                          class={['heat-cell', { selected: selectedDay?.date === day.date }]}
                          style:background={dayCellColor(day)}
                          title={cellTooltip(day)}
                          aria-label={cellTooltip(day)}
                          aria-pressed={selectedDay?.date === day.date}
                          onclick={() => (selectedDate = day.date)}
                        ></button>
                      {:else}
                        <span class="heat-cell placeholder" aria-hidden="true"></span>
                      {/if}
                    {/each}
                  </div>
                {/each}
              </div>
            </div>
          </div>
        </div>

        <div class="heatmap-legend">
          <span class="range-text">{data.start_date} — {data.end_date}</span>
          <div class="legend-scale" aria-hidden="true">
            <span>Menos</span>
            {#each [0, 1, 2, 3, 4] as lvl (lvl)}
              <i class="legend-swatch" style:background={cellColor(lvl as 0 | 1 | 2 | 3 | 4)}></i>
            {/each}
            <span>Más</span>
          </div>
        </div>
      </div>

      {#if selectedDay}
        <div class="day-detail">
          <header class="detail-head">
            <div>
              <h2>{formatDateHuman(selectedDay.date)}</h2>
              <span class="detail-sub">
                {#if selectedItems.length === 0}
                  Sin actividad registrada para este filtro
                {:else}
                  {selectedItems.length}
                  {selectedItems.length === 1 ? 'registro' : 'registros'}
                  {#if selectedDay.codex_tokens > 0 && filter !== 'agy'}
                    · {formatTokens(selectedDay.codex_tokens)} tokens Codex
                  {/if}
                {/if}
              </span>
            </div>
            <code class="detail-date-code">{selectedDay.date}</code>
          </header>

          {#if selectedItems.length > 0}
            <div class="items-list">
              {#each selectedItems as item (item.id)}
                <div class="activity-row">
                  <span class="row-time">{item.time}</span>
                  <span class={['agent-pill', item.agent]}>
                    {item.agent === 'dual' ? 'Dual' : item.agent}
                  </span>
                  <div class="row-body">
                    <strong class="row-title">{item.title}</strong>
                    {#if item.subtitle}
                      <span class="row-sub">{item.subtitle}</span>
                    {/if}
                  </div>
                  {#if item.tokens}
                    <span class="row-tokens">{formatTokens(item.tokens)} tok</span>
                  {/if}
                </div>
              {/each}
            </div>
          {/if}
        </div>
      {/if}
    {/if}
  </div>
</section>

<style>
  .activity-view {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    padding: 28px 32px;
    background: var(--bg);
    user-select: text;
  }

  .activity-inner {
    max-width: 960px;
    display: flex;
    flex-direction: column;
    gap: 22px;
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
  .detail-date-code {
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--surface-hover);
    color: var(--text-secondary);
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .filter-seg {
    display: inline-flex;
    gap: 2px;
    padding: 3px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
  }

  .seg-btn {
    height: 24px;
    padding: 0 9px;
    border-radius: 4px;
    font-size: 12px;
    color: var(--text-secondary);
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .seg-btn:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .seg-btn.active {
    background: var(--primary);
    color: var(--on-primary);
    font-weight: 600;
  }

  .seg-btn.codex.active {
    background: var(--tertiary);
    color: var(--on-tertiary);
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

  .kpi-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 16px 32px;
    padding: 2px 0;
  }

  .kpi {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .kpi-label {
    font-size: 11px;
    color: var(--muted);
  }

  .kpi-val {
    font-family: var(--font-mono);
    font-size: 18px;
    font-weight: 600;
    color: var(--text);
  }

  .heatmap-panel {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 18px 20px;
    border-radius: var(--radius-lg);
    border: 1px solid var(--border);
    background: var(--surface);
  }

  .heatmap-scroll {
    overflow-x: auto;
    padding-bottom: 4px;
  }

  .heatmap-grid-wrap {
    display: inline-flex;
    flex-direction: column;
    gap: 6px;
  }

  .month-row {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .day-axis-spacer {
    width: 18px;
    flex-shrink: 0;
  }

  .month-label {
    width: 15px;
    font-size: 10.5px;
    color: var(--muted);
    white-space: nowrap;
    overflow: visible;
  }

  .grid-body {
    display: flex;
    align-items: flex-start;
    gap: 4px;
  }

  .day-axis {
    width: 18px;
    display: grid;
    grid-template-rows: repeat(7, 15px);
    gap: 4px;
    font-size: 10px;
    color: var(--muted);
    line-height: 15px;
    flex-shrink: 0;
  }

  .weeks-row {
    display: flex;
    gap: 4px;
  }

  .week-col {
    display: grid;
    grid-template-rows: repeat(7, 15px);
    gap: 4px;
  }

  .heat-cell {
    width: 15px;
    height: 15px;
    border-radius: 3.5px;
    border: 1px solid transparent;
    padding: 0;
    transition: transform var(--transition-fast), border-color var(--transition-fast);
  }

  .heat-cell:hover {
    transform: scale(1.14);
    border-color: var(--border-strong);
  }

  .heat-cell.selected {
    border-color: var(--text);
    box-shadow: 0 0 0 1px var(--bg);
  }

  .heat-cell.placeholder {
    background: transparent;
    pointer-events: none;
  }

  .heatmap-legend {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 11px;
    color: var(--muted);
  }

  .range-text {
    font-family: var(--font-mono);
  }

  .legend-scale {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .legend-swatch {
    width: 11px;
    height: 11px;
    border-radius: 2.5px;
    display: inline-block;
  }

  .day-detail {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding-top: 18px;
    border-top: 1px solid var(--border);
  }

  .detail-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .detail-head h2 {
    margin: 0 0 3px;
    font-size: 14.5px;
    font-weight: 600;
    color: var(--text);
    text-transform: capitalize;
  }

  .detail-sub {
    font-size: 12px;
    color: var(--text-secondary);
  }

  .items-list {
    display: flex;
    flex-direction: column;
    border-top: 1px solid var(--border);
  }

  .activity-row {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 4px;
    border-bottom: 1px solid var(--border);
  }

  .row-time {
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--muted);
    width: 42px;
    flex-shrink: 0;
  }

  .agent-pill {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 48px;
    height: 20px;
    padding: 0 7px;
    border-radius: 999px;
    font-size: 11px;
    font-weight: 600;
    flex-shrink: 0;
    background: var(--surface-hover);
    color: var(--text-secondary);
  }

  .agent-pill.agy {
    background: var(--primary-soft);
    color: var(--primary);
  }

  .agent-pill.codex {
    background: var(--tertiary-soft);
    color: var(--tertiary);
  }

  .agent-pill.dual {
    background: var(--surface-active);
    color: var(--text);
    border: 1px solid var(--border-strong);
  }

  .row-body {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .row-title {
    font-size: 12.5px;
    font-weight: 500;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .row-sub {
    font-size: 11.5px;
    color: var(--muted);
  }

  .row-tokens {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--text-secondary);
    padding: 2px 7px;
    border-radius: 4px;
    background: var(--surface);
    border: 1px solid var(--border);
    flex-shrink: 0;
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
</style>
