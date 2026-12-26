import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { open } from '@tauri-apps/plugin-dialog';
import { FALLBACK_SCHEME } from './caelestia';
import type {
  ActivityHeatmapData,
  AgentDefaults,
  AgentKind,
  AgentStreamEvent,
  BusMessage,
  CaelestiaScheme,
  CompletionResponse,
  GitDiffSummary,
  ImageAttachment,
  LiveCommandPayload,
  LoadedConfig,
  McpBusEvent,
  PermissionMode,
  PlanProposal,
  QuotasSnapshot,
  RelayConfig,
  RelayProjectSummary,
  RelaySessionSnapshot,
  SessionSummary,
  SpawnedPty,
  WorktreeComparison,
  WorktreeSession,
} from './types';

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function getInitialCwd(): Promise<string> {
  if (!isTauriRuntime()) {
    return '~/Workspace/Proyectos/relay';
  }
  return invoke<string>('get_initial_cwd');
}

export async function getCaelestiaScheme(): Promise<CaelestiaScheme> {
  if (!isTauriRuntime()) {
    return FALLBACK_SCHEME;
  }
  return invoke<CaelestiaScheme>('get_caelestia_scheme');
}

export async function onCaelestiaSchemeChanged(
  handler: (scheme: CaelestiaScheme) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) {
    return () => {};
  }
  return listen<CaelestiaScheme>('caelestia:scheme-changed', (event) => {
    handler(event.payload);
  });
}

export async function spawnPty(params: {
  kind: AgentKind;
  permission: PermissionMode;
  cwd?: string;
  cols: number;
  rows: number;
}): Promise<SpawnedPty> {
  if (!isTauriRuntime()) {
    return {
      pty_id: `mock-${params.kind}-${Math.random().toString(36).slice(2, 8)}`,
      cwd: params.cwd ?? '~/Workspace/Proyectos/relay',
      display_cwd: 'relay/',
    };
  }
  return invoke<SpawnedPty>('spawn_pty', {
    kind: params.kind,
    permission: params.permission,
    cwd: params.cwd ?? null,
    cols: params.cols,
    rows: params.rows,
  });
}

export async function writePty(ptyId: string, data: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke('write_pty', { ptyId, data });
}

export async function sendPrompt(ptyId: string, prompt: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke('send_prompt', { ptyId, prompt });
}

export async function resizePty(ptyId: string, cols: number, rows: number): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke('resize_pty', { ptyId, cols, rows });
}

export async function killPty(ptyId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke('kill_pty', { ptyId });
}

export async function completeInput(
  kind: AgentKind,
  cwd: string,
  input: string,
): Promise<CompletionResponse> {
  if (!isTauriRuntime()) {
    return { replacement_start: 0, items: [] };
  }
  return invoke<CompletionResponse>('complete_input', { kind, cwd, input });
}

export async function getAgentDefaults(): Promise<AgentDefaults> {
  if (!isTauriRuntime()) {
    return {
      agy_model: 'gemini-4-neon-medium',
      agy_model_label: 'Gemini Neon',
      agy_effort: 'medium',
      agy_models: [
        { id: 'gemini-4-neon-low', label: 'Gemini Neon', effort: 'low' },
        { id: 'gemini-4-neon-medium', label: 'Gemini Neon', effort: 'medium' },
        { id: 'gemini-4-neon-high', label: 'Gemini Neon', effort: 'high' },
      ],
      codex_model: 'gpt-5.6-luna',
      codex_effort: 'medium',
      codex_models: [{ id: 'gpt-5.6-luna', label: 'gpt-5.6-luna', effort: null }],
    };
  }
  return invoke<AgentDefaults>('get_agent_defaults');
}

export async function runAgentTurn(params: {
  tabId: string;
  slotId: string;
  kind: AgentKind;
  permission: PermissionMode;
  cwd: string;
  sessionId: string | null;
  model: string | null;
  effort: string | null;
  attachMcp: boolean;
  prompt: string;
  images?: string[];
}): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke('run_agent_turn', {
    tabId: params.tabId,
    slotId: params.slotId,
    kind: params.kind,
    permission: params.permission,
    cwd: params.cwd,
    sessionId: params.sessionId,
    model: params.model,
    effort: params.effort,
    attachMcp: params.attachMcp,
    prompt: params.prompt,
    images: params.images && params.images.length > 0 ? params.images : null,
  });
}

export async function saveAttachmentBytes(params: {
  name?: string;
  mime?: string;
  bytesBase64: string;
}): Promise<ImageAttachment> {
  if (!isTauriRuntime()) {
    const id = `att-mock-${Date.now().toString(36)}`;
    const mime = params.mime || 'image/png';
    return {
      id,
      name: params.name || 'captura.png',
      path: `/tmp/${id}.png`,
      mime,
      size_bytes: Math.floor((params.bytesBase64.length * 3) / 4),
      data_url: params.bytesBase64.startsWith('data:')
        ? params.bytesBase64
        : `data:${mime};base64,${params.bytesBase64}`,
    };
  }
  return invoke<ImageAttachment>('save_attachment_bytes', {
    name: params.name ?? null,
    mime: params.mime ?? null,
    bytesBase64: params.bytesBase64,
  });
}

export async function importAttachmentFile(sourcePath: string): Promise<ImageAttachment> {
  if (!isTauriRuntime()) {
    throw new Error('Importar archivos locales requiere Relay nativo');
  }
  return invoke<ImageAttachment>('import_attachment_file', { sourcePath });
}

export async function readClipboardImage(): Promise<ImageAttachment | null> {
  if (!isTauriRuntime()) return null;
  return invoke<ImageAttachment | null>('read_clipboard_image');
}

export async function readClipboardText(): Promise<string> {
  if (isTauriRuntime()) {
    try {
      const text = await invoke<string>('read_clipboard_text');
      if (text) return text;
    } catch {
      // fallback to browser clipboard
    }
  }
  try {
    return await navigator.clipboard.readText();
  } catch {
    return '';
  }
}

export async function writeClipboardText(text: string): Promise<void> {
  if (!text) return;
  if (isTauriRuntime()) {
    try {
      await invoke<void>('write_clipboard_text', { text });
      return;
    } catch {
      // fallback to browser clipboard
    }
  }
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // ignore clipboard errors
  }
}

export async function readAttachmentDataUrl(path: string): Promise<string> {
  if (!isTauriRuntime()) return '';
  return invoke<string>('read_attachment_data_url', { path });
}

export async function pickImageFiles(): Promise<string[]> {
  if (!isTauriRuntime()) return [];
  const selected = await open({
    directory: false,
    multiple: true,
    title: 'Adjuntar imágenes o capturas',
    filters: [
      {
        name: 'Imágenes',
        extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'heic', 'heif'],
      },
    ],
  });
  if (!selected) return [];
  return Array.isArray(selected) ? selected : [selected];
}

export async function onWindowDragDrop(
  handler: (event: { type: 'enter' | 'over' | 'drop' | 'leave'; paths?: string[] }) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return getCurrentWindow().onDragDropEvent((event) => {
    const payload = event.payload;
    if (payload.type === 'enter') {
      handler({ type: 'enter', paths: payload.paths });
    } else if (payload.type === 'over') {
      handler({ type: 'over' });
    } else if (payload.type === 'drop') {
      handler({ type: 'drop', paths: payload.paths });
    } else {
      handler({ type: 'leave' });
    }
  });
}

export async function mcpResetTab(tabId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke('mcp_reset_tab', { tabId });
}

export async function mcpSeedPlan(plan: PlanProposal): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke('mcp_seed_plan', { plan });
}

export async function mcpPostMastermind(
  tabId: string,
  to: string,
  msgType: string,
  body: string,
): Promise<BusMessage | null> {
  if (!isTauriRuntime()) return null;
  return invoke<BusMessage>('mcp_post_mastermind', { tabId, to, msgType, body });
}

export async function onMcpEvent(handler: (event: McpBusEvent) => void): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<McpBusEvent>('mcp:event', (e) => handler(e.payload));
}

export async function logSessionEvent(params: {
  tabId: string;
  workspace: string;
  kind: string;
  actor: string;
  summary: string;
  details?: string;
}): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke('log_session_event', {
    tabId: params.tabId,
    workspace: params.workspace,
    kind: params.kind,
    actor: params.actor,
    summary: params.summary,
    details: params.details ?? null,
  });
}

export async function listHistorySessions(): Promise<SessionSummary[]> {
  if (!isTauriRuntime()) return [];
  return invoke<SessionSummary[]>('list_history_sessions');
}

export async function readHistorySession(logPath: string): Promise<string> {
  if (!isTauriRuntime()) return '';
  return invoke<string>('read_history_session', { logPath });
}

export async function exportSessionToVault(logPath: string, topic: string): Promise<string> {
  if (!isTauriRuntime()) return '';
  return invoke<string>('export_session_to_vault', { logPath, topic });
}

export async function deleteHistorySession(logPath: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke<void>('delete_history_session', { logPath });
}

export async function saveRelaySession(session: RelaySessionSnapshot): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke('save_relay_session', { session });
}

export async function listRelayProjects(): Promise<RelayProjectSummary[]> {
  if (!isTauriRuntime()) return [];
  return invoke<RelayProjectSummary[]>('list_relay_projects');
}

export async function loadRelaySession(project: string, sessionId: string): Promise<RelaySessionSnapshot> {
  if (!isTauriRuntime()) throw new Error('Las sesiones persistidas requieren Relay nativo');
  return invoke<RelaySessionSnapshot>('load_relay_session', { project, sessionId });
}

export async function renameRelaySession(project: string, sessionId: string, title: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke('rename_relay_session', { project, sessionId, title });
}

export async function deleteRelaySession(project: string, sessionId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke('delete_relay_session', { project, sessionId });
}

export async function addPinnedProject(project: { id?: string; name: string; path: string }): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke('add_pinned_project', { project });
}

export async function removePinnedProject(projectId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke('remove_pinned_project', { projectId });
}

export async function loadConfig(): Promise<LoadedConfig> {
  if (!isTauriRuntime()) {
    return {
      path: '~/.config/relay/config.toml',
      existed: false,
      config: {
        window_opacity: 0.82,
        caelestia_sync: true,
        terminal_font_size: 12,
        default_director: 'agy',
        default_permission: 'ask',
        max_hops: 8,
        chat_side: 'right',
        chat_width: 310,
        chat_collapsed: false,
        vault_path: '~/Workspace/MyVault',
      },
    };
  }
  return invoke<LoadedConfig>('load_config');
}

export async function saveConfig(cfg: RelayConfig): Promise<LoadedConfig> {
  if (!isTauriRuntime()) {
    return {
      path: '~/.config/relay/config.toml',
      existed: true,
      config: cfg,
    };
  }
  return invoke<LoadedConfig>('save_config', { cfg });
}

export async function getQuotasSnapshot(): Promise<QuotasSnapshot> {
  if (!isTauriRuntime()) {
    return {
      fetched_epoch: Math.floor(Date.now() / 1000),
      agy: {
        available: false,
        error: 'Modo navegador sin runtime Tauri',
        description: null,
        groups: [],
        min_5h_percent: null,
        min_weekly_percent: null,
        last_usage: null,
        total_usage: null,
      },
      codex: {
        available: false,
        error: 'Modo navegador sin runtime Tauri',
        plan_type: null,
        primary_5h: null,
        secondary_weekly: null,
        min_5h_percent: null,
        last_usage: null,
        last_timestamp: null,
        source_file: null,
      },
    };
  }
  return invoke<QuotasSnapshot>('get_quotas_snapshot');
}

export async function getActivityHeatmap(weeks = 26): Promise<ActivityHeatmapData> {
  if (!isTauriRuntime()) {
    return {
      start_date: '',
      end_date: '',
      weeks,
      days: [],
      current_streak: 0,
      best_streak: 0,
      active_days: 0,
      total_events: 0,
      total_codex_tokens: 0,
    };
  }
  return invoke<ActivityHeatmapData>('get_activity_heatmap', { weeks });
}

export async function getWorkspaceGitDiff(cwd: string): Promise<GitDiffSummary> {
  if (!isTauriRuntime()) {
    return {
      is_git_repo: false,
      repo_root: null,
      branch: null,
      status_short: '',
      diff_stat: '',
      diff_patch: '',
      truncated: false,
    };
  }
  return invoke<GitDiffSummary>('get_workspace_git_diff', { cwd });
}

export async function createIsolatedWorktrees(
  repoCwd: string,
  tabId: string,
): Promise<WorktreeSession> {
  return invoke<WorktreeSession>('create_isolated_worktrees', { repoCwd, tabId });
}

export async function inspectWorktreeDiffs(
  session: WorktreeSession,
): Promise<WorktreeComparison> {
  return invoke<WorktreeComparison>('inspect_worktree_diffs', { session });
}

export async function applyWorktreeAgent(
  session: WorktreeSession,
  winner: 'agy' | 'codex',
): Promise<string> {
  return invoke<string>('apply_worktree_agent', { session, winner });
}

export async function cleanupWorktrees(session: WorktreeSession): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke('cleanup_worktrees', { session });
}

export async function cancelAgentTurn(slotId: string): Promise<void> {
  if (!isTauriRuntime()) return;
  return invoke('cancel_agent_turn', { slotId });
}

export async function onAgentEvent(
  handler: (event: AgentStreamEvent) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<AgentStreamEvent>('agent:event', (e) => handler(e.payload));
}

export async function onPtyData(
  handler: (payload: { pty_id: string; data: string }) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<{ pty_id: string; data: string }>('pty:data', (e) => handler(e.payload));
}

export async function onPtyExit(
  handler: (payload: { pty_id: string }) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<{ pty_id: string }>('pty:exit', (e) => handler(e.payload));
}

export async function onPtyCwd(
  handler: (payload: { pty_id: string; cwd: string; display_cwd: string }) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<{ pty_id: string; cwd: string; display_cwd: string }>('pty:cwd', (e) =>
    handler(e.payload),
  );
}

export async function onPtyCommands(
  handler: (payload: { pty_id: string; commands: LiveCommandPayload[] }) => void,
): Promise<UnlistenFn> {
  if (!isTauriRuntime()) return () => {};
  return listen<{ pty_id: string; commands: LiveCommandPayload[] }>('pty:commands', (e) =>
    handler(e.payload),
  );
}

export async function pickFolder(defaultPath?: string): Promise<string | null> {
  if (!isTauriRuntime()) return null;
  const selected = await open({
    directory: true,
    multiple: false,
    defaultPath,
    title: 'Seleccionar carpeta de trabajo',
  });
  return typeof selected === 'string' ? selected : null;
}

export async function minimizeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  await getCurrentWindow().minimize();
}

export async function toggleMaximizeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  await getCurrentWindow().toggleMaximize();
}

export async function closeWindow(): Promise<void> {
  if (!isTauriRuntime()) return;
  await getCurrentWindow().close();
}
