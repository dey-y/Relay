import { applyCaelestiaTheme, FALLBACK_SCHEME } from './caelestia';
import { stripAttachmentDataUrls } from './attachments.svelte';
import {
  applyWorktreeAgent,
  cancelAgentTurn,
  cleanupWorktrees,
  createIsolatedWorktrees,
  getQuotasSnapshot,
  getWorkspaceGitDiff,
  killPty,
  loadConfig,
  loadRelaySession,
  listRelayProjects,
  logSessionEvent,
  mcpPostMastermind,
  mcpResetTab,
  mcpSeedPlan,
  runAgentTurn,
  saveRelaySession,
  saveConfig,
  sendPrompt,
} from './ipc';
import { insertAuto, moveLeafToTarget, removeLeaf, type LayoutNode, type PanelDropZone } from './layout';
import {
  folderBasename,
  hasDualAgents,
  slotDisplayName,
  type AgentDefaults,
  type AgentKind,
  type AgentStreamEvent,
  type CaelestiaScheme,
  type ChatSide,
  type ChatViewTab,
  type CollaborationMode,
  type ImageAttachment,
  type LiveCommandPayload,
  type McpBusEvent,
  type PermissionMode,
  type QuotasSnapshot,
  type RailSection,
  type ReasoningEffort,
  type RelayConfig,
  type RelayProjectSummary,
  type RelaySessionSnapshot,
  type SessionTokenTotals,
  type TabPreset,
  type TerminalSlot,
  type WorkspaceTab,
} from './types';

const STORAGE_KEY = 'relay.ui.prefs.v2';

interface StoredPrefs {
  windowOpacity: number;
  caelestiaSync: boolean;
  terminalFontSize: number;
  defaultDirector: 'agy' | 'codex';
  defaultPermission: PermissionMode;
  maxHops: number;
  chatSide: ChatSide;
  chatWidth: number;
  chatCollapsed: boolean;
}

function loadPrefs(): StoredPrefs {
  const defaults: StoredPrefs = {
    windowOpacity: 0.82,
    caelestiaSync: true,
    terminalFontSize: 12,
    defaultDirector: 'agy',
    defaultPermission: 'ask',
    maxHops: 8,
    chatSide: 'right',
    chatWidth: 310,
    chatCollapsed: false,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    return { ...defaults, ...JSON.parse(raw) };
  } catch {
    return defaults;
  }
}

function nowTime(): string {
  return new Date().toLocaleTimeString('es-ES', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function projectIdForPath(path: string): string {
  const clean = path.replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^[_\.]+|[_\.]+$/g, '');
  return clean || 'proyecto';
}

function normalizeEffort(raw: string | undefined | null): ReasoningEffort {
  const lower = (raw ?? 'medium').toLowerCase();
  if (lower === 'low' || lower === 'medium' || lower === 'high' || lower === 'xhigh') {
    return lower;
  }
  return 'medium';
}

function makeSlot(
  kind: AgentKind,
  cwd: string,
  permission: PermissionMode,
  defaults: AgentDefaults,
): TerminalSlot {
  const isAgy = kind === 'agy';
  const isCodex = kind === 'codex';
  const codexLabel =
    defaults.codex_models.find((m) => m.id === defaults.codex_model)?.label ?? defaults.codex_model;
  return {
    slotId: makeId(`pane-${kind}`),
    kind,
    ptyId: null,
    sessionId: null,
    modelId: isAgy ? defaults.agy_model : isCodex ? defaults.codex_model : '',
    modelLabel: isAgy ? defaults.agy_model_label : isCodex ? codexLabel : '',
    effort: normalizeEffort(isAgy ? defaults.agy_effort : isCodex ? defaults.codex_effort : 'medium'),
    cwd,
    displayCwd: `${folderBasename(cwd)}/`,
    status: kind === 'fish' ? 'starting' : 'running',
    isBusy: false,
    errorMessage: null,
    restartNonce: 0,
    appliedPermission: permission,
    turns: [],
  };
}

const DEFAULT_AGENT_DEFAULTS: AgentDefaults = {
  agy_model: 'gemini-4-neon-medium',
  agy_model_label: 'Gemini Neon',
  agy_effort: 'medium',
  agy_models: [
    { id: 'gemini-4-neon-low', label: 'Gemini Neon', effort: 'low' },
    { id: 'gemini-4-neon-medium', label: 'Gemini Neon', effort: 'medium' },
    { id: 'gemini-4-neon-high', label: 'Gemini Neon', effort: 'high' },
    { id: 'gemini-4-neon-xhigh', label: 'Gemini Neon', effort: 'xhigh' },
  ],
  codex_model: 'gpt-5.6-luna',
  codex_effort: 'medium',
  codex_models: [{ id: 'gpt-5.6-luna', label: 'gpt-5.6-luna', effort: null }],
};

export class RelayState {
  activeSection = $state<RailSection>('work');
  activeChatView = $state<ChatViewTab>('chat');

  scheme = $state.raw<CaelestiaScheme>(FALLBACK_SCHEME);
  agentDefaults = $state.raw<AgentDefaults>(DEFAULT_AGENT_DEFAULTS);
  windowOpacity = $state<number>(0.82);
  caelestiaSync = $state<boolean>(true);
  terminalFontSize = $state<number>(12);
  defaultDirector = $state<'agy' | 'codex'>('agy');
  defaultPermission = $state<PermissionMode>('ask');
  maxHops = $state<number>(8);
  vaultPath = $state<string>('~/Workspace/MyVault');
  configPath = $state<string>('~/.config/relay/config.toml');
  configSavedAt = $state<string | null>(null);

  quotas = $state.raw<QuotasSnapshot | null>(null);
  quotasLoading = $state<boolean>(false);
  sessionTokens = $state<SessionTokenTotals>({
    agyInput: 0,
    agyCached: 0,
    agyOutput: 0,
    agyThinking: 0,
    agyTurns: 0,
    codexInput: 0,
    codexCached: 0,
    codexOutput: 0,
    codexThinking: 0,
    codexTurns: 0,
  });

  chatSide = $state<ChatSide>('right');
  chatWidth = $state<number>(310);
  chatCollapsed = $state<boolean>(false);

  initialCwd = $state<string>('');
  tabs = $state<WorkspaceTab[]>([]);
  activeTabId = $state<string>('');
  projects = $state<RelayProjectSummary[]>([]);
  drawerOpen = $state<boolean>(true);

  private saveConfigTimer: ReturnType<typeof setTimeout> | null = null;
  private sessionSaveTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private configHydrated = false;
  private lastQuotaFetchMs = 0;

  constructor() {
    const prefs = loadPrefs();
    this.windowOpacity = prefs.windowOpacity;
    this.caelestiaSync = prefs.caelestiaSync;
    this.terminalFontSize = prefs.terminalFontSize;
    this.defaultDirector = prefs.defaultDirector;
    this.defaultPermission = prefs.defaultPermission;
    this.maxHops = prefs.maxHops;
    this.chatSide = prefs.chatSide;
    this.chatWidth = prefs.chatWidth;
    this.chatCollapsed = prefs.chatCollapsed;
  }

  activeTab = $derived.by(() => {
    return this.tabs.find((t) => t.id === this.activeTabId) ?? this.tabs[0] ?? null;
  });

  liveSessionTokens = $derived.by<SessionTokenTotals>(() => {
    let agyIn = this.sessionTokens.agyInput;
    let agyCached = this.sessionTokens.agyCached;
    let agyOut = this.sessionTokens.agyOutput;
    let agyThink = this.sessionTokens.agyThinking;
    let codexIn = this.sessionTokens.codexInput;
    let codexCached = this.sessionTokens.codexCached;
    let codexOut = this.sessionTokens.codexOutput;
    let codexThink = this.sessionTokens.codexThinking;

    for (const tab of this.tabs) {
      for (const slot of tab.terminals) {
        const last = slot.turns[slot.turns.length - 1];
        if (!last || last.status !== 'running') continue;
        const estOut =
          last.outputTokens ?? (last.responseText.length > 0 ? Math.ceil(last.responseText.length / 4) : 0);
        if (slot.kind === 'agy') {
          agyIn += last.inputTokens ?? 0;
          agyCached += last.cachedTokens ?? 0;
          agyOut += estOut;
          agyThink += last.thinkingTokens ?? 0;
        } else if (slot.kind === 'codex') {
          codexIn += last.inputTokens ?? 0;
          codexCached += last.cachedTokens ?? 0;
          codexOut += estOut;
          codexThink += last.thinkingTokens ?? 0;
        }
      }
    }

    return {
      agyInput: agyIn,
      agyCached,
      agyOutput: agyOut,
      agyThinking: agyThink,
      agyTurns: this.sessionTokens.agyTurns,
      codexInput: codexIn,
      codexCached,
      codexOutput: codexOut,
      codexThinking: codexThink,
      codexTurns: this.sessionTokens.codexTurns,
    };
  });

  buildRelayConfig(): RelayConfig {
    return {
      window_opacity: this.windowOpacity,
      caelestia_sync: this.caelestiaSync,
      terminal_font_size: this.terminalFontSize,
      default_director: this.defaultDirector,
      default_permission: this.defaultPermission,
      max_hops: this.maxHops,
      chat_side: this.chatSide,
      chat_width: this.chatWidth,
      chat_collapsed: this.chatCollapsed,
      vault_path: this.vaultPath,
    };
  }

  async hydrateConfig(): Promise<void> {
    try {
      const loaded = await loadConfig();
      this.configPath = loaded.path;
      if (loaded.existed) {
        const c = loaded.config;
        this.windowOpacity = c.window_opacity;
        this.caelestiaSync = c.caelestia_sync;
        this.terminalFontSize = c.terminal_font_size;
        this.defaultDirector = c.default_director === 'codex' ? 'codex' : 'agy';
        this.defaultPermission = c.default_permission;
        this.maxHops = c.max_hops;
        this.chatSide = c.chat_side === 'left' ? 'left' : 'right';
        this.chatWidth = c.chat_width;
        this.chatCollapsed = c.chat_collapsed;
        this.vaultPath = c.vault_path;
        applyCaelestiaTheme(this.scheme, this.windowOpacity);
      } else {
        // First run with config.toml: persist existing prefs (migrated from localStorage) cleanly
        const saved = await saveConfig(this.buildRelayConfig());
        this.configPath = saved.path;
        this.configSavedAt = nowTime();
      }
      this.configHydrated = true;
    } catch {
      this.configHydrated = true;
    }
  }

  private scheduleConfigWrite(): void {
    if (!this.configHydrated) return;
    if (this.saveConfigTimer) {
      clearTimeout(this.saveConfigTimer);
    }
    this.saveConfigTimer = setTimeout(() => {
      this.saveConfigTimer = null;
      void saveConfig(this.buildRelayConfig())
        .then((saved) => {
          this.configPath = saved.path;
          this.configSavedAt = nowTime();
        })
        .catch(() => {
          // keep localStorage fallback silently
        });
    }, 240);
  }

  savePrefs(): void {
    try {
      const payload: StoredPrefs = {
        windowOpacity: this.windowOpacity,
        caelestiaSync: this.caelestiaSync,
        terminalFontSize: this.terminalFontSize,
        defaultDirector: this.defaultDirector,
        defaultPermission: this.defaultPermission,
        maxHops: this.maxHops,
        chatSide: this.chatSide,
        chatWidth: this.chatWidth,
        chatCollapsed: this.chatCollapsed,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
    }
    this.scheduleConfigWrite();
  }

  setVaultPath(path: string): void {
    const trimmed = path.trim();
    if (!trimmed) return;
    this.vaultPath = trimmed;
    this.savePrefs();
  }

  async refreshQuotas(silent = false): Promise<void> {
    if (this.quotasLoading) return;
    if (silent && Date.now() - this.lastQuotaFetchMs < 20_000) return;
    this.quotasLoading = true;
    try {
      const snap = await getQuotasSnapshot();
      this.quotas = snap;
      this.lastQuotaFetchMs = Date.now();
    } catch {
      // keep previous snapshot on transient failure
    } finally {
      this.quotasLoading = false;
    }
  }

  promoteDirectorFromQuotas(director: 'agy' | 'codex'): void {
    this.setDefaultDirector(director);
    if (this.activeTab && hasDualAgents(this.activeTab)) {
      this.setTabDirector(this.activeTab.id, director);
    }
  }

  setScheme(next: CaelestiaScheme, force = false): void {
    if (!this.caelestiaSync && !force) return;
    this.scheme = next;
    applyCaelestiaTheme(next, this.windowOpacity);
  }

  setWindowOpacity(value: number): void {
    this.windowOpacity = Math.min(1, Math.max(0.45, value));
    applyCaelestiaTheme(this.scheme, this.windowOpacity);
    this.savePrefs();
  }

  setCaelestiaSync(enabled: boolean): void {
    this.caelestiaSync = enabled;
    this.savePrefs();
  }

  setTerminalFontSize(size: number): void {
    this.terminalFontSize = Math.min(18, Math.max(10, Math.round(size)));
    this.savePrefs();
  }

  setDefaultDirector(director: 'agy' | 'codex'): void {
    this.defaultDirector = director;
    this.savePrefs();
  }

  setDefaultPermission(permission: PermissionMode): void {
    this.defaultPermission = permission;
    this.savePrefs();
  }

  setMaxHops(hops: number): void {
    this.maxHops = Math.min(24, Math.max(2, Math.round(hops)));
    this.savePrefs();
  }

  setChatSide(side: ChatSide): void {
    this.chatSide = side;
    this.savePrefs();
  }

  toggleChatSide(): void {
    this.setChatSide(this.chatSide === 'right' ? 'left' : 'right');
  }

  setChatWidth(width: number): void {
    this.chatWidth = Math.min(560, Math.max(240, Math.round(width)));
    this.savePrefs();
  }

  toggleChatCollapsed(): void {
    this.chatCollapsed = !this.chatCollapsed;
    this.savePrefs();
  }

  setChatView(view: ChatViewTab): void {
    this.activeChatView = view;
    if (view === 'agents' && this.activeTab) {
      this.activeTab.unreadAgentMessages = 0;
    }
  }

  async loadProjects(): Promise<void> {
    try {
      this.projects = await listRelayProjects();
    } catch {
      this.projects = [];
    }
  }

  toggleProjectsDrawer(): void {
    this.drawerOpen = !this.drawerOpen;
  }

  private snapshotTab(tab: WorkspaceTab): RelaySessionSnapshot {
    const projectPath = tab.cwd;
    return {
      id: tab.id,
      created_at: tab.createdAt,
      project_id: tab.projectId || projectIdForPath(projectPath),
      project_name: folderBasename(projectPath),
      project_path: projectPath,
      title: tab.title || 'Nueva conversación',
      updated_at: Date.now(),
      messages: tab.messages.map((m) =>
        m.attachments?.length
          ? { ...m, attachments: stripAttachmentDataUrls(m.attachments) }
          : m,
      ),
      terminals: tab.terminals.map((slot) => ({
        kind: slot.kind,
        session_id: slot.sessionId,
        model_id: slot.modelId,
        model_label: slot.modelLabel,
        effort: slot.effort,
        cwd: slot.cwd,
        display_cwd: slot.displayCwd,
        turns: slot.turns.map((t) =>
          t.attachments?.length
            ? { ...t, attachments: stripAttachmentDataUrls(t.attachments) }
            : t,
        ),
      })),
      director: tab.director,
    };
  }

  scheduleSessionSave(tabId: string): void {
    const current = this.tabs.find((item) => item.id === tabId);
    const hasUserContent = Boolean(current?.messages.some((message) => message.role === 'user'));
    const hasAgentContent = Boolean(current?.terminals.some((slot) => slot.sessionId || slot.turns.length > 0));
    if (!current || (!hasUserContent && !hasAgentContent)) return;
    if (this.sessionSaveTimers.has(tabId)) clearTimeout(this.sessionSaveTimers.get(tabId));
    this.sessionSaveTimers.set(tabId, setTimeout(() => {
      this.sessionSaveTimers.delete(tabId);
      const tab = this.tabs.find((item) => item.id === tabId);
      if (!tab) return;
      void saveRelaySession(this.snapshotTab(tab)).then(() => this.loadProjects()).catch(() => {});
    }, 420));
  }

  async openSavedSession(projectId: string, sessionId: string): Promise<void> {
    const alreadyOpen = this.tabs.find((t) => t.id === sessionId);
    if (alreadyOpen) {
      this.activeTabId = alreadyOpen.id;
      this.activeSection = 'work';
      this.drawerOpen = false;
      return;
    }

    try {
      const snapshot = await loadRelaySession(projectId, sessionId);
      const existingBySnap = this.tabs.find((t) => t.id === snapshot.id);
      if (existingBySnap) {
        this.activeTabId = existingBySnap.id;
        this.activeSection = 'work';
        this.drawerOpen = false;
        return;
      }

      const resolvedCwd =
        (snapshot.project_path && snapshot.project_path.trim()) ||
        this.activeTab?.cwd ||
        this.initialCwd ||
        '~';

      const terminals = (snapshot.terminals ?? []).map((saved) => {
        const slot = makeSlot(
          saved.kind,
          saved.cwd || resolvedCwd,
          this.defaultPermission,
          this.agentDefaults,
        );
        slot.sessionId = saved.session_id;
        slot.modelId = saved.model_id || slot.modelId;
        slot.modelLabel = saved.model_label || slot.modelLabel;
        slot.effort = saved.effort || slot.effort;
        slot.cwd = saved.cwd || resolvedCwd;
        slot.displayCwd = saved.display_cwd || `${folderBasename(slot.cwd)}/`;
        slot.turns = (saved.turns ?? []).map((t) => ({
          ...t,
          status: t.status === 'running' ? (t.responseText?.trim() ? 'done' : 'cancelled') : t.status,
          tools: (t.tools ?? []).map((tool) => ({
            ...tool,
            status: tool.status === 'running' ? 'done' : tool.status,
          })),
        }));
        return slot;
      });

      let layoutTree: LayoutNode | null = null;
      for (const slot of terminals) {
        layoutTree = insertAuto(layoutTree, slot.slotId, null);
      }

      const restoredTab: WorkspaceTab = {
        id: snapshot.id || sessionId,
        createdAt: snapshot.created_at || Date.now(),
        title: snapshot.title || 'Nueva conversación',
        projectId: snapshot.project_id || projectId,
        cwd: resolvedCwd,
        director: snapshot.director === 'codex' ? 'codex' : 'agy',
        permission: this.defaultPermission,
        collabMode: 'manual',
        teamPhase: 'idle',
        dualRunState: 'idle',
        worktreeSession: null,
        worktreeBusy: false,
        maximizedSlotId: null,
        activeSlotId: terminals[0]?.slotId ?? null,
        layoutTree,
        terminals,
        liveCommands: [],
        pendingPlan: null,
        approvedPlan: null,
        tasks: [],
        busMessages: [],
        contracts: [],
        locks: [],
        pendingQuestion: null,
        unreadAgentMessages: 0,
        hopCount: 0,
        consecutiveErrors: 0,
        pendingWakeups: [],
        messages: snapshot.messages ?? [],
        activity: [
          {
            id: makeId('act'),
            ts: nowTime(),
            agent: 'relay',
            cwd: `${folderBasename(resolvedCwd)}/`,
            summary: `Conversación retomada: ${snapshot.title || 'Sin título'}`,
            kind: 'session',
          },
        ],
      };

      // If the active tab is an untouched empty starter tab, reuse its slot cleanly
      const activeIdx = this.tabs.findIndex((t) => t.id === this.activeTabId);
      const activeCandidate = activeIdx >= 0 ? this.tabs[activeIdx] : null;
      const isUntouchedEmpty =
        activeCandidate &&
        activeCandidate.terminals.length === 0 &&
        !activeCandidate.worktreeSession &&
        !activeCandidate.messages.some((m) => m.role === 'user' || m.role === 'director');

      if (isUntouchedEmpty) {
        this.tabs.splice(activeIdx, 1, restoredTab);
      } else {
        this.tabs.push(restoredTab);
      }

      this.activeTabId = restoredTab.id;
      this.activeSection = 'work';
      this.drawerOpen = false;
    } catch {
      // The drawer remains usable if a stale session was removed externally.
      await this.loadProjects();
    }
  }

  createTab(preset: TabPreset = 'empty', cwd?: string): WorkspaceTab {
    const resolvedCwd = (cwd && cwd.trim()) || this.activeTab?.cwd || this.initialCwd || '~';
    const permission = this.defaultPermission;
    const director = this.defaultDirector;

    const initialKinds: AgentKind[] =
      preset === 'dual'
        ? ['agy', 'codex']
        : preset === 'agy'
          ? ['agy']
          : preset === 'codex'
            ? ['codex']
            : preset === 'fish'
              ? ['fish']
              : [];

    const terminals = initialKinds.map((k) =>
      makeSlot(k, resolvedCwd, permission, this.agentDefaults),
    );
    let layoutTree: LayoutNode | null = null;
    for (const slot of terminals) {
      layoutTree = insertAuto(layoutTree, slot.slotId, null);
    }

    const tab: WorkspaceTab = {
      id: makeId('tab'),
      createdAt: Date.now(),
      title: 'Nueva conversación',
      projectId: projectIdForPath(resolvedCwd),
      cwd: resolvedCwd,
      director,
      permission,
      collabMode: 'manual',
      teamPhase: 'idle',
      dualRunState: 'idle',
      worktreeSession: null,
      worktreeBusy: false,
      maximizedSlotId: null,
      activeSlotId: terminals[0]?.slotId ?? null,
      layoutTree,
      terminals,
      liveCommands: [],
      pendingPlan: null,
      approvedPlan: null,
      tasks: [],
      busMessages: [],
      contracts: [],
      locks: [],
      pendingQuestion: null,
      unreadAgentMessages: 0,
      hopCount: 0,
      consecutiveErrors: 0,
      pendingWakeups: [],
      messages: [
        {
          id: makeId('msg'),
          ts: nowTime(),
          role: 'system',
          target: folderBasename(resolvedCwd),
          cwd: `${folderBasename(resolvedCwd)}/`,
          text:
            terminals.length === 0
              ? `Espacio listo en ${folderBasename(resolvedCwd)}/. Elige qué desplegar (o pulsa Ctrl+N); al acoplar agy + codex puedes activar Modo Equipo o escribir /dual.`
              : `Espacio iniciado en ${folderBasename(resolvedCwd)}/ (Modo Manual). Usa / para comandos, Ctrl+N para acoplar paneles o activa Equipo para orquestar.`,
        },
      ],
      activity: [
        {
          id: makeId('act'),
          ts: nowTime(),
          agent: 'relay',
          cwd: `${folderBasename(resolvedCwd)}/`,
          summary: `Pestaña creada (${preset === 'empty' ? 'vacía' : preset})`,
          kind: 'session',
        },
      ],
    };

    this.tabs.push(tab);
    this.activeTabId = tab.id;
    this.activeSection = 'work';
    this.scheduleSessionSave(tab.id);
    return this.tabs[this.tabs.length - 1];
  }

  setTabCwd(tabId: string, cwd: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || !cwd.trim()) return;
    tab.cwd = cwd.trim();
  }

  setTabCollabMode(tabId: string, mode: CollaborationMode): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || !hasDualAgents(tab) || tab.collabMode === mode) return;
    tab.collabMode = mode;
    tab.activity.push({
      id: makeId('act'),
      ts: nowTime(),
      agent: 'relay',
      cwd: `${folderBasename(tab.cwd)}/`,
      summary: mode === 'team' ? 'Modo Equipo (orquestador MCP) activado' : 'Modo Manual activado',
      kind: 'control',
    });
    tab.messages.push({
      id: makeId('msg'),
      ts: nowTime(),
      role: 'system',
      target: mode === 'team' ? `Equipo (${tab.director} ★)` : 'Manual',
      text:
        mode === 'team'
          ? `Modo Equipo activado (Director: ${tab.director} ★). Tu siguiente mensaje pedirá primero un Plan inicial obligatorio antes de editar archivos.`
          : 'Modo Manual activado: tus mensajes van únicamente al panel enfocado.',
    });
  }

  addTerminalToTab(tabId: string, kind: AgentKind): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    const slot = makeSlot(kind, tab.cwd, tab.permission, this.agentDefaults);
    tab.terminals.push(slot);
    tab.layoutTree = insertAuto(tab.layoutTree, slot.slotId, tab.activeSlotId);
    tab.activeSlotId = slot.slotId;
    tab.maximizedSlotId = null;
    tab.activity.push({
      id: makeId('act'),
      ts: nowTime(),
      agent: kind,
      cwd: slot.displayCwd,
      summary: `Panel ${slotDisplayName(tab, slot)} acoplado`,
      kind: 'session',
    });
  }

  addDualToTab(tabId: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    const hasAgy = tab.terminals.some((t) => t.kind === 'agy');
    const hasCodex = tab.terminals.some((t) => t.kind === 'codex');
    if (!hasAgy) {
      const agySlot = makeSlot('agy', tab.cwd, tab.permission, this.agentDefaults);
      tab.terminals.push(agySlot);
      tab.layoutTree = insertAuto(tab.layoutTree, agySlot.slotId, tab.activeSlotId);
      tab.activeSlotId = agySlot.slotId;
    }
    if (!hasCodex) {
      const codexSlot = makeSlot('codex', tab.cwd, tab.permission, this.agentDefaults);
      tab.terminals.push(codexSlot);
      tab.layoutTree = insertAuto(tab.layoutTree, codexSlot.slotId, tab.activeSlotId);
      if (!tab.activeSlotId) tab.activeSlotId = codexSlot.slotId;
    }
    tab.maximizedSlotId = null;
    tab.activity.push({
      id: makeId('act'),
      ts: nowTime(),
      agent: 'relay',
      cwd: `${folderBasename(tab.cwd)}/`,
      summary: `Paneles Dual acoplados en Modo Manual (Director: ${tab.director})`,
      kind: 'session',
    });
  }

  async removeTerminalFromTab(tabId: string, slotId: string): Promise<void> {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    const idx = tab.terminals.findIndex((s) => s.slotId === slotId);
    if (idx === -1) return;
    const [removed] = tab.terminals.splice(idx, 1);
    tab.layoutTree = removeLeaf(tab.layoutTree, slotId);

    if (removed.kind === 'fish' && removed.ptyId) {
      await killPty(removed.ptyId).catch(() => {});
      const now = Date.now();
      for (const cmd of tab.liveCommands) {
        if (cmd.ptyId === removed.ptyId && cmd.status === 'running') {
          cmd.status = 'done';
          cmd.finishedAt = now;
        }
      }
    } else if (removed.kind !== 'fish') {
      await cancelAgentTurn(removed.slotId).catch(() => {});
      const now = Date.now();
      for (const cmd of tab.liveCommands) {
        if (cmd.ptyId === removed.slotId && cmd.status === 'running') {
          cmd.status = 'done';
          cmd.finishedAt = now;
        }
      }
    }

    if (tab.activeSlotId === slotId) {
      const next = tab.terminals[Math.max(0, idx - 1)] ?? tab.terminals[0] ?? null;
      tab.activeSlotId = next ? next.slotId : null;
    }

    if (tab.terminals.length <= 1 || tab.maximizedSlotId === slotId) {
      tab.maximizedSlotId = null;
    }
    if (!hasDualAgents(tab)) {
      tab.collabMode = 'manual';
      tab.teamPhase = 'idle';
      tab.dualRunState = 'idle';
      tab.pendingPlan = null;
      tab.pendingQuestion = null;
      tab.pendingWakeups = [];
    }
  }

  selectSlot(tabId: string, slotId: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    if (tab.terminals.some((s) => s.slotId === slotId)) {
      tab.activeSlotId = slotId;
    }
  }

  selectSlotByIndex(tabId: string, zeroBasedIndex: number): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    const target = tab.terminals[zeroBasedIndex];
    if (target) {
      tab.activeSlotId = target.slotId;
      if (tab.maximizedSlotId) {
        tab.maximizedSlotId = target.slotId;
      }
    }
  }

  cycleSlot(tabId: string, delta: number): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || tab.terminals.length < 2) return;
    const cur = tab.terminals.findIndex((s) => s.slotId === tab.activeSlotId);
    const base = cur === -1 ? 0 : cur;
    const nextIdx = (base + delta + tab.terminals.length) % tab.terminals.length;
    const next = tab.terminals[nextIdx];
    tab.activeSlotId = next.slotId;
    if (tab.maximizedSlotId) {
      tab.maximizedSlotId = next.slotId;
    }
  }

  moveSlotInLayout(
    tabId: string,
    sourceSlotId: string,
    targetSlotId: string | null,
    zone: PanelDropZone,
  ): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    tab.layoutTree = moveLeafToTarget(tab.layoutTree, sourceSlotId, targetSlotId, zone);
    tab.maximizedSlotId = null;
    tab.activeSlotId = sourceSlotId;
  }

  setSlotModelAndEffort(
    tabId: string,
    slotId: string,
    modelId: string,
    modelLabel: string,
    effort: ReasoningEffort,
  ): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    const slot = tab?.terminals.find((s) => s.slotId === slotId);
    if (!tab || !slot || slot.kind === 'fish') return;

    let resolvedId = modelId;
    let resolvedLabel = modelLabel;

    if (slot.kind === 'agy') {
      const familyMatch = this.agentDefaults.agy_models.find(
        (m) =>
          m.label.toLowerCase() === modelLabel.toLowerCase() &&
          (m.effort ?? '').toLowerCase() === effort,
      );
      if (familyMatch) {
        resolvedId = familyMatch.id;
        resolvedLabel = familyMatch.label;
      }
    }

    slot.modelId = resolvedId;
    slot.modelLabel = resolvedLabel;
    slot.effort = effort;

    tab.activity.push({
      id: makeId('act'),
      ts: nowTime(),
      agent: slot.kind,
      cwd: slot.displayCwd,
      summary: `Modelo: ${resolvedLabel} (${effort})`,
      kind: 'control',
    });
  }

  toggleMaximizeSlot(tabId: string, slotId?: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || tab.terminals.length < 2) return;
    const target = slotId ?? tab.activeSlotId ?? tab.terminals[0]?.slotId ?? null;
    if (!target) return;
    tab.maximizedSlotId = tab.maximizedSlotId === target ? null : target;
    tab.activeSlotId = target;
  }

  async closeTab(tabId: string): Promise<void> {
    const idx = this.tabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;
    const [removed] = this.tabs.splice(idx, 1);

    await mcpResetTab(tabId).catch(() => {});
    if (removed.worktreeSession) {
      await cleanupWorktrees(removed.worktreeSession).catch(() => {});
    }

    for (const slot of removed.terminals) {
      if (slot.kind === 'fish' && slot.ptyId) {
        await killPty(slot.ptyId).catch(() => {});
      } else if (slot.kind !== 'fish') {
        await cancelAgentTurn(slot.slotId).catch(() => {});
      }
    }

    if (this.activeTabId === tabId) {
      const fallback = this.tabs[Math.max(0, idx - 1)] ?? this.tabs[0];
      this.activeTabId = fallback ? fallback.id : '';
    }
  }

  setTabDirector(tabId: string, director: 'agy' | 'codex'): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || !hasDualAgents(tab) || tab.director === director) return;

    const outgoingSlot = tab.terminals.find((s) => s.kind === tab.director);
    const hasWorkToHandOver =
      Boolean(outgoingSlot && outgoingSlot.turns.length > 0) ||
      tab.tasks.length > 0 ||
      tab.contracts.length > 0;

    if (hasWorkToHandOver) {
      void this.triggerHandover(tabId);
      return;
    }

    tab.director = director;
    tab.activity.push({
      id: makeId('act'),
      ts: nowTime(),
      agent: 'relay',
      cwd: `${folderBasename(tab.cwd)}/`,
      summary: `Director cambiado a ${director}`,
      kind: 'control',
    });
  }

  setTabPermission(tabId: string, permission: PermissionMode): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || tab.permission === permission) return;
    tab.permission = permission;
    tab.activity.push({
      id: makeId('act'),
      ts: nowTime(),
      agent: 'relay',
      cwd: `${folderBasename(tab.cwd)}/`,
      summary: `Permiso activo: ${permission}`,
      kind: 'control',
    });
  }

  restartSlot(tabId: string, slotId: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    const slot = tab?.terminals.find((s) => s.slotId === slotId);
    if (!tab || !slot) return;

    if (slot.kind === 'fish') {
      slot.appliedPermission = tab.permission;
      slot.status = 'starting';
      slot.errorMessage = null;
      slot.restartNonce += 1;
      tab.activity.push({
        id: makeId('act'),
        ts: nowTime(),
        agent: 'fish',
        cwd: slot.displayCwd,
        summary: `Terminal ${slotDisplayName(tab, slot)} reiniciada`,
        kind: 'session',
      });
    } else {
      void cancelAgentTurn(slot.slotId).catch(() => {});
      slot.sessionId = null;
      slot.turns = [];
      slot.isBusy = false;
      slot.status = 'running';
      slot.errorMessage = null;
      tab.activity.push({
        id: makeId('act'),
        ts: nowTime(),
        agent: slot.kind,
        cwd: slot.displayCwd,
        summary: `Nueva sesión iniciada para ${slotDisplayName(tab, slot)}`,
        kind: 'session',
      });
    }
  }

  async cancelSlotTurn(tabId: string, slotId: string): Promise<void> {
    const tab = this.tabs.find((t) => t.id === tabId);
    const slot = tab?.terminals.find((s) => s.slotId === slotId);
    if (!tab || !slot || !slot.isBusy) return;

    await cancelAgentTurn(slot.slotId).catch(() => {});
    slot.isBusy = false;
    const lastTurn = slot.turns[slot.turns.length - 1];
    if (lastTurn && lastTurn.status === 'running') {
      lastTurn.status = 'cancelled';
      lastTurn.durationMs = Date.now() - lastTurn.startedAt;
    }
    const now = Date.now();
    for (const cmd of tab.liveCommands) {
      if (cmd.ptyId === slot.slotId && cmd.status === 'running') {
        cmd.status = 'done';
        cmd.finishedAt = now;
      }
    }
  }

  togglePauseDual(tabId: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || !hasDualAgents(tab)) return;
    if (tab.dualRunState === 'running') {
      tab.dualRunState = 'paused';
      if (tab.teamPhase === 'executing' || tab.teamPhase === 'planning') {
        tab.teamPhase = 'paused';
      }
      for (const slot of tab.terminals) {
        if (slot.kind !== 'fish' && slot.isBusy) {
          void this.cancelSlotTurn(tabId, slot.slotId);
        }
      }
      tab.activity.push({
        id: makeId('act'),
        ts: nowTime(),
        agent: 'relay',
        cwd: `${folderBasename(tab.cwd)}/`,
        summary: 'Colaboración Dual pausada por la Mente Maestra',
        kind: 'control',
      });
      void logSessionEvent({
        tabId: tab.id,
        workspace: tab.cwd,
        kind: 'control',
        actor: 'mastermind',
        summary: 'Pausa activada por el usuario',
      });
    } else if (tab.dualRunState === 'paused') {
      tab.dualRunState = 'running';
      tab.hopCount = 0;
      tab.consecutiveErrors = 0;
      if (tab.approvedPlan) {
        tab.teamPhase = 'executing';
      }
      tab.activity.push({
        id: makeId('act'),
        ts: nowTime(),
        agent: 'relay',
        cwd: `${folderBasename(tab.cwd)}/`,
        summary: 'Colaboración Dual reanudada',
        kind: 'control',
      });
      void logSessionEvent({
        tabId: tab.id,
        workspace: tab.cwd,
        kind: 'control',
        actor: 'mastermind',
        summary: 'Colaboración reanudada',
      });
      this.drainWakeups(tab);
    }
  }

  markSlotSpawned(tabId: string, slotId: string, ptyId: string, cwd: string, displayCwd: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    const slot = tab?.terminals.find((s) => s.slotId === slotId);
    if (!slot) return;
    slot.ptyId = ptyId;
    slot.cwd = cwd;
    slot.displayCwd = displayCwd;
    slot.status = 'running';
    slot.errorMessage = null;
  }

  markSlotError(tabId: string, slotId: string, errorMessage: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    const slot = tab?.terminals.find((s) => s.slotId === slotId);
    if (!slot) return;
    slot.status = 'error';
    slot.errorMessage = errorMessage;
  }

  markPtyExited(ptyId: string): void {
    for (const tab of this.tabs) {
      const slot = tab.terminals.find((s) => s.ptyId === ptyId);
      if (slot) {
        slot.status = 'exited';
        const now = Date.now();
        for (const cmd of tab.liveCommands) {
          if (cmd.ptyId === ptyId && cmd.status === 'running') {
            cmd.status = 'done';
            cmd.finishedAt = now;
          }
        }
        tab.activity.push({
          id: makeId('act'),
          ts: nowTime(),
          agent: slot.kind,
          cwd: slot.displayCwd,
          summary: `${slotDisplayName(tab, slot)}: proceso finalizado`,
          kind: 'session',
        });
        return;
      }
    }
  }

  updatePtyCwd(ptyId: string, cwd: string, displayCwd: string): void {
    for (const tab of this.tabs) {
      const slot = tab.terminals.find((s) => s.ptyId === ptyId);
      if (slot) {
        if (slot.displayCwd !== displayCwd) {
          slot.cwd = cwd;
          slot.displayCwd = displayCwd;
          tab.activity.push({
            id: makeId('act'),
            ts: nowTime(),
            agent: slot.kind,
            cwd: displayCwd,
            summary: `Directorio activo: ${displayCwd}`,
            kind: 'cwd',
          });
        }
        return;
      }
    }
  }

  updatePtyCommands(ptyId: string, incoming: LiveCommandPayload[]): void {
    for (const tab of this.tabs) {
      const slot = tab.terminals.find((s) => s.ptyId === ptyId);
      if (!slot) continue;

      const now = Date.now();
      const activePids = new Set(incoming.map((c) => c.pid));

      for (const rec of tab.liveCommands) {
        if (rec.ptyId === ptyId && rec.status === 'running' && !activePids.has(rec.pid)) {
          rec.status = 'done';
          rec.finishedAt = now;
        }
      }

      const label = slotDisplayName(tab, slot);
      for (const item of incoming) {
        const existing = tab.liveCommands.find(
          (r) => r.ptyId === ptyId && r.pid === item.pid && r.status === 'running',
        );
        if (existing) {
          existing.cmd = item.cmd;
          existing.displayCwd = item.display_cwd;
        } else {
          tab.liveCommands.unshift({
            id: makeId('cmd'),
            pid: item.pid,
            ptyId,
            agent: slot.kind,
            slotLabel: label,
            cmd: item.cmd,
            displayCwd: item.display_cwd,
            status: 'running',
            startedAt: now,
            finishedAt: null,
          });
        }
      }

      if (tab.liveCommands.length > 24) {
        tab.liveCommands.length = 24;
      }
      return;
    }
  }

  // ===== Phase 4: Smart Handover (Relevo) & Isolated Worktrees =====

  async triggerHandover(tabId: string, customNote = ''): Promise<void> {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;

    if (!hasDualAgents(tab)) {
      this.addDualToTab(tabId);
    }

    const fromKind = tab.director;
    const toKind: 'agy' | 'codex' = fromKind === 'agy' ? 'codex' : 'agy';
    const fromSlot = tab.terminals.find((s) => s.kind === fromKind);
    const toSlot = tab.terminals.find((s) => s.kind === toKind);
    if (!fromSlot || !toSlot) return;

    // Cancel any running turn on the departing agent so they don't collide
    if (fromSlot.isBusy) {
      await this.cancelSlotTurn(tab.id, fromSlot.slotId);
    }

    const diff = await getWorkspaceGitDiff(fromSlot.cwd).catch(() => null);
    const recentTurns = fromSlot.turns.slice(-4).map((t, i) => {
      const resp = t.responseText.trim().slice(0, 700);
      return `Turno ${i + 1} — Prompt: ${t.prompt.slice(0, 260)}\nResumen: ${resp || '(sin texto)'}`;
    });

    const pendingTasks = tab.tasks
      .filter((t) => t.status !== 'done')
      .map((t) => `- ${t.id} [${t.status}] (${t.owner}): ${t.title}${t.summary ? ` — ${t.summary}` : ''}`);

    const contractsText = tab.contracts
      .slice(-4)
      .map((c) => `- ${c.name} (${c.author}): ${c.spec.slice(0, 400)}`);

    const handoverBrief = [
      `RELEVO (HANDOVER): ahora asumes el liderazgo como Director (${toKind} ★) tomando el relevo de ${fromKind}.`,
      `Workspace: ${toSlot.cwd}`,
      customNote.trim() ? `Instrucción directa de la Mente Maestra: ${customNote.trim()}` : '',
      '',
      recentTurns.length > 0
        ? `Contexto de los últimos turnos de ${fromKind}:\n${recentTurns.join('\n\n')}`
        : `(${fromKind} aún no tenía turnos registrados en este panel.)`,
      '',
      diff && diff.is_git_repo && (diff.status_short || diff.diff_stat)
        ? `Estado actual del repo (${diff.branch ?? 'HEAD'}):\n${diff.status_short}\n${diff.diff_stat}`
        : '',
      pendingTasks.length > 0 ? `Subtareas pendientes:\n${pendingTasks.join('\n')}` : '',
      contractsText.length > 0 ? `Contratos publicados:\n${contractsText.join('\n')}` : '',
      '',
      'Confirma en pocas líneas que has asumido el relevo, indica el estado exacto encontrado y propón o ejecuta el siguiente paso concreto.',
    ]
      .filter(Boolean)
      .join('\n');

    tab.director = toKind;
    tab.activeSlotId = toSlot.slotId;
    tab.collabMode = 'team';
    tab.teamPhase = 'executing';
    tab.dualRunState = 'running';

    tab.messages.push({
      id: makeId('msg'),
      ts: nowTime(),
      role: 'system',
      target: `Relevo ${fromKind} → ${toKind} ★`,
      text: `Contexto empaquetado (${recentTurns.length} turnos recientes${diff?.status_short ? ' + estado Git' : ''}). ${toKind} asume como Director.`,
    });

    void logSessionEvent({
      tabId: tab.id,
      workspace: tab.cwd,
      kind: 'handover',
      actor: 'mastermind',
      summary: `Relevo ${fromKind} → ${toKind}${customNote.trim() ? `: ${customNote.trim()}` : ''}`,
    });

    await this.dispatchToAgentSlot(
      tab,
      toSlot,
      handoverBrief,
      tab.permission,
      false,
      customNote.trim() ? `Relevo desde ${fromKind}: ${customNote.trim()}` : `Relevo desde ${fromKind}`,
    );
  }

  async enableIsolatedWorktrees(tabId: string): Promise<boolean> {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || tab.worktreeBusy) return false;

    if (!hasDualAgents(tab)) {
      this.addDualToTab(tabId);
    }

    tab.worktreeBusy = true;
    try {
      const session = await createIsolatedWorktrees(tab.cwd, tab.id);
      tab.worktreeSession = session;

      for (const slot of tab.terminals) {
        if (slot.kind === 'agy') {
          slot.cwd = session.agy_path;
          slot.displayCwd = `wt:agy (${session.agy_branch})`;
          slot.sessionId = null;
        } else if (slot.kind === 'codex') {
          slot.cwd = session.codex_path;
          slot.displayCwd = `wt:codex (${session.codex_branch})`;
          slot.sessionId = null;
        }
      }

      tab.messages.push({
        id: makeId('msg'),
        ts: nowTime(),
        role: 'system',
        target: 'Modo Aislado (git worktree)',
        text: `Worktrees aislados creados desde ${session.base_branch}:\n• agy → ${session.agy_branch}\n• codex → ${session.codex_branch}\nCada agente trabaja ahora en su copia independiente sin riesgo de colisiones. Pulsa "Aislado · Diffs" arriba para comparar y aplicar cambios.`,
      });
      tab.activity.push({
        id: makeId('act'),
        ts: nowTime(),
        agent: 'relay',
        cwd: `${folderBasename(tab.cwd)}/`,
        summary: `Modo Aislado activado (${session.agy_branch} / ${session.codex_branch})`,
        kind: 'control',
      });
      return true;
    } catch (err) {
      tab.messages.push({
        id: makeId('msg'),
        ts: nowTime(),
        role: 'system',
        target: 'Modo Aislado',
        text: `No se pudo activar Modo Aislado: ${String(err)}`,
      });
      return false;
    } finally {
      tab.worktreeBusy = false;
    }
  }

  private restoreSlotsFromWorktree(tab: WorkspaceTab): void {
    const baseDisplay = `${folderBasename(tab.cwd)}/`;
    for (const slot of tab.terminals) {
      if (slot.kind === 'agy' || slot.kind === 'codex') {
        slot.cwd = tab.cwd;
        slot.displayCwd = baseDisplay;
        slot.sessionId = null;
      }
    }
    tab.worktreeSession = null;
  }

  async applyIsolatedWorktree(tabId: string, winner: 'agy' | 'codex'): Promise<string> {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab?.worktreeSession) {
      throw new Error('No hay una sesión de worktrees activa en esta pestaña.');
    }
    tab.worktreeBusy = true;
    try {
      const msg = await applyWorktreeAgent(tab.worktreeSession, winner);
      this.restoreSlotsFromWorktree(tab);
      tab.messages.push({
        id: makeId('msg'),
        ts: nowTime(),
        role: 'system',
        target: 'Modo Aislado',
        text: msg,
      });
      tab.activity.push({
        id: makeId('act'),
        ts: nowTime(),
        agent: winner,
        cwd: `${folderBasename(tab.cwd)}/`,
        summary: `Cambios aislados de ${winner} aplicados a la rama principal`,
        kind: 'control',
      });
      return msg;
    } finally {
      tab.worktreeBusy = false;
    }
  }

  async discardIsolatedWorktrees(tabId: string): Promise<void> {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab?.worktreeSession) return;
    tab.worktreeBusy = true;
    try {
      await cleanupWorktrees(tab.worktreeSession);
      this.restoreSlotsFromWorktree(tab);
      tab.messages.push({
        id: makeId('msg'),
        ts: nowTime(),
        role: 'system',
        target: 'Modo Aislado',
        text: 'Worktrees y ramas temporales descartados. Ambos agentes vuelven a la carpeta principal.',
      });
    } finally {
      tab.worktreeBusy = false;
    }
  }

  // ===== Phase 2: Dual Team Orchestrator + MCP Bus =====

  async startTeamObjective(
    tabId: string,
    goal: string,
    attachments: ImageAttachment[] = [],
  ): Promise<void> {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;

    if (!hasDualAgents(tab)) {
      this.addDualToTab(tabId);
    }

    tab.collabMode = 'team';
    tab.teamPhase = 'planning';
    tab.dualRunState = 'running';
    tab.pendingPlan = null;
    tab.approvedPlan = null;
    tab.tasks = [];
    tab.busMessages = [];
    tab.contracts = [];
    tab.locks = [];
    tab.pendingQuestion = null;
    tab.hopCount = 0;
    tab.consecutiveErrors = 0;
    tab.pendingWakeups = [];

    await mcpResetTab(tab.id).catch(() => {});

    const directorSlot = tab.terminals.find((s) => s.kind === tab.director);
    if (!directorSlot) return;

    tab.messages.push({
      id: makeId('msg'),
      ts: nowTime(),
      role: 'user',
      target: `Director ${tab.director} ★`,
      permission: 'plan',
      cwd: `${folderBasename(tab.cwd)}/`,
      text: goal,
      attachments: attachments.length > 0 ? attachments : undefined,
    });

    void logSessionEvent({
      tabId: tab.id,
      workspace: tab.cwd,
      kind: 'session_start',
      actor: 'mastermind',
      summary: `Modo Equipo | Director: ${tab.director} | Objetivo: ${goal}`,
    });

    const peer = tab.director === 'agy' ? 'codex' : 'agy';
    const planningPrompt = [
      `Eres el DIRECTOR (${tab.director}) de una sesión colaborativa Dual en Relay junto a ${peer} sobre esta misma carpeta.`,
      `MENSAJE DE LA MENTE MAESTRA: ${goal}`,
      `REGLAS DE RESPUESTA DIRECTA EN CHAT:`,
      `1. NO modifiques ningún archivo ni ejecutes cambios destructivos en este turno.`,
      `2. Si el mensaje es solo una consulta, duda o pregunta de lectura (por ejemplo preguntar una ruta, estado o explicación) y NO requiere editar archivos ni trabajo en equipo:`,
      `   - NO llames a \`propose_plan\`.`,
      `   - Responde directamente de forma clara y concisa en español (tu respuesta aparecerá en el Chat del usuario).`,
      `3. Si el mensaje SÍ pide crear, editar, corregir, levantar servidores o ejecutar una tarea de desarrollo:`,
      `   - Analiza brevemente la estructura del proyecto si lo necesitas.`,
      `   - Llama OBLIGATORIAMENTE a la herramienta MCP \`propose_plan\` del servidor \`relay_bus\` con:`,
      `     * goal: objetivo resumido`,
      `     * summary: estrategia breve de reparto en paralelo sin pisarse archivos`,
      `     * tasks: [{ id: "T1", owner: "${tab.director}", title, details }, { id: "T2", owner: "${peer}", title, details }, ...]`,
      `     * contracts: lista corta de contratos compartidos (API, tipos, puertos, rutas)`,
      `   - Después de llamar a \`propose_plan\`, entrega un mensaje breve y amable en español resumiendo tu propuesta y esperando aprobación.`,
    ].join('\n');

    void this.dispatchToAgentSlot(
      tab,
      directorSlot,
      planningPrompt,
      'plan',
      true,
      `[Director] ${goal}`,
      attachments,
    );
  }

  async approvePlan(tabId: string): Promise<void> {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || !tab.pendingPlan) return;

    const plan = tab.pendingPlan;
    tab.approvedPlan = plan;
    tab.pendingPlan = null;
    tab.tasks = plan.tasks.map((t) => ({ ...t }));
    tab.teamPhase = 'executing';
    tab.dualRunState = 'running';
    tab.hopCount = 0;
    tab.consecutiveErrors = 0;

    await mcpSeedPlan(plan).catch(() => {});

    tab.messages.push({
      id: makeId('msg'),
      ts: nowTime(),
      role: 'system',
      target: 'Equipo',
      text: `Plan aprobado (${plan.tasks.length} subtareas). Lanzando a agy y codex en paralelo conectados al Broker MCP…`,
    });

    void logSessionEvent({
      tabId: tab.id,
      workspace: tab.cwd,
      kind: 'plan_approved',
      actor: 'mastermind',
      summary: `Plan aprobado: ${plan.goal}`,
      details: plan.tasks.map((t) => `${t.id} [${t.owner}]: ${t.title}`).join('\n'),
    });

    const agySlot = tab.terminals.find((s) => s.kind === 'agy');
    const codexSlot = tab.terminals.find((s) => s.kind === 'codex');
    const execPermission: PermissionMode = tab.permission === 'plan' ? 'autonomous' : tab.permission;

    const taskLines = plan.tasks
      .map((t) => `- ${t.id} (${t.owner}): ${t.title}${t.details ? ` — ${t.details}` : ''}`)
      .join('\n');
    const contractLines =
      plan.contracts.length > 0
        ? `Contratos previstos:\n${plan.contracts.map((c) => `- ${c}`).join('\n')}`
        : '';

    const targets: { slot: TerminalSlot; role: 'director' | 'worker'; peer: 'agy' | 'codex' }[] = [];
    if (agySlot) {
      targets.push({
        slot: agySlot,
        role: tab.director === 'agy' ? 'director' : 'worker',
        peer: 'codex',
      });
    }
    if (codexSlot) {
      targets.push({
        slot: codexSlot,
        role: tab.director === 'codex' ? 'director' : 'worker',
        peer: 'agy',
      });
    }

    for (const item of targets) {
      const myTasks = plan.tasks.filter((t) => t.owner === item.slot.kind);
      if (myTasks.length === 0 && item.role === 'worker') continue;

      const rolePrompt = [
        `PLAN APROBADO POR LA MENTE MAESTRA. Objetivo: ${plan.goal}`,
        `Tu rol: ${item.role === 'director' ? `DIRECTOR (${item.slot.kind})` : `COLABORADOR (${item.slot.kind})`}. Tu compañero: ${item.peer}.`,
        `Reparto aprobado:\n${taskLines}`,
        contractLines,
        `PROTOCOLO MCP (\`relay_bus\`):`,
        `- Usa \`update_task(task_id, "in_progress"|"done"|"blocked", summary)\` en tus subtareas.`,
        `- Si defines un esquema/API/tipos compartidos, publícalo inmediatamente con \`publish_contract(name, spec)\`.`,
        `- Si vas a editar un archivo compartido, usa \`claim_files([ruta])\` antes y \`release_files([ruta])\` al terminar.`,
        `- Para coordinar entregas o pedir revisión a ${item.peer}, usa \`send_message(to="${item.peer}", msg_type=..., body=...)\`.`,
        `- Solo si hay una duda ambigua o bloqueo real, llama a \`ask_mastermind(question)\`.`,
        item.role === 'director'
          ? `- Cuando todo esté listo y verificado, envía el resumen final con \`send_message(to="mastermind", msg_type="DONE", body=...)\`.`
          : `- Cuando acabes tus subtareas, avisa al Director con \`send_message(to="${item.peer}", msg_type="DONE", body=...)\`.`,
      ]
        .filter(Boolean)
        .join('\n');

      void this.dispatchToAgentSlot(
        tab,
        item.slot,
        rolePrompt,
        execPermission,
        true,
        `[${item.role === 'director' ? 'Equipo · Director' : 'Equipo · Colaborador'}] ${plan.goal}`,
      );
    }
  }

  async adjustPlan(tabId: string, feedback: string): Promise<void> {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || !tab.pendingPlan || !feedback.trim()) return;
    const directorSlot = tab.terminals.find((s) => s.kind === tab.director);
    if (!directorSlot) return;

    tab.teamPhase = 'planning';
    tab.dualRunState = 'running';

    tab.messages.push({
      id: makeId('msg'),
      ts: nowTime(),
      role: 'user',
      target: `Ajuste de plan → ${tab.director} ★`,
      text: feedback.trim(),
    });

    const prompt = [
      `La Mente Maestra solicita ajustar el plan anterior con este comentario: ${feedback.trim()}`,
      `NO modifiques archivos todavía. Vuelve a llamar a \`propose_plan\` con el plan actualizado y resume los cambios en español.`,
    ].join('\n');

    void this.dispatchToAgentSlot(
      tab,
      directorSlot,
      prompt,
      'plan',
      true,
      `[Ajuste de plan] ${feedback.trim()}`,
    );
  }

  cancelPlan(tabId: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    tab.pendingPlan = null;
    tab.teamPhase = 'idle';
    tab.dualRunState = 'idle';
    tab.messages.push({
      id: makeId('msg'),
      ts: nowTime(),
      role: 'system',
      target: 'Equipo',
      text: 'Plan cancelado. No se ha modificado ningún archivo.',
    });
  }

  async answerMastermindQuestion(tabId: string, answer: string): Promise<void> {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || !tab.pendingQuestion || !answer.trim()) return;

    const q = tab.pendingQuestion;
    tab.pendingQuestion = null;
    tab.teamPhase = 'executing';
    tab.dualRunState = 'running';

    tab.messages.push({
      id: makeId('msg'),
      ts: nowTime(),
      role: 'user',
      target: `Respuesta → ${q.from}`,
      text: answer.trim(),
    });

    await mcpPostMastermind(tab.id, q.from, 'ANSWER', answer.trim()).catch(() => {});

    void logSessionEvent({
      tabId: tab.id,
      workspace: tab.cwd,
      kind: 'mastermind_answer',
      actor: 'mastermind',
      summary: `Respuesta a ${q.from}: ${answer.trim()}`,
    });

    const agentKind = q.from === 'codex' ? 'codex' : 'agy';
    this.queueWakeup(tab, agentKind);
    this.drainWakeups(tab);
  }

  handleMcpEvent(ev: McpBusEvent): void {
    const tabId =
      ev.kind === 'plan_proposed'
        ? ev.plan.tab_id
        : ev.kind === 'message'
          ? ev.message.tab_id
          : ev.kind === 'contract'
            ? ev.contract.tab_id
            : ev.kind === 'mastermind_question'
              ? ev.question.tab_id
              : ev.tab_id;

    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;

    switch (ev.kind) {
      case 'plan_proposed': {
        tab.pendingPlan = ev.plan;
        tab.tasks = ev.plan.tasks.map((t) => ({ ...t }));
        tab.teamPhase = 'awaiting_approval';
        tab.dualRunState = 'idle';
        void logSessionEvent({
          tabId: tab.id,
          workspace: tab.cwd,
          kind: 'plan_proposed',
          actor: ev.plan.director,
          summary: ev.plan.summary || ev.plan.goal,
          details: ev.plan.tasks.map((t) => `${t.id} [${t.owner}]: ${t.title}`).join('\n'),
        });
        break;
      }

      case 'message': {
        tab.busMessages.push(ev.message);
        if (this.activeChatView !== 'agents' || this.activeTabId !== tab.id) {
          tab.unreadAgentMessages += 1;
        }
        void logSessionEvent({
          tabId: tab.id,
          workspace: tab.cwd,
          kind: 'mcp_message',
          actor: `${ev.message.from}→${ev.message.to}`,
          summary: `${ev.message.msg_type}${ev.message.task_id ? ` (${ev.message.task_id})` : ''}: ${ev.message.body}`,
        });

        if (ev.message.to === 'mastermind') {
          tab.messages.push({
            id: makeId('msg'),
            ts: nowTime(),
            role: 'director',
            target: `${ev.message.from} ★ · ${ev.message.msg_type}`,
            text: ev.message.body,
          });
          if (ev.message.msg_type === 'DONE') {
            tab.teamPhase = 'completed';
            tab.dualRunState = 'idle';
            tab.pendingWakeups = [];
          }
        } else if (
          (ev.message.to === 'agy' || ev.message.to === 'codex') &&
          ev.message.from !== 'mastermind' &&
          tab.teamPhase === 'executing' &&
          tab.dualRunState === 'running'
        ) {
          // Avoid redundant wakeup when target agent already completed all its assigned tasks and receives a passive DONE notice
          const recipientTasks = tab.tasks.filter((t) => t.owner === ev.message.to);
          const recipientAllDone =
            recipientTasks.length > 0 && recipientTasks.every((t) => t.status === 'done');
          const isPassiveDoneForWorker =
            ev.message.to !== tab.director && ev.message.msg_type === 'DONE' && recipientAllDone;

          if (!isPassiveDoneForWorker) {
            this.queueWakeup(tab, ev.message.to);
            this.drainWakeups(tab);
          }
        }
        break;
      }

      case 'contract': {
        const idx = tab.contracts.findIndex((c) => c.name === ev.contract.name);
        if (idx >= 0) {
          tab.contracts[idx] = ev.contract;
        } else {
          tab.contracts.push(ev.contract);
        }
        void logSessionEvent({
          tabId: tab.id,
          workspace: tab.cwd,
          kind: 'contract',
          actor: ev.contract.author,
          summary: ev.contract.name,
          details: ev.contract.spec,
        });
        break;
      }

      case 'task_updated': {
        const task = tab.tasks.find((t) => t.id === ev.task_id);
        if (task) {
          task.status = ev.status;
          task.summary = ev.summary;
        } else {
          tab.tasks.push({
            id: ev.task_id,
            owner: ev.by,
            title: ev.task_id,
            details: '',
            status: ev.status,
            summary: ev.summary,
          });
        }
        void logSessionEvent({
          tabId: tab.id,
          workspace: tab.cwd,
          kind: 'task',
          actor: ev.by,
          summary: `${ev.task_id} -> ${ev.status}${ev.summary ? ` (${ev.summary})` : ''}`,
        });
        break;
      }

      case 'locks_changed': {
        tab.locks = ev.locks;
        break;
      }

      case 'mastermind_question': {
        tab.pendingQuestion = ev.question;
        tab.teamPhase = 'waiting_mastermind';
        tab.dualRunState = 'paused';
        tab.pendingWakeups = [];
        void logSessionEvent({
          tabId: tab.id,
          workspace: tab.cwd,
          kind: 'question',
          actor: ev.question.from,
          summary: ev.question.question,
          details: ev.question.context ?? undefined,
        });
        break;
      }
    }
  }

  private queueWakeup(tab: WorkspaceTab, agent: 'agy' | 'codex'): void {
    if (!tab.pendingWakeups.includes(agent)) {
      tab.pendingWakeups.push(agent);
    }
  }

  private drainWakeups(tab: WorkspaceTab): void {
    if (tab.teamPhase !== 'executing' || tab.dualRunState !== 'running') return;
    if (tab.pendingWakeups.length === 0) return;

    const remaining: ('agy' | 'codex')[] = [];
    for (const agent of tab.pendingWakeups) {
      const slot = tab.terminals.find((s) => s.kind === agent);
      if (!slot) continue;
      if (slot.isBusy) {
        remaining.push(agent);
        continue;
      }
      if (tab.hopCount >= this.maxHops) {
        tab.dualRunState = 'paused';
        tab.teamPhase = 'paused';
        tab.messages.push({
          id: makeId('msg'),
          ts: nowTime(),
          role: 'system',
          target: 'Protección de cuotas',
          text: `Límite anti-bucle alcanzado (${this.maxHops} relevos automáticos). Revisa el avance y pulsa ▶ Reanudar si deseas continuar.`,
        });
        remaining.push(agent);
        break;
      }

      tab.hopCount += 1;
      const execPermission: PermissionMode =
        tab.permission === 'plan' ? 'autonomous' : tab.permission;
      const wakeupPrompt = [
        `[BUS relay_bus — Relevo #${tab.hopCount}] Tienes mensajes o contratos nuevos del equipo.`,
        `1. Llama a \`read_messages(since_id=0)\` para revisar el estado actual del bus.`,
        `2. Atiende los mensajes pendientes que vayan dirigidos a ti (${agent}), actualiza tus tareas con \`update_task\` y coordina el cierre.`,
        agent === tab.director
          ? `3. Si todas las subtareas ya están completadas y verificadas, envía el resumen final con \`send_message(to="mastermind", msg_type="DONE", body=...)\`.`
          : `3. Cuando termines tu parte, avisa al Director con \`send_message(to="${tab.director}", msg_type="DONE", body=...)\`.`,
      ].join('\n');

      void this.dispatchToAgentSlot(
        tab,
        slot,
        wakeupPrompt,
        execPermission,
        true,
        `[Relevo MCP #${tab.hopCount}] Coordinando vía relay_bus`,
      );
    }
    tab.pendingWakeups = remaining;
  }

  handleAgentEvent(ev: AgentStreamEvent): void {
    for (const tab of this.tabs) {
      const slot = tab.terminals.find((s) => s.slotId === ev.slot_id);
      if (!slot) continue;

      const currentTurn = slot.turns[slot.turns.length - 1];
      const label = slotDisplayName(tab, slot);
      this.scheduleSessionSave(tab.id);

      switch (ev.kind) {
        case 'session':
          slot.sessionId = ev.session_id;
          break;

        case 'delta':
          if (currentTurn) {
            currentTurn.responseText += ev.text;
          }
          break;

        case 'tool_start': {
          if (currentTurn) {
            const exists = currentTurn.tools.find((t) => t.toolId === ev.tool_id);
            if (!exists) {
              currentTurn.tools.push({
                toolId: ev.tool_id,
                name: ev.name,
                summary: ev.summary,
                isCommand: ev.is_command,
                cwd: ev.cwd,
                status: 'running',
                output: null,
                exitCode: null,
                durationMs: null,
              });
            }
          }
          if (ev.is_command) {
            tab.liveCommands.unshift({
              id: `agent-cmd-${ev.tool_id}`,
              pid: 0,
              ptyId: slot.slotId,
              agent: slot.kind,
              slotLabel: label,
              cmd: ev.summary,
              displayCwd: ev.cwd,
              status: 'running',
              startedAt: Date.now(),
              finishedAt: null,
            });
            if (tab.liveCommands.length > 24) tab.liveCommands.length = 24;
          }
          break;
        }

        case 'tool_end': {
          if (currentTurn) {
            const tool = currentTurn.tools.find((t) => t.toolId === ev.tool_id);
            if (tool) {
              tool.status = ev.status === 'error' ? 'error' : 'done';
              tool.output = ev.output;
              tool.exitCode = ev.exit_code;
              tool.durationMs = ev.duration_ms;
            }
            if (tool?.isCommand) {
              void logSessionEvent({
                tabId: tab.id,
                workspace: tab.cwd,
                kind: 'command',
                actor: slot.kind,
                summary: `${tool.cwd} $ ${tool.summary} -> exit ${ev.exit_code ?? 0}`,
              });
            }
          }
          const liveRec = tab.liveCommands.find(
            (c) => c.id === `agent-cmd-${ev.tool_id}` && c.status === 'running',
          );
          if (liveRec) {
            liveRec.status = 'done';
            liveRec.finishedAt = Date.now();
          }
          break;
        }

        case 'usage': {
          if (currentTurn && currentTurn.status === 'running') {
            if (ev.cumulative) {
              currentTurn.inputTokens = ev.input_tokens;
              currentTurn.cachedTokens = ev.cached_tokens;
              currentTurn.outputTokens = ev.output_tokens;
              currentTurn.thinkingTokens = ev.thinking_tokens;
              currentTurn.totalTokens = ev.total_tokens || ev.input_tokens + ev.output_tokens;
            } else {
              currentTurn.inputTokens = (currentTurn.inputTokens ?? 0) + ev.input_tokens;
              currentTurn.cachedTokens = (currentTurn.cachedTokens ?? 0) + ev.cached_tokens;
              currentTurn.outputTokens = (currentTurn.outputTokens ?? 0) + ev.output_tokens;
              currentTurn.thinkingTokens = (currentTurn.thinkingTokens ?? 0) + ev.thinking_tokens;
              const nextTotal =
                (currentTurn.totalTokens ?? 0) +
                (ev.total_tokens || ev.input_tokens + ev.output_tokens);
              currentTurn.totalTokens = nextTotal;
            }
          }
          break;
        }

        case 'done': {
          slot.isBusy = false;
          tab.consecutiveErrors = 0;
          if (currentTurn && currentTurn.status === 'running') {
            if (!currentTurn.responseText.trim() && ev.final_text) {
              currentTurn.responseText = ev.final_text;
            }
            // Safety net: no tool step can remain visually stuck in `running` once the turn finishes
            for (const tool of currentTurn.tools) {
              if (tool.status === 'running') {
                tool.status = 'done';
              }
            }
            currentTurn.deniedActions = ev.denied_actions;
            if (ev.input_tokens !== null) currentTurn.inputTokens = ev.input_tokens;
            if (ev.cached_tokens !== null) currentTurn.cachedTokens = ev.cached_tokens;
            if (ev.output_tokens !== null) currentTurn.outputTokens = ev.output_tokens;
            if (ev.thinking_tokens !== null) currentTurn.thinkingTokens = ev.thinking_tokens;
            if (ev.total_tokens !== null) {
              currentTurn.totalTokens = ev.total_tokens;
            } else if (currentTurn.inputTokens !== null || currentTurn.outputTokens !== null) {
              currentTurn.totalTokens =
                (currentTurn.inputTokens ?? 0) + (currentTurn.outputTokens ?? 0);
            }
            currentTurn.durationMs = ev.duration_ms || Date.now() - currentTurn.startedAt;
            currentTurn.status = 'done';
          }
          const finalIn = ev.input_tokens ?? currentTurn?.inputTokens ?? 0;
          const finalCached = ev.cached_tokens ?? currentTurn?.cachedTokens ?? 0;
          const finalOut = ev.output_tokens ?? currentTurn?.outputTokens ?? 0;
          const finalThink = ev.thinking_tokens ?? currentTurn?.thinkingTokens ?? 0;
          if (slot.kind === 'agy') {
            this.sessionTokens.agyInput += finalIn;
            this.sessionTokens.agyCached += finalCached;
            this.sessionTokens.agyOutput += finalOut;
            this.sessionTokens.agyThinking += finalThink;
            this.sessionTokens.agyTurns += 1;
            void this.refreshQuotas(true);
          } else if (slot.kind === 'codex') {
            this.sessionTokens.codexInput += finalIn;
            this.sessionTokens.codexCached += finalCached;
            this.sessionTokens.codexOutput += finalOut;
            this.sessionTokens.codexThinking += finalThink;
            this.sessionTokens.codexTurns += 1;
            void this.refreshQuotas(true);
          }
          const now = Date.now();
          for (const c of tab.liveCommands) {
            if (c.ptyId === slot.slotId && c.status === 'running') {
              c.status = 'done';
              c.finishedAt = now;
            }
          }

          // Mirror Director responses directly into Chat when in Team mode
          const finalReply = currentTurn?.responseText.trim() ?? '';
          if (tab.collabMode === 'team' && slot.kind === tab.director) {
            if (tab.teamPhase === 'planning' && !tab.pendingPlan) {
              // Read-only consultation / direct answer from Orchestrator (no Plan Card needed)
              tab.teamPhase = 'idle';
              tab.dualRunState = 'idle';
              if (finalReply) {
                tab.messages.push({
                  id: makeId('msg'),
                  ts: nowTime(),
                  role: 'director',
                  target: `${slot.kind} ★`,
                  text: finalReply,
                });
              }
            } else if (tab.teamPhase === 'awaiting_approval' && finalReply) {
              // Director proposed a plan AND wrote a summary -> mirror summary in Chat right alongside the Plan Card
              const alreadyPosted = tab.messages
                .slice(-3)
                .some((m) => m.role === 'director' && m.text === finalReply);
              if (!alreadyPosted) {
                tab.messages.push({
                  id: makeId('msg'),
                  ts: nowTime(),
                  role: 'director',
                  target: `${slot.kind} ★`,
                  text: finalReply,
                });
              }
            }
          }

          // Drain queued MCP wakeups now that this agent is idle
          if (tab.teamPhase === 'executing' && tab.dualRunState === 'running') {
            this.drainWakeups(tab);

            // Mirror Director's reply into Chat whenever it finishes a turn in Team execution
            if (slot.kind === tab.director && finalReply) {
              const alreadyPosted = tab.messages
                .slice(-4)
                .some((m) => m.role === 'director' && m.text === finalReply);
              if (!alreadyPosted) {
                tab.messages.push({
                  id: makeId('msg'),
                  ts: nowTime(),
                  role: 'director',
                  target: `${slot.kind} ★`,
                  text: finalReply,
                });
              }
              const anyBusy = tab.terminals.some((t) => t.kind !== 'fish' && t.isBusy);
              const allDone = tab.tasks.length > 0 && tab.tasks.every((t) => t.status === 'done');
              if (!anyBusy && tab.pendingWakeups.length === 0 && allDone) {
                tab.teamPhase = 'completed';
                tab.dualRunState = 'idle';
              }
            }
          }
          break;
        }

        case 'error': {
          slot.isBusy = false;
          if (currentTurn && currentTurn.status === 'running') {
            currentTurn.status = 'error';
            currentTurn.errorMessage = ev.message;
            currentTurn.durationMs = Date.now() - currentTurn.startedAt;
          }
          if (tab.teamPhase === 'planning') {
            tab.teamPhase = 'idle';
            tab.dualRunState = 'idle';
            tab.pendingWakeups = [];
            tab.messages.push({
              id: makeId('msg'),
              ts: nowTime(),
              role: 'system',
              target: `${slot.kind} ★`,
              text: `Error durante la planificación: ${ev.message}`,
            });
          } else if (tab.teamPhase === 'executing') {
            tab.consecutiveErrors += 1;
            if (tab.consecutiveErrors >= 2) {
              tab.dualRunState = 'paused';
              tab.teamPhase = 'paused';
              tab.pendingWakeups = [];
              tab.messages.push({
                id: makeId('msg'),
                ts: nowTime(),
                role: 'system',
                target: 'Escalado automático',
                text: `Se produjeron 2 fallos consecutivos (${ev.message}). Colaboración pausada para revisión de la Mente Maestra.`,
              });
            }
          }
          break;
        }
      }
      return;
    }
  }

  clearFinishedCommands(tabId: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    tab.liveCommands = tab.liveCommands.filter((c) => c.status === 'running');
  }

  getDefaultTargetSlot(tab: WorkspaceTab): TerminalSlot | null {
    if (tab.terminals.length === 0) return null;
    const active = tab.terminals.find((s) => s.slotId === tab.activeSlotId);
    return active ?? tab.terminals[0];
  }

  async dispatchToAgentSlot(
    tab: WorkspaceTab,
    slot: TerminalSlot,
    prompt: string,
    permissionOverride?: PermissionMode,
    attachMcp = false,
    displayPrompt?: string,
    attachments: ImageAttachment[] = [],
  ): Promise<void> {
    const perm = permissionOverride ?? tab.permission;
    slot.appliedPermission = perm;
    slot.isBusy = true;
    slot.status = 'running';

    const mirroredInChat = attachMcp && tab.collabMode === 'team' && slot.kind === tab.director;

    slot.turns.push({
      id: makeId('turn'),
      ts: nowTime(),
      prompt: displayPrompt ?? prompt,
      attachments: attachments.length > 0 ? attachments : undefined,
      permission: perm,
      responseText: '',
      tools: [],
      status: 'running',
      errorMessage: null,
      deniedActions: [],
      mirroredInChat,
      inputTokens: null,
      cachedTokens: null,
      outputTokens: null,
      thinkingTokens: null,
      totalTokens: null,
      durationMs: null,
      startedAt: Date.now(),
    });

    await runAgentTurn({
      tabId: tab.id,
      slotId: slot.slotId,
      kind: slot.kind,
      permission: perm,
      cwd: slot.cwd,
      sessionId: slot.sessionId,
      model: slot.modelId || null,
      effort: slot.effort || null,
      attachMcp,
      prompt,
      images: attachments.map((a) => a.path),
    }).catch((err) => {
      slot.isBusy = false;
      const last = slot.turns[slot.turns.length - 1];
      if (last) {
        last.status = 'error';
        last.errorMessage = String(err);
      }
    });
  }

  async retryTurnAutonomous(tabId: string, slotId: string, prompt: string): Promise<void> {
    const tab = this.tabs.find((t) => t.id === tabId);
    const slot = tab?.terminals.find((s) => s.slotId === slotId);
    if (!tab || !slot || slot.kind === 'fish') return;
    tab.permission = 'autonomous';
    await this.dispatchToAgentSlot(tab, slot, prompt, 'autonomous', tab.collabMode === 'team');
  }

  async sendChatPrompt(
    tabId: string,
    rawText: string,
    attachments: ImageAttachment[] = [],
  ): Promise<void> {
    const text = rawText.trim();
    if (!text && attachments.length === 0) return;
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;
    const fallbackTitle =
      attachments.length === 1
        ? `Imagen: ${attachments[0].name}`
        : `${attachments.length} imágenes adjuntas`;
    if (tab.title === 'Nueva conversación') {
      tab.title = (text || fallbackTitle).slice(0, 72);
    }
    this.scheduleSessionSave(tab.id);

    // Intercept `/dual <objetivo>` or `/team <objetivo>` even in Manual mode
    const dualMatch = text.match(/^\/(dual|team)\b\s*(.*)$/is);
    if (dualMatch) {
      const goal = dualMatch[2].trim();
      if (!goal && attachments.length === 0) {
        if (hasDualAgents(tab)) {
          this.setTabCollabMode(tab.id, 'team');
        } else {
          this.addDualToTab(tab.id);
          this.setTabCollabMode(tab.id, 'team');
        }
        return;
      }
      await this.startTeamObjective(
        tab.id,
        goal || 'Analiza las imágenes adjuntas.',
        attachments,
      );
      return;
    }

    if (tab.terminals.length === 0) {
      tab.messages.push({
        id: makeId('msg'),
        ts: nowTime(),
        role: 'system',
        target: 'relay',
        text: 'Despliega primero al menos un panel (agy, codex o fish) con Ctrl+N o el lanzador.',
      });
      return;
    }

    // Local Relay slash commands
    if (text.startsWith('/') && attachments.length === 0) {
      const handled = await this.tryHandleLocalSlashCommand(tab, text);
      if (handled) return;
    }

    // If an agent is waiting on `ask_mastermind`, treat the user's message as the answer!
    if (tab.pendingQuestion && text) {
      await this.answerMastermindQuestion(tab.id, text);
      return;
    }

    // If awaiting Plan approval: short confirmation approves, anything else adjusts the plan
    if (tab.teamPhase === 'awaiting_approval' && tab.pendingPlan && !text.startsWith('@') && text) {
      const normalized = text.trim().toLowerCase().replace(/[!.,]+$/, '');
      if (['si', 'sí', 'ok', 'vale', 'dale', 'procede', 'aprobar', 'aprobado', 'adelante'].includes(normalized)) {
        await this.approvePlan(tab.id);
      } else {
        await this.adjustPlan(tab.id, text);
      }
      return;
    }

    // If in Team mode and no explicit @mention override, route through the Orchestrator!
    if (tab.collabMode === 'team' && hasDualAgents(tab) && !text.startsWith('@')) {
      const effectiveGoal = text || 'Analiza las imágenes adjuntas.';
      if (tab.teamPhase === 'idle' || tab.teamPhase === 'completed') {
        await this.startTeamObjective(tab.id, effectiveGoal, attachments);
        return;
      }
      // Steering/follow-up message to the Director during an active or paused Team session
      const directorSlot = tab.terminals.find((s) => s.kind === tab.director);
      if (directorSlot) {
        tab.dualRunState = 'running';
        tab.teamPhase = 'executing';
        tab.messages.push({
          id: makeId('msg'),
          ts: nowTime(),
          role: 'user',
          target: `Director ${tab.director} ★`,
          permission: tab.permission,
          cwd: `${folderBasename(tab.cwd)}/`,
          text,
          attachments: attachments.length > 0 ? attachments : undefined,
        });
        void logSessionEvent({
          tabId: tab.id,
          workspace: tab.cwd,
          kind: 'steering',
          actor: 'mastermind',
          summary: effectiveGoal,
        });
        const execPerm: PermissionMode = tab.permission === 'plan' ? 'autonomous' : tab.permission;
        void this.dispatchToAgentSlot(
          tab,
          directorSlot,
          effectiveGoal,
          execPerm,
          true,
          undefined,
          attachments,
        );
        return;
      }
    }

    // Manual mode routing (or explicit @mention override)
    let cleanPrompt = text;
    let targetSlots: TerminalSlot[] = [];
    let targetLabel = '';

    const numMatch = text.match(/^@(\d+)\b\s*(.*)$/s);
    if (numMatch) {
      const idx = parseInt(numMatch[1], 10) - 1;
      const chosen = tab.terminals[idx];
      cleanPrompt = numMatch[2].trim();
      if (chosen) {
        targetSlots = [chosen];
        targetLabel = `${idx + 1} · ${slotDisplayName(tab, chosen)}`;
      }
    } else if (/^@(ambos|all|todos)\b/i.test(text)) {
      cleanPrompt = text.replace(/^@(ambos|all|todos)\s*/i, '').trim();
      targetSlots = [...tab.terminals];
      targetLabel = 'todos';
    } else if (/^@agy\b/i.test(text)) {
      cleanPrompt = text.replace(/^@agy\s*/i, '').trim();
      targetSlots = tab.terminals.filter((s) => s.kind === 'agy');
      targetLabel = 'agy';
    } else if (/^@codex\b/i.test(text)) {
      cleanPrompt = text.replace(/^@codex\s*/i, '').trim();
      targetSlots = tab.terminals.filter((s) => s.kind === 'codex');
      targetLabel = 'codex';
    } else if (/^@fish\b/i.test(text)) {
      cleanPrompt = text.replace(/^@fish\s*/i, '').trim();
      const activeFish = tab.terminals.find(
        (s) => s.slotId === tab.activeSlotId && s.kind === 'fish',
      );
      const chosen = activeFish ?? tab.terminals.find((s) => s.kind === 'fish');
      if (chosen) {
        targetSlots = [chosen];
        targetLabel = slotDisplayName(tab, chosen);
      }
    } else {
      const chosen = this.getDefaultTargetSlot(tab);
      if (chosen) {
        targetSlots = [chosen];
        const isDir = hasDualAgents(tab) && chosen.kind === tab.director;
        targetLabel = isDir ? `${slotDisplayName(tab, chosen)} ★` : slotDisplayName(tab, chosen);
      }
    }

    const activeCwd = targetSlots[0]?.displayCwd ?? `${folderBasename(tab.cwd)}/`;
    const agentPrompt = cleanPrompt || 'Analiza las imágenes adjuntas.';
    const attachmentSummary =
      attachments.length > 0
        ? ` [${attachments.length} ${attachments.length === 1 ? 'imagen' : 'imágenes'}]`
        : '';

    tab.messages.push({
      id: makeId('msg'),
      ts: nowTime(),
      role: 'user',
      target: targetLabel || 'sin destino',
      permission: targetSlots.some((s) => s.kind !== 'fish') ? tab.permission : undefined,
      cwd: activeCwd,
      text: cleanPrompt,
      attachments: attachments.length > 0 ? attachments : undefined,
    });

    if (targetSlots.length === 0) {
      tab.messages.push({
        id: makeId('msg'),
        ts: nowTime(),
        role: 'system',
        target: 'relay',
        text: 'No hay ningún panel abierto para ese destino.',
      });
      return;
    }

    for (const slot of targetSlots) {
      if (slot.kind === 'fish') {
        if (!slot.ptyId || slot.status !== 'running') continue;
        const quotedPaths = attachments
          .map((a) => `'${a.path.replace(/'/g, "'\\''")}'`)
          .join(' ');
        const fishCmd = [cleanPrompt, quotedPaths].filter(Boolean).join(' ');
        await sendPrompt(slot.ptyId, fishCmd).catch((err) => {
          tab.messages.push({
            id: makeId('msg'),
            ts: nowTime(),
            role: 'system',
            target: 'fish',
            text: `Error enviando comando a fish: ${String(err)}`,
          });
        });
      } else {
        void this.dispatchToAgentSlot(
          tab,
          slot,
          agentPrompt,
          undefined,
          false,
          cleanPrompt || fallbackTitle,
          attachments,
        );
      }

      const logLine = `${cleanPrompt || fallbackTitle}${cleanPrompt ? attachmentSummary : ''}`;
      void logSessionEvent({
        tabId: tab.id,
        workspace: tab.cwd,
        kind: 'prompt',
        actor: slot.kind,
        summary: logLine,
      });

      tab.activity.push({
        id: makeId('act'),
        ts: nowTime(),
        agent: slot.kind,
        cwd: slot.displayCwd,
        summary: logLine.length > 84 ? `${logLine.slice(0, 84)}…` : logLine,
        kind: 'prompt',
      });
    }
  }

  private async tryHandleLocalSlashCommand(tab: WorkspaceTab, text: string): Promise<boolean> {
    const [rawCmd, ...restParts] = text.trim().split(/\s+/);
    const cmd = rawCmd.toLowerCase();
    const arg = restParts.join(' ').trim();
    const target = this.getDefaultTargetSlot(tab);

    if (cmd === '/usage') {
      this.activeSection = 'quotas';
      void this.refreshQuotas();
      return true;
    }

    if (cmd === '/handover' || cmd === '/relevo') {
      await this.triggerHandover(tab.id, arg);
      return true;
    }

    if (cmd === '/new' || cmd === '/clear') {
      if (target) {
        this.restartSlot(tab.id, target.slotId);
        tab.messages.push({
          id: makeId('msg'),
          ts: nowTime(),
          role: 'system',
          target: slotDisplayName(tab, target),
          text: `Conversación reiniciada en ${slotDisplayName(tab, target)}.`,
        });
      }
      return true;
    }

    if (cmd === '/stop') {
      if (target && target.kind !== 'fish') {
        await this.cancelSlotTurn(tab.id, target.slotId);
        tab.messages.push({
          id: makeId('msg'),
          ts: nowTime(),
          role: 'system',
          target: slotDisplayName(tab, target),
          text: `Turno detenido en ${slotDisplayName(tab, target)}.`,
        });
      }
      return true;
    }

    if (cmd === '/mode' || cmd === '/permissions') {
      const norm = arg.toLowerCase();
      const map: Record<string, PermissionMode> = {
        plan: 'plan',
        ask: 'ask',
        preguntar: 'ask',
        'auto-edit': 'auto-edit',
        'accept-edits': 'auto-edit',
        auto: 'autonomous',
        autonomous: 'autonomous',
        autonomo: 'autonomous',
        autónomo: 'autonomous',
      };
      const next = map[norm];
      if (!next) {
        tab.messages.push({
          id: makeId('msg'),
          ts: nowTime(),
          role: 'system',
          target: 'relay',
          text: 'Uso: /mode plan | ask | auto-edit | autonomous',
        });
        return true;
      }
      this.setTabPermission(tab.id, next);
      tab.messages.push({
        id: makeId('msg'),
        ts: nowTime(),
        role: 'system',
        target: 'relay',
        text: `Modo de permisos cambiado a ${next}.`,
      });
      return true;
    }

    if (cmd === '/effort') {
      if (!target || target.kind === 'fish') return false;
      const norm = arg.toLowerCase();
      if (norm === 'low' || norm === 'medium' || norm === 'high' || norm === 'xhigh') {
        this.setSlotModelAndEffort(tab.id, target.slotId, target.modelId, target.modelLabel, norm);
        tab.messages.push({
          id: makeId('msg'),
          ts: nowTime(),
          role: 'system',
          target: slotDisplayName(tab, target),
          text: `Effort de ${slotDisplayName(tab, target)} cambiado a ${norm} (${target.modelLabel}).`,
        });
      } else {
        tab.messages.push({
          id: makeId('msg'),
          ts: nowTime(),
          role: 'system',
          target: slotDisplayName(tab, target),
          text: 'Uso: /effort low | medium | high | xhigh',
        });
      }
      return true;
    }

    if (cmd === '/model') {
      if (!target || target.kind === 'fish') return false;
      if (!arg) {
        tab.messages.push({
          id: makeId('msg'),
          ts: nowTime(),
          role: 'system',
          target: slotDisplayName(tab, target),
          text: `Modelo actual en ${slotDisplayName(tab, target)}: ${target.modelLabel} (${target.effort}). Usa /model <nombre> o haz clic en la píldora de su cabecera.`,
        });
        return true;
      }
      const query = arg.toLowerCase();
      const catalog =
        target.kind === 'agy' ? this.agentDefaults.agy_models : this.agentDefaults.codex_models;
      const found = catalog.find(
        (m) =>
          m.id.toLowerCase() === query ||
          m.label.toLowerCase() === query ||
          m.id.toLowerCase().includes(query) ||
          m.label.toLowerCase().includes(query),
      );
      const nextId = found?.id ?? arg;
      const nextLabel = found?.label ?? arg;
      const nextEffort = found?.effort ? normalizeEffort(found.effort) : target.effort;
      this.setSlotModelAndEffort(tab.id, target.slotId, nextId, nextLabel, nextEffort);
      tab.messages.push({
        id: makeId('msg'),
        ts: nowTime(),
        role: 'system',
        target: slotDisplayName(tab, target),
        text: `Modelo cambiado a ${nextLabel} (${nextEffort}).`,
      });
      return true;
    }

    return false;
  }
}
