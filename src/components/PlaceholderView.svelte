<script lang="ts">
  interface Props {
    section: 'quotas' | 'activity' | 'history';
    onBackToWork: () => void;
  }

  let { section, onBackToWork }: Props = $props();
</script>

<section class="placeholder-view" aria-label={section}>
  <div class="inner">
    {#if section === 'quotas'}
      <header class="head">
        <span class="phase-tag">Fase 3</span>
        <h1>Cuotas y Tokens</h1>
        <p>
          Lectura local en vivo desde <code>agy usage --json</code> y
          <code>~/.codex/sessions/YYYY/MM/DD/rollout-*.jsonl</code>, con anillos minimalistas en los
          acentos reales de Caelestia (<code>primary</code> para agy, <code>tertiary</code> para codex).
        </p>
      </header>

      <div class="rings-preview" aria-hidden="true">
        <div class="ring-item">
          <svg viewBox="0 0 88 88" width="84" height="84">
            <circle cx="44" cy="44" r="35" fill="none" stroke="var(--border)" stroke-width="5" />
            <circle
              cx="44"
              cy="44"
              r="35"
              fill="none"
              stroke="var(--primary)"
              stroke-width="5"
              stroke-linecap="round"
              stroke-dasharray="150 220"
              transform="rotate(-90 44 44)"
              opacity="0.45"
            />
          </svg>
          <span class="ring-label">agy · ventana 5h / semanal</span>
        </div>

        <div class="ring-item">
          <svg viewBox="0 0 88 88" width="84" height="84">
            <circle cx="44" cy="44" r="35" fill="none" stroke="var(--border)" stroke-width="5" />
            <circle
              cx="44"
              cy="44"
              r="35"
              fill="none"
              stroke="var(--tertiary)"
              stroke-width="5"
              stroke-linecap="round"
              stroke-dasharray="120 220"
              transform="rotate(-90 44 44)"
              opacity="0.45"
            />
          </svg>
          <span class="ring-label">codex · ventana 5h / semanal</span>
        </div>
      </div>
    {:else if section === 'activity'}
      <header class="head">
        <span class="phase-tag">Fase 3</span>
        <h1>Mapa de calor de actividad</h1>
        <p>
          Cuadrícula diaria estilo GitHub con 5 niveles de intensidad derivados automáticamente del
          color <code>primary</code> de Caelestia, filtro <code>Todo / agy / codex</code> y racha actual.
        </p>
      </header>

      <div class="heat-scale" aria-label="Escala de 5 niveles adaptada a Caelestia">
        <span class="scale-label">Menos</span>
        <span class="cell l0"></span>
        <span class="cell l1"></span>
        <span class="cell l2"></span>
        <span class="cell l3"></span>
        <span class="cell l4"></span>
        <span class="scale-label">Más</span>
      </div>
    {:else}
      <header class="head">
        <span class="phase-tag">Fase 2</span>
        <h1>Historial cronológico</h1>
        <p>
          Trazas estructuradas guardadas fuera de Git y fuera de Obsidian en
          <code>~/.local/share/relay/sessions/&lt;proyecto&gt;/</code> (<code>.jsonl</code> + <code>.log</code>),
          con exportación manual en un clic hacia <code>MyVault/03_Conversaciones/</code>.
        </p>
      </header>
    {/if}

    <div>
      <button type="button" class="back-btn" onclick={onBackToWork}>
        ← Volver a Trabajo
      </button>
    </div>
  </div>
</section>

<style>
  .placeholder-view {
    flex: 1;
    min-width: 0;
    min-height: 0;
    padding: 32px;
    overflow-y: auto;
    background: var(--bg);
  }

  .inner {
    max-width: 620px;
    display: flex;
    flex-direction: column;
    gap: 24px;
  }

  .phase-tag {
    display: inline-block;
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--primary-soft);
    color: var(--primary);
    margin-bottom: 8px;
  }

  .head h1 {
    margin: 0 0 6px;
    font-size: 18px;
    font-weight: 600;
    color: var(--text);
  }

  .head p {
    margin: 0;
    font-size: 13px;
    line-height: 1.55;
    color: var(--text-secondary);
  }

  .head code {
    font-family: var(--font-mono);
    font-size: 11.5px;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--surface-hover);
  }

  .rings-preview {
    display: flex;
    gap: 32px;
    padding: 16px 0;
    border-top: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
  }

  .ring-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }

  .ring-label {
    font-family: var(--font-mono);
    font-size: 11.5px;
    color: var(--text-secondary);
  }

  .heat-scale {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 14px 0;
    border-top: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
  }

  .scale-label {
    font-size: 11.5px;
    color: var(--muted);
  }

  .cell {
    width: 14px;
    height: 14px;
    border-radius: 3px;
    border: 1px solid var(--border);
  }

  .cell.l0 {
    background: var(--surface-hover);
  }
  .cell.l1 {
    background: rgba(var(--rgb-primary), 0.22);
  }
  .cell.l2 {
    background: rgba(var(--rgb-primary), 0.45);
  }
  .cell.l3 {
    background: rgba(var(--rgb-primary), 0.72);
  }
  .cell.l4 {
    background: var(--primary);
  }

  .back-btn {
    height: 30px;
    padding: 0 12px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    font-size: 12.5px;
    color: var(--text);
    transition: background var(--transition-fast);
  }

  .back-btn:hover {
    background: var(--surface-hover);
  }
</style>
