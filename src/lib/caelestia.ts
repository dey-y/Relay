import type { ITheme } from '@xterm/xterm';
import type { CaelestiaScheme } from './types';

export const FALLBACK_SCHEME: CaelestiaScheme = {
  name: 'fallback',
  flavour: 'default',
  mode: 'dark',
  variant: 'content',
  colours: {
    background: '1b1c1f',
    onBackground: 'e3e2e6',
    surface: '1b1c1f',
    surfaceContainerLowest: '141518',
    surfaceContainerLow: '1f2024',
    surfaceContainer: '24262b',
    surfaceContainerHigh: '2b2d33',
    surfaceContainerHighest: '34363d',
    onSurface: 'e3e2e6',
    onSurfaceVariant: 'a8acb4',
    outline: '727780',
    outlineVariant: '3f424a',
    primary: '8fb3d4',
    primaryDim: '7a9ebf',
    onPrimary: '132230',
    primaryContainer: '2c455b',
    onPrimaryContainer: 'd4e7f9',
    tertiary: 'c3a6cb',
    tertiaryDim: 'ae91b6',
    onTertiary: '29172e',
    tertiaryContainer: '45324b',
    onTertiaryContainer: 'eedbf3',
    error: 'e57373',
    onError: '3a0b0b',
    success: '7fb28c',
    onSuccess: '0d2414',
    base: '1b1c1f',
    mantle: '16171a',
    crust: '111215',
    text: 'e3e2e6',
    subtext1: 'b8bcc4',
    subtext0: '8c9099',
    term0: '2b2d33',
    term1: 'e06c75',
    term2: '8fb88a',
    term3: 'd6b676',
    term4: '7da6d1',
    term5: 'b895c6',
    term6: '73b3b8',
    term7: 'd5d7dd',
    term8: '565a64',
    term9: 'ef868e',
    term10: 'a5cc9f',
    term11: 'e5c98f',
    term12: '97bce3',
    term13: 'cbaad8',
    term14: '8dc8cd',
    term15: 'f0f1f5',
  },
};

function cleanHex(raw: string | undefined, fallback: string): string {
  const val = (raw ?? fallback).replace(/^#/, '').trim();
  return /^[0-9a-fA-F]{6}$/.test(val) ? val : fallback;
}

export function hexWithHash(raw: string | undefined, fallback: string): string {
  return `#${cleanHex(raw, fallback)}`;
}

export function hexToRgbTriplet(raw: string | undefined, fallback: string): string {
  const hex = cleanHex(raw, fallback);
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  return `${r}, ${g}, ${b}`;
}

export function applyCaelestiaTheme(scheme: CaelestiaScheme, windowOpacity: number): void {
  const root = document.documentElement;
  const c = scheme.colours;
  const isLight = scheme.mode === 'light';

  const base = cleanHex(c.base ?? c.background, isLight ? 'faf9fa' : '1b1c1f');
  const mantle = cleanHex(c.mantle ?? c.surfaceContainerLow, isLight ? 'f2f0f1' : '16171a');
  const crust = cleanHex(c.crust ?? c.surfaceContainer, isLight ? 'edebeb' : '111215');
  const surfaceLow = cleanHex(c.surfaceContainerLow ?? c.surface, isLight ? 'f5f3f4' : '1f2024');
  const surface = cleanHex(c.surfaceContainer ?? c.surface, isLight ? 'efedef' : '24262b');
  const surfaceHigh = cleanHex(c.surfaceContainerHigh ?? c.surfaceVariant, isLight ? 'e9e8e9' : '2b2d33');
  const onSurface = cleanHex(c.onSurface ?? c.text, isLight ? '1b1c1d' : 'e3e2e6');
  const onSurfaceVariant = cleanHex(c.onSurfaceVariant ?? c.subtext1, isLight ? '43474c' : 'a8acb4');
  const outline = cleanHex(c.outline ?? c.subtext0, isLight ? '73777c' : '727780');
  const outlineVariant = cleanHex(c.outlineVariant ?? c.surface1, isLight ? 'c3c7cc' : '3f424a');

  const primary = cleanHex(c.primary, isLight ? '4a6173' : '8fb3d4');
  const onPrimary = cleanHex(c.onPrimary, isLight ? 'ffffff' : '132230');
  const primaryContainer = cleanHex(c.primaryContainer, isLight ? '8ca4b8' : '2c455b');
  const onPrimaryContainer = cleanHex(c.onPrimaryContainer, isLight ? '233a4b' : 'd4e7f9');

  const tertiary = cleanHex(c.tertiary, isLight ? '6c5771' : 'c3a6cb');
  const onTertiary = cleanHex(c.onTertiary, isLight ? 'ffffff' : '29172e');
  const tertiaryContainer = cleanHex(c.tertiaryContainer, isLight ? 'b199b6' : '45324b');
  const onTertiaryContainer = cleanHex(c.onTertiaryContainer, isLight ? '433149' : 'eedbf3');

  const error = cleanHex(c.error, isLight ? 'ba1a1a' : 'e57373');
  const onError = cleanHex(c.onError, isLight ? 'ffffff' : '3a0b0b');
  const success = cleanHex(c.success, isLight ? '4f6354' : '7fb28c');

  const clampedOpacity = Math.min(1, Math.max(0.45, windowOpacity));

  root.dataset.themeMode = isLight ? 'light' : 'dark';
  root.style.setProperty('--window-opacity', clampedOpacity.toFixed(2));

  root.style.setProperty('--rgb-base', hexToRgbTriplet(base, base));
  root.style.setProperty('--rgb-mantle', hexToRgbTriplet(mantle, mantle));
  root.style.setProperty('--rgb-crust', hexToRgbTriplet(crust, crust));
  root.style.setProperty('--rgb-surface-low', hexToRgbTriplet(surfaceLow, surfaceLow));
  root.style.setProperty('--rgb-surface', hexToRgbTriplet(surface, surface));
  root.style.setProperty('--rgb-surface-high', hexToRgbTriplet(surfaceHigh, surfaceHigh));
  root.style.setProperty('--rgb-text', hexToRgbTriplet(onSurface, onSurface));
  root.style.setProperty('--rgb-outline', hexToRgbTriplet(outline, outline));
  root.style.setProperty('--rgb-outline-variant', hexToRgbTriplet(outlineVariant, outlineVariant));
  root.style.setProperty('--rgb-primary', hexToRgbTriplet(primary, primary));
  root.style.setProperty('--rgb-tertiary', hexToRgbTriplet(tertiary, tertiary));
  root.style.setProperty('--rgb-error', hexToRgbTriplet(error, error));
  root.style.setProperty('--rgb-success', hexToRgbTriplet(success, success));

  // Solid UI chrome; only terminal surfaces (`--bg-terminal`) carry Hyprland transparency
  root.style.setProperty('--bg', `#${base}`);
  root.style.setProperty('--bg-terminal', `rgba(${hexToRgbTriplet(base, base)}, ${clampedOpacity.toFixed(2)})`);
  root.style.setProperty('--bg-rail', `#${mantle}`);
  root.style.setProperty('--bg-topbar', `#${mantle}`);
  root.style.setProperty('--surface', `#${surfaceLow}`);
  root.style.setProperty('--surface-elevated', `#${surface}`);
  root.style.setProperty('--surface-high', `#${surfaceHigh}`);
  root.style.setProperty('--surface-hover', `rgba(${hexToRgbTriplet(onSurface, onSurface)}, ${isLight ? '0.055' : '0.065'})`);
  root.style.setProperty('--surface-active', `rgba(${hexToRgbTriplet(primary, primary)}, ${isLight ? '0.13' : '0.18'})`);

  root.style.setProperty('--border', `rgba(${hexToRgbTriplet(outline, outline)}, ${isLight ? '0.24' : '0.28'})`);
  root.style.setProperty('--border-strong', `rgba(${hexToRgbTriplet(outline, outline)}, ${isLight ? '0.42' : '0.48'})`);

  root.style.setProperty('--text', `#${onSurface}`);
  root.style.setProperty('--text-secondary', `#${onSurfaceVariant}`);
  root.style.setProperty('--muted', `#${outline}`);

  root.style.setProperty('--primary', `#${primary}`);
  root.style.setProperty('--on-primary', `#${onPrimary}`);
  root.style.setProperty('--primary-container', `#${primaryContainer}`);
  root.style.setProperty('--on-primary-container', `#${onPrimaryContainer}`);
  root.style.setProperty('--primary-soft', `rgba(${hexToRgbTriplet(primary, primary)}, ${isLight ? '0.14' : '0.20'})`);

  root.style.setProperty('--tertiary', `#${tertiary}`);
  root.style.setProperty('--on-tertiary', `#${onTertiary}`);
  root.style.setProperty('--tertiary-container', `#${tertiaryContainer}`);
  root.style.setProperty('--on-tertiary-container', `#${onTertiaryContainer}`);
  root.style.setProperty('--tertiary-soft', `rgba(${hexToRgbTriplet(tertiary, tertiary)}, ${isLight ? '0.14' : '0.20'})`);

  root.style.setProperty('--error', `#${error}`);
  root.style.setProperty('--on-error', `#${onError}`);
  root.style.setProperty('--error-soft', `rgba(${hexToRgbTriplet(error, error)}, ${isLight ? '0.12' : '0.18'})`);

  root.style.setProperty('--success', `#${success}`);
  root.style.setProperty('--success-soft', `rgba(${hexToRgbTriplet(success, success)}, ${isLight ? '0.14' : '0.20'})`);

  // Heatmap 5-level scale derived dynamically from Caelestia primary (agy/all) and tertiary (codex)
  const primaryRgb = hexToRgbTriplet(primary, primary);
  const tertiaryRgb = hexToRgbTriplet(tertiary, tertiary);
  const outlineRgb = hexToRgbTriplet(outline, outline);
  root.style.setProperty('--heat-0', `rgba(${outlineRgb}, ${isLight ? '0.14' : '0.16'})`);
  root.style.setProperty('--heat-1', `rgba(${primaryRgb}, ${isLight ? '0.24' : '0.26'})`);
  root.style.setProperty('--heat-2', `rgba(${primaryRgb}, ${isLight ? '0.46' : '0.48'})`);
  root.style.setProperty('--heat-3', `rgba(${primaryRgb}, ${isLight ? '0.72' : '0.74'})`);
  root.style.setProperty('--heat-4', `rgba(${primaryRgb}, ${isLight ? '0.96' : '0.98'})`);

  root.style.setProperty('--heat-codex-1', `rgba(${tertiaryRgb}, ${isLight ? '0.24' : '0.26'})`);
  root.style.setProperty('--heat-codex-2', `rgba(${tertiaryRgb}, ${isLight ? '0.46' : '0.48'})`);
  root.style.setProperty('--heat-codex-3', `rgba(${tertiaryRgb}, ${isLight ? '0.72' : '0.74'})`);
  root.style.setProperty('--heat-codex-4', `rgba(${tertiaryRgb}, ${isLight ? '0.96' : '0.98'})`);
}

export function buildXtermTheme(scheme: CaelestiaScheme): ITheme {
  const c = scheme.colours;
  const isLight = scheme.mode === 'light';
  const baseRgb = hexToRgbTriplet(c.base ?? c.background, isLight ? 'faf9fa' : '1b1c1f');
  const primaryRgb = hexToRgbTriplet(c.primary, isLight ? '4a6173' : '8fb3d4');

  return {
    // Keep alpha=0 for real Hyprland transparency, while preserving Caelestia's RGB
    // channels so xterm.js answers OSC 11 queries with the real light/dark background.
    background: `rgba(${baseRgb}, 0)`,
    foreground: hexWithHash(c.onSurface ?? c.text, isLight ? '1b1c1d' : 'e3e2e6'),
    cursor: hexWithHash(c.primary, isLight ? '4a6173' : '8fb3d4'),
    cursorAccent: hexWithHash(c.onPrimary, isLight ? 'ffffff' : '132230'),
    selectionBackground: `rgba(${primaryRgb}, ${isLight ? '0.24' : '0.32'})`,
    black: hexWithHash(c.term0, isLight ? '9a9b9b' : '2b2d33'),
    red: hexWithHash(c.term1, 'd14d41'),
    green: hexWithHash(c.term2, '4f8a5b'),
    yellow: hexWithHash(c.term3, 'b58900'),
    blue: hexWithHash(c.term4, '4a6173'),
    magenta: hexWithHash(c.term5, '6c5771'),
    cyan: hexWithHash(c.term6, '3588af'),
    white: hexWithHash(c.term7, isLight ? '202225' : 'd5d7dd'),
    brightBlack: hexWithHash(c.term8, isLight ? '5a5d62' : '565a64'),
    brightRed: hexWithHash(c.term9, 'e57373'),
    brightGreen: hexWithHash(c.term10, '7fb28c'),
    brightYellow: hexWithHash(c.term11, 'd6b676'),
    brightBlue: hexWithHash(c.term12, '6b92b2'),
    brightMagenta: hexWithHash(c.term13, '9a7cce'),
    brightCyan: hexWithHash(c.term14, '5ba9d1'),
    brightWhite: hexWithHash(c.term15, isLight ? '1b1c1d' : 'f0f1f5'),
  };
}
