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

export type CollaborationMode = 'manual' | 'team';

export interface GitDiffSummary {
  is_git_repo: boolean;
  repo_root: string | null;
  branch: string | null;
  status_short: string;
  diff_stat: string;
  diff_patch: string;
  truncated: boolean;
}

export interface WorktreeSession {
  tab_id: string;
  repo_root: string;
  base_branch: string;
  agy_path: string;
  agy_branch: string;
  codex_path: string;
  codex_branch: string;
}

export interface WorktreeAgentDiff {
  agent: string;
  branch: string;
  path: string;
  changed_files: string[];
  diff_stat: string;
  diff_patch: string;
  truncated: boolean;
}

export interface WorktreeComparison {
  base_branch: string;
  agy: WorktreeAgentDiff;
  codex: WorktreeAgentDiff;
}

export type TeamPhase =
  | 'idle'
  | 'planning'
  | 'awaiting_approval'
  | 'executing'
  | 'paused'
  | 'waiting_mastermind'
  | 'completed';

export type TerminalStatus = 'starting' | 'running' | 'exited' | 'error';

export interface PlanTask {
  id: string;
  owner: string;
  title: string;
  details: string;
  status: string;
  summary: string;
}

export interface PlanProposal {
  tab_id: string;
  director: string;
  goal: string;
  summary: string;
  tasks: PlanTask[];
  contracts: string[];
}

export interface BusMessage {
  id: number;
  tab_id: string;
  ts: string;
  from: string;
  to: string;
  msg_type: string;
  task_id: string | null;
  body: string;
}

export interface BusContract {
  tab_id: string;
  name: string;
  spec: string;
  author: string;
  ts: string;
}

export interface FileLock {
  path: string;
  owner: string;
}

export interface MastermindQuestion {
  id: string;
  tab_id: string;
  from: string;
  question: string;
  context: string | null;
  ts: string;
}

export type McpBusEvent =
  | { kind: 'plan_proposed'; plan: PlanProposal }
  | { kind: 'message'; message: BusMessage }
  | { kind: 'contract'; contract: BusContract }
  | {
      kind: 'task_updated';
      tab_id: string;
      task_id: string;
      status: string;
      summary: string;
      by: string;
    }
  | { kind: 'locks_changed'; tab_id: string; locks: FileLock[] }
  | { kind: 'mastermind_question'; question: MastermindQuestion };

export interface SessionSummary {
  id: string;
  project: string;
  filename: string;
  log_path: string;
  jsonl_path: string;
  size_bytes: number;
  modified_epoch: number;
}

export interface RelaySessionSummary {
  id: string;
  title: string;
  updated_at: number;
  file_name: string;
}

export interface RelayProjectSummary {
  id: string;
  name: string;
  path: string;
  pinned: boolean;
  sessions: RelaySessionSummary[];
}

export interface RelaySessionSnapshot {
  id: string;
  created_at: number;
  project_id: string;
  project_name: string;
  project_path: string;
  title: string;
  updated_at: number;
  messages: ChatMessage[];
  terminals: Array<{
    kind: AgentKind;
    session_id: string | null;
    model_id: string;
    model_label: string;
    effort: ReasoningEffort;
    cwd: string;
    display_cwd: string;
    turns: AgentTurn[];
  }>;
  director: 'agy' | 'codex';
}

export interface RelayConfig {
  window_opacity: number;
  caelestia_sync: boolean;
  terminal_font_size: number;
  default_director: 'agy' | 'codex';
  default_permission: PermissionMode;
  max_hops: number;
  chat_side: ChatSide;
  chat_width: number;
  chat_collapsed: boolean;
  vault_path: string;
}

export interface LoadedConfig {
  config: RelayConfig;
  path: string;
  existed: boolean;
}

export interface QuotaBucket {
  id: string;
  name: string;
  window: string;
  remaining_percent: number;
  remaining_fraction: number;
  reset_time_iso: string | null;
  reset_epoch: number | null;
  description: string | null;
}

export interface AgyQuotaGroup {
  name: string;
  description: string | null;
  buckets: QuotaBucket[];
}

export interface AgyTokenUsage {
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
  thinking_tokens: number;
  total_tokens: number;
  turns: number;
  last_epoch: number | null;
}

export interface AgyQuotaSnapshot {
  available: boolean;
  error: string | null;
  description: string | null;
  groups: AgyQuotaGroup[];
  min_5h_percent: number | null;
  min_weekly_percent: number | null;
  last_usage: AgyTokenUsage | null;
  total_usage: AgyTokenUsage | null;
}

export interface CodexLimitWindow {
  window_minutes: number;
  used_percent: number;
  remaining_percent: number;
  resets_at: number | null;
  window_expired: boolean;
}

export interface CodexTokenUsage {
  input_tokens: number;
  cached_input_tokens: number;
  output_tokens: number;
  reasoning_output_tokens: number;
  total_tokens: number;
  model_context_window: number | null;
}

export interface CodexQuotaSnapshot {
  available: boolean;
  error: string | null;
  plan_type: string | null;
  primary_5h: CodexLimitWindow | null;
  secondary_weekly: CodexLimitWindow | null;
  min_5h_percent: number | null;
  last_usage: CodexTokenUsage | null;
  last_timestamp: string | null;
  source_file: string | null;
}

export interface QuotasSnapshot {
  fetched_epoch: number;
  agy: AgyQuotaSnapshot;
  codex: CodexQuotaSnapshot;
}

export interface SessionTokenTotals {
  agyInput: number;
  agyCached: number;
  agyOutput: number;
  agyThinking: number;
  agyTurns: number;
  codexInput: number;
  codexCached: number;
  codexOutput: number;
  codexThinking: number;
  codexTurns: number;
}

export interface ActivityItem {
  id: string;
  source: 'relay' | 'agy' | 'codex' | string;
  agent: 'agy' | 'codex' | 'dual' | 'fish' | string;
  time: string;
  title: string;
  subtitle: string | null;
  tokens: number | null;
}

export interface ActivityDay {
  date: string;
  total_count: number;
  agy_count: number;
  codex_count: number;
  relay_count: number;
  codex_tokens: number;
  items: ActivityItem[];
}

export interface ActivityHeatmapData {
  start_date: string;
  end_date: string;
  weeks: number;
  days: ActivityDay[];
  current_streak: number;
  best_streak: number;
  active_days: number;
  total_events: number;
  total_codex_tokens: number;
}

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

export interface ImageAttachment {
  id: string;
  name: string;
  path: string;
  mime: string;
  size_bytes: number;
  data_url?: string;
}

export interface AgentTurn {
  id: string;
  ts: string;
  prompt: string;
  attachments?: ImageAttachment[];
  permission: PermissionMode;
  responseText: string;
  tools: AgentToolStep[];
  status: 'running' | 'done' | 'error' | 'cancelled';
  errorMessage: string | null;
  deniedActions: string[];
  mirroredInChat?: boolean;
  inputTokens: number | null;
  cachedTokens: number | null;
  outputTokens: number | null;
  thinkingTokens: number | null;
  totalTokens: number | null;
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
      kind: 'usage';
      slot_id: string;
      input_tokens: number;
      cached_tokens: number;
      output_tokens: number;
      thinking_tokens: number;
      total_tokens: number;
      cumulative: boolean;
    }
  | {
      kind: 'done';
      slot_id: string;
      final_text: string | null;
      denied_actions: string[];
      input_tokens: number | null;
      cached_tokens: number | null;
      output_tokens: number | null;
      thinking_tokens: number | null;
      total_tokens: number | null;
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
  role: 'user' | 'system' | 'director';
  target: string;
  permission?: PermissionMode;
  cwd?: string;
  text: string;
  attachments?: ImageAttachment[];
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
  createdAt: number;
  title: string;
  projectId: string;
  cwd: string;
  director: 'agy' | 'codex';
  permission: PermissionMode;
  collabMode: CollaborationMode;
  teamPhase: TeamPhase;
  dualRunState: DualRunState;
  worktreeSession: WorktreeSession | null;
  worktreeBusy: boolean;
  maximizedSlotId: string | null;
  activeSlotId: string | null;
  layoutTree: LayoutNode | null;
  terminals: TerminalSlot[];
  liveCommands: LiveCommandRecord[];
  pendingPlan: PlanProposal | null;
  approvedPlan: PlanProposal | null;
  tasks: PlanTask[];
  busMessages: BusMessage[];
  contracts: BusContract[];
  locks: FileLock[];
  pendingQuestion: MastermindQuestion | null;
  unreadAgentMessages: number;
  hopCount: number;
  consecutiveErrors: number;
  pendingWakeups: ('agy' | 'codex')[];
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
