import type { LayoutNode } from './layout';

export type AgentKind = 'agy' | 'codex' | 'fish';

export type ReasoningEffort = 'low' | 'medium' | 'high' | 'xhigh';

export const EFFORT_LEVELS: ReasoningEffort[] = ['low', 'medium', 'high', 'xhigh'];

export interface ModelChoice {
  id: string;
  label: string;
  effort: string | null;
}

export interface AgentDefaults {
  agy_model: string;
  agy_model_label: string;
  agy_effort: string;
  agy_models: ModelChoice[];
  codex_model: string;
  codex_effort: string;
  codex_models: ModelChoice[];
}

export type TabPreset = 'empty' | 'agy' | 'codex' | 'fish' | 'dual';

export type PermissionMode = 'plan' | 'ask' | 'auto-edit' | 'autonomous';

export type RailSection = 'work' | 'quotas' | 'activity' | 'history' | 'settings';

export type ChatViewTab = 'chat' | 'agents' | 'activity';

export type ChatSide = 'left' | 'right';

export type DualRunState = 'idle' | 'running' | 'paused';

export type TerminalStatus = 'starting' | 'running' | 'exited' | 'error';

export interface CaelestiaScheme {
  name: string;
  flavour: string;
  mode: string;
  variant: string;
  colours: Record<string, string>;
}

export interface SpawnedPty {
  pty_id: string;
  cwd: string;
  display_cwd: string;
}

export interface CompletionItem {
  value: string;
  description?: string | null;
}

export interface CompletionResponse {
  replacement_start: number;
  items: CompletionItem[];
}

export interface LiveCommandPayload {
  pid: number;
  cmd: string;
  cwd: string;
  display_cwd: string;
}

export interface LiveCommandRecord {
  id: string;
  pid: number;
  ptyId: string;
  agent: AgentKind;
  slotLabel: string;
  cmd: string;
  displayCwd: string;
  status: 'running' | 'done';
  startedAt: number;
  finishedAt: number | null;
}

export interface AgentToolStep {
  toolId: string;
  name: string;
  summary: string;
  isCommand: boolean;
  cwd: string;
  status: 'running' | 'done' | 'error';
  output: string | null;
  exitCode: number | null;
  durationMs: number | null;
}

export interface AgentTurn {
  id: string;
  ts: string;
  prompt: string;
  permission: PermissionMode;
  responseText: string;
  tools: AgentToolStep[];
  status: 'running' | 'done' | 'error' | 'cancelled';
  errorMessage: string | null;
  deniedActions: string[];
  inputTokens: number | null;
  outputTokens: number | null;
  durationMs: number | null;
  startedAt: number;
}

export type AgentStreamEvent =
  | { kind: 'session'; slot_id: string; session_id: string }
  | { kind: 'delta'; slot_id: string; text: string }
  | {
      kind: 'tool_start';
      slot_id: string;
      tool_id: string;
      name: string;
      summary: string;
      is_command: boolean;
      cwd: string;
    }
  | {
      kind: 'tool_end';
      slot_id: string;
      tool_id: string;
      status: string;
      output: string | null;
      exit_code: number | null;
      duration_ms: number | null;
    }
  | {
      kind: 'done';
      slot_id: string;
      final_text: string | null;
      denied_actions: string[];
      input_tokens: number | null;
      output_tokens: number | null;
      duration_ms: number;
    }
  | { kind: 'error'; slot_id: string; message: string };

export interface TerminalSlot {
  slotId: string;
  kind: AgentKind;
  ptyId: string | null;
  sessionId: string | null;
  modelId: string;
  modelLabel: string;
  effort: ReasoningEffort;
  cwd: string;
  displayCwd: string;
  status: TerminalStatus;
  isBusy: boolean;
  errorMessage: string | null;
  restartNonce: number;
  appliedPermission: PermissionMode;
  turns: AgentTurn[];
}

export interface ChatMessage {
  id: string;
  ts: string;
  role: 'user' | 'system';
  target: string;
  permission?: PermissionMode;
  cwd?: string;
  text: string;
}

export interface ActivityEntry {
  id: string;
  ts: string;
  agent: AgentKind | 'relay';
  cwd: string;
  summary: string;
  kind: 'prompt' | 'cwd' | 'session' | 'control';
}

export interface WorkspaceTab {
  id: string;
  cwd: string;
  director: 'agy' | 'codex';
  permission: PermissionMode;
  dualRunState: DualRunState;
  maximizedSlotId: string | null;
  activeSlotId: string | null;
  layoutTree: LayoutNode | null;
  terminals: TerminalSlot[];
  liveCommands: LiveCommandRecord[];
  messages: ChatMessage[];
  activity: ActivityEntry[];
}

export interface PermissionOption {
  value: PermissionMode;
  label: string;
  shortDesc: string;
  agyFlag: string;
  codexFlag: string;
}

export const PERMISSION_OPTIONS: PermissionOption[] = [
  {
    value: 'plan',
    label: 'Plan',
    shortDesc: 'Solo analiza y propone; sin ediciones ni comandos',
    agyFlag: '--mode plan',
    codexFlag: 'sandbox=read-only',
  },
  {
    value: 'ask',
    label: 'Preguntar',
    shortDesc: 'Pide confirmación antes de comandos o cambios sensibles',
    agyFlag: '(por defecto)',
    codexFlag: 'sandbox=workspace-write',
  },
  {
    value: 'auto-edit',
    label: 'Auto-editar',
    shortDesc: 'Edita archivos sin preguntar; restringe comandos',
    agyFlag: '--mode accept-edits',
    codexFlag: 'sandbox=workspace-write',
  },
  {
    value: 'autonomous',
    label: 'Autónomo',
    shortDesc: 'Ejecuta cambios y comandos sin bloqueos',
    agyFlag: '--mode auto',
    codexFlag: 'sandbox=workspace-write',
  },
];

export function hasDualAgents(tab: WorkspaceTab | null): boolean {
  if (!tab) return false;
  const hasAgy = tab.terminals.some((t) => t.kind === 'agy');
  const hasCodex = tab.terminals.some((t) => t.kind === 'codex');
  return hasAgy && hasCodex;
}

export function folderBasename(path: string): string {
  const trimmed = path.replace(/\/+$/, '');
  if (!trimmed) return '/';
  const parts = trimmed.split('/');
  return parts[parts.length - 1] || trimmed;
}

export function computeTabTitle(tab: WorkspaceTab): string {
  const folder = folderBasename(tab.cwd);
  if (tab.terminals.length === 0) return folder;

  const counts = { agy: 0, codex: 0, fish: 0 };
  for (const t of tab.terminals) counts[t.kind] += 1;

  if (counts.agy > 0 && counts.codex > 0) {
    return counts.fish > 0 ? `Dual+fish · ${folder}` : `Dual · ${folder}`;
  }

  const parts: string[] = [];
  if (counts.agy > 0) parts.push(counts.agy > 1 ? `${counts.agy}×agy` : 'agy');
  if (counts.codex > 0) parts.push(counts.codex > 1 ? `${counts.codex}×codex` : 'codex');
  if (counts.fish > 0) parts.push(counts.fish > 1 ? `${counts.fish}×fish` : 'fish');

  return `${parts.join('+')} · ${folder}`;
}

export function slotDisplayName(tab: WorkspaceTab, slot: TerminalSlot): string {
  const sameKind = tab.terminals.filter((t) => t.kind === slot.kind);
  if (sameKind.length <= 1) return slot.kind;
  const idx = sameKind.findIndex((t) => t.slotId === slot.slotId) + 1;
  return `${slot.kind} ${idx}`;
}
