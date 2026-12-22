<script lang="ts">
  import { hexWithHash } from '../lib/caelestia';
  import { PERMISSION_OPTIONS, type CaelestiaScheme, type PermissionMode } from '../lib/types';

  interface Props {
    scheme: CaelestiaScheme;
    windowOpacity: number;
    caelestiaSync: boolean;
    terminalFontSize: number;
    defaultDirector: 'agy' | 'codex';
    defaultPermission: PermissionMode;
    maxHops: number;
    onOpacityChange: (value: number) => void;
    onCaelestiaSyncChange: (enabled: boolean) => void;
    onFontSizeChange: (size: number) => void;
    onDirectorChange: (director: 'agy' | 'codex') => void;
    onPermissionChange: (permission: PermissionMode) => void;
    onMaxHopsChange: (hops: number) => void;
  }

  let {
    scheme,
    windowOpacity,
    caelestiaSync,
    terminalFontSize,
    defaultDirector,
    defaultPermission,
    maxHops,
    onOpacityChange,
    onCaelestiaSyncChange,
    onFontSizeChange,
    onDirectorChange,
    onPermissionChange,
    onMaxHopsChange,
  }: Props = $props();

  let opacityPercent = $derived(Math.round(windowOpacity * 100));

  const swatchKeys = [
    { key: 'primary', label: 'primary (agy)' },
    { key: 'tertiary', label: 'tertiary (codex)' },
    { key: 'surfaceContainer', label: 'surface' },
    { key: 'onSurface', label: 'text' },
    { key: 'success', label: 'success' },
    { key: 'error', label: 'error' },
  ];
</script>

<section class="settings-view" aria-label="Ajustes">
  <div class="settings-inner">
    <header class="view-header">
      <h1>Ajustes</h1>
      <p>Apariencia en vivo con Caelestia, transparencia sobre Hyprland y valores iniciales.</p>
    </header>

    <div class="section-block">
      <h2>Apariencia y Caelestia</h2>

      <div class="setting-row">
        <div class="setting-copy">
          <strong>Opacidad de ventana</strong>
          <span>Controla el canal alfa sobre el blur de Hyprland (en vivo).</span>
        </div>
        <div class="slider-wrap">
          <input
            type="range"
            min="0.50"
            max="1.00"
            step="0.01"
            value={windowOpacity}
            oninput={(e) => onOpacityChange(parseFloat((e.currentTarget as HTMLInputElement).value))}
          />
          <span class="mono-val">{opacityPercent}%</span>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-copy">
          <strong>Sincronización en vivo con Caelestia</strong>
          <span>Observa <code>~/.local/state/caelestia/scheme.json</code> al cambiar wallpaper o modo claro/oscuro.</span>
        </div>
        <label class="toggle">
          <input
            type="checkbox"
            checked={caelestiaSync}
            onchange={(e) => onCaelestiaSyncChange((e.currentTarget as HTMLInputElement).checked)}
          />
          <span class="toggle-track"></span>
        </label>
      </div>

      <div class="scheme-strip">
        <div class="scheme-meta">
          <span>Esquema activo:</span>
          <code>{scheme.name} · {scheme.mode} · {scheme.variant}</code>
        </div>
        <div class="swatches">
          {#each swatchKeys as item (item.key)}
            <div class="swatch" title={`${item.label}: ${hexWithHash(scheme.colours[item.key], '888888')}`}>
              <span
                class="swatch-dot"
                style:background={hexWithHash(scheme.colours[item.key], '888888')}
              ></span>
              <span>{item.label}</span>
            </div>
          {/each}
        </div>
      </div>
    </div>

    <div class="section-block">
      <h2>Terminales y valores por defecto</h2>

      <div class="setting-row">
        <div class="setting-copy">
          <strong>Tamaño de fuente de terminal</strong>
          <span>JetBrainsMono Nerd Font aplicado en vivo a todas las terminales.</span>
        </div>
        <div class="stepper">
          <button type="button" onclick={() => onFontSizeChange(terminalFontSize - 1)} aria-label="Reducir fuente">−</button>
          <span class="mono-val">{terminalFontSize}px</span>
          <button type="button" onclick={() => onFontSizeChange(terminalFontSize + 1)} aria-label="Aumentar fuente">+</button>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-copy">
          <strong>Director por defecto (pestañas Dual)</strong>
          <span>Agente que asume el liderazgo inicial al abrir una pestaña Dual nueva.</span>
        </div>
        <div class="seg-control">
          <button
            type="button"
            class={['seg-btn', { active: defaultDirector === 'agy' }]}
            onclick={() => onDirectorChange('agy')}
          >
            agy
          </button>
          <button
            type="button"
            class={['seg-btn', { active: defaultDirector === 'codex' }]}
            onclick={() => onDirectorChange('codex')}
          >
            codex
          </button>
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-copy">
          <strong>Permiso inicial de nuevas pestañas</strong>
          <span>Flags aplicados al lanzar <code>agy</code> y <code>codex</code>.</span>
        </div>
        <div class="seg-control">
          {#each PERMISSION_OPTIONS as opt (opt.value)}
            <button
              type="button"
              class={['seg-btn', { active: defaultPermission === opt.value }]}
              onclick={() => onPermissionChange(opt.value)}
            >
              {opt.label}
            </button>
          {/each}
        </div>
      </div>

      <div class="setting-row">
        <div class="setting-copy">
          <strong>Límite anti-bucle (max_hops)</strong>
          <span>Máximo de relevos automáticos <code>agy ↔ codex</code> antes de pausar y pedirte confirmación.</span>
        </div>
        <div class="stepper">
          <button
            type="button"
            onclick={() => onMaxHopsChange(maxHops - 1)}
            aria-label="Reducir límite anti-bucle"
          >
            −
          </button>
          <span class="mono-val">{maxHops}</span>
          <button
            type="button"
            onclick={() => onMaxHopsChange(maxHops + 1)}
            aria-label="Aumentar límite anti-bucle"
          >
            +
          </button>
        </div>
      </div>
    </div>
  </div>
</section>

<style>
  .settings-view {
    flex: 1;
    min-width: 0;
    min-height: 0;
    overflow-y: auto;
    padding: 28px 32px;
    background: var(--bg);
  }

  .settings-inner {
    max-width: 720px;
    display: flex;
    flex-direction: column;
    gap: 28px;
  }

  .view-header h1 {
    margin: 0 0 4px;
    font-size: 18px;
    font-weight: 600;
    color: var(--text);
  }

  .view-header p {
    margin: 0;
    font-size: 12.5px;
    color: var(--text-secondary);
  }

  .section-block {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding-top: 16px;
    border-top: 1px solid var(--border);
  }

  .section-block h2 {
    margin: 0;
    font-size: 12px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--muted);
  }

  .setting-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 20px;
    padding: 4px 0;
  }

  .setting-copy {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .setting-copy strong {
    font-size: 13px;
    font-weight: 550;
    color: var(--text);
  }

  .setting-copy span {
    font-size: 12px;
    color: var(--text-secondary);
  }

  .setting-copy code,
  .scheme-meta code {
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 1px 5px;
    border-radius: 4px;
    background: var(--surface-hover);
  }

  .slider-wrap {
    display: flex;
    align-items: center;
    gap: 10px;
    flex-shrink: 0;
  }

  .slider-wrap input[type='range'] {
    width: 140px;
    accent-color: var(--primary);
  }

  .mono-val {
    font-family: var(--font-mono);
    font-size: 12px;
    min-width: 38px;
    text-align: right;
    color: var(--text-secondary);
  }

  .toggle {
    position: relative;
    display: inline-flex;
    align-items: center;
    cursor: pointer;
  }

  .toggle input {
    position: absolute;
    opacity: 0;
    width: 0;
    height: 0;
  }

  .toggle-track {
    width: 36px;
    height: 20px;
    border-radius: 999px;
    background: var(--border-strong);
    position: relative;
    transition: background var(--transition-fast);
  }

  .toggle-track::after {
    content: '';
    position: absolute;
    top: 3px;
    left: 3px;
    width: 14px;
    height: 14px;
    border-radius: 999px;
    background: var(--bg);
    transition: transform var(--transition-fast);
  }

  .toggle input:checked + .toggle-track {
    background: var(--primary);
  }

  .toggle input:checked + .toggle-track::after {
    transform: translateX(16px);
    background: var(--on-primary);
  }

  .scheme-strip {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 10px 12px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border);
    background: var(--surface);
  }

  .scheme-meta {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .swatches {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 16px;
  }

  .swatch {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11.5px;
    color: var(--text-secondary);
  }

  .swatch-dot {
    width: 11px;
    height: 11px;
    border-radius: 999px;
    border: 1px solid var(--border-strong);
  }

  .stepper {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    padding: 2px 4px;
    background: var(--surface);
  }

  .stepper button {
    width: 24px;
    height: 24px;
    border-radius: 4px;
    color: var(--text);
  }

  .stepper button:hover {
    background: var(--surface-hover);
  }

  .seg-control {
    display: inline-flex;
    gap: 3px;
    padding: 3px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    flex-shrink: 0;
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
</style>
