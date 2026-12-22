import { applyCaelestiaTheme, FALLBACK_SCHEME } from './caelestia';
import { cancelAgentTurn, killPty, runAgentTurn, sendPrompt } from './ipc';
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
  type LiveCommandPayload,
  type PermissionMode,
  type RailSection,
  type ReasoningEffort,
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
    chatSide: 'right',
    chatWidth: 290,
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
  return {
    slotId: makeId(`pane-${kind}`),
    kind,
    ptyId: null,
    sessionId: null,
    modelId: isAgy ? defaults.agy_model : isCodex ? defaults.codex_model : '',
    modelLabel: isAgy ? defaults.agy_model_label : isCodex ? defaults.codex_model : '',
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

  chatSide = $state<ChatSide>('right');
  chatWidth = $state<number>(290);
  chatCollapsed = $state<boolean>(false);

  initialCwd = $state<string>('');
  tabs = $state<WorkspaceTab[]>([]);
  activeTabId = $state<string>('');

  constructor() {
    const prefs = loadPrefs();
    this.windowOpacity = prefs.windowOpacity;
    this.caelestiaSync = prefs.caelestiaSync;
    this.terminalFontSize = prefs.terminalFontSize;
    this.defaultDirector = prefs.defaultDirector;
    this.defaultPermission = prefs.defaultPermission;
    this.chatSide = prefs.chatSide;
    this.chatWidth = prefs.chatWidth;
    this.chatCollapsed = prefs.chatCollapsed;
  }

  activeTab = $derived.by(() => {
    return this.tabs.find((t) => t.id === this.activeTabId) ?? this.tabs[0] ?? null;
  });

  savePrefs(): void {
    try {
      const payload: StoredPrefs = {
        windowOpacity: this.windowOpacity,
        caelestiaSync: this.caelestiaSync,
        terminalFontSize: this.terminalFontSize,
        defaultDirector: this.defaultDirector,
        defaultPermission: this.defaultPermission,
        chatSide: this.chatSide,
        chatWidth: this.chatWidth,
        chatCollapsed: this.chatCollapsed,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage errors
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

  createTab(preset: TabPreset = 'empty', cwd?: string): WorkspaceTab {
    const resolvedCwd = (cwd && cwd.trim()) || this.activeTab?.cwd || this.initialCwd || '/home/dey';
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
      cwd: resolvedCwd,
      director,
      permission,
      dualRunState: 'idle',
      maximizedSlotId: null,
      activeSlotId: terminals[0]?.slotId ?? null,
      layoutTree,
      terminals,
      liveCommands: [],
      messages: [
        {
          id: makeId('msg'),
          ts: nowTime(),
          role: 'system',
          target: folderBasename(resolvedCwd),
          cwd: `${folderBasename(resolvedCwd)}/`,
          text:
            terminals.length === 0
              ? `Espacio listo en ${folderBasename(resolvedCwd)}/. Elige qué desplegar (o pulsa Ctrl+N); arrastra cabeceras para reubicar paneles arriba, abajo o a los lados.`
              : `Espacio iniciado en ${folderBasename(resolvedCwd)}/. Escribe / para ver comandos disponibles, Ctrl+N para acoplar paneles y arrastra cabeceras para reorganizar.`,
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
    return tab;
  }

  setTabCwd(tabId: string, cwd: string): void {
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab || !cwd.trim()) return;
    tab.cwd = cwd.trim();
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
      summary: `Despliegue Dual acoplado (Director: ${tab.director})`,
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
      tab.dualRunState = 'idle';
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

    // For agy, if switching effort within the same model family, pick the matching model variant id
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
    } else if (tab.dualRunState === 'paused') {
      tab.dualRunState = 'running';
      tab.activity.push({
        id: makeId('act'),
        ts: nowTime(),
        agent: 'relay',
        cwd: `${folderBasename(tab.cwd)}/`,
        summary: 'Colaboración Dual reanudada',
        kind: 'control',
      });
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

  handleAgentEvent(ev: AgentStreamEvent): void {
    for (const tab of this.tabs) {
      const slot = tab.terminals.find((s) => s.slotId === ev.slot_id);
      if (!slot) continue;

      const currentTurn = slot.turns[slot.turns.length - 1];
      const label = slotDisplayName(tab, slot);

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

        case 'done': {
          slot.isBusy = false;
          if (currentTurn && currentTurn.status === 'running') {
            if (!currentTurn.responseText.trim() && ev.final_text) {
              currentTurn.responseText = ev.final_text;
            }
            currentTurn.deniedActions = ev.denied_actions;
            currentTurn.inputTokens = ev.input_tokens;
            currentTurn.outputTokens = ev.output_tokens;
            currentTurn.durationMs = ev.duration_ms || Date.now() - currentTurn.startedAt;
            currentTurn.status = 'done';
          }
          const now = Date.now();
          for (const c of tab.liveCommands) {
            if (c.ptyId === slot.slotId && c.status === 'running') {
              c.status = 'done';
              c.finishedAt = now;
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
  ): Promise<void> {
    const perm = permissionOverride ?? tab.permission;
    slot.appliedPermission = perm;
    slot.isBusy = true;
    slot.status = 'running';

    slot.turns.push({
      id: makeId('turn'),
      ts: nowTime(),
      prompt,
      permission: perm,
      responseText: '',
      tools: [],
      status: 'running',
      errorMessage: null,
      deniedActions: [],
      inputTokens: null,
      outputTokens: null,
      durationMs: null,
      startedAt: Date.now(),
    });

    await runAgentTurn({
      slotId: slot.slotId,
      kind: slot.kind,
      permission: perm,
      cwd: slot.cwd,
      sessionId: slot.sessionId,
      model: slot.modelId || null,
      effort: slot.effort || null,
      prompt,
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
    await this.dispatchToAgentSlot(tab, slot, prompt, 'autonomous');
  }

  async sendChatPrompt(tabId: string, rawText: string): Promise<void> {
    const text = rawText.trim();
    if (!text) return;
    const tab = this.tabs.find((t) => t.id === tabId);
    if (!tab) return;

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

    // Intercept Relay local slash commands (/effort, /model, /mode, /permissions, /new, /clear, /stop, /usage)
    if (text.startsWith('/')) {
      const handled = await this.tryHandleLocalSlashCommand(tab, text);
      if (handled) return;
    }

    let cleanPrompt = text;
    let targetSlots: TerminalSlot[] = [];
    let targetLabel = '';

    const numMatch = text.match(/^@(\d+)\b\s*(.*)$/s);
    if (numMatch) {
      const idx = parseInt(numMatch[1], 10) - 1;
      const chosen = tab.terminals[idx];
      cleanPrompt = numMatch[2].trim() || text;
      if (chosen) {
        targetSlots = [chosen];
        targetLabel = `${idx + 1} · ${slotDisplayName(tab, chosen)}`;
      }
    } else if (/^@(ambos|all|todos)\b/i.test(text)) {
      cleanPrompt = text.replace(/^@(ambos|all|todos)\s*/i, '').trim() || text;
      targetSlots = [...tab.terminals];
      targetLabel = 'todos';
    } else if (/^@agy\b/i.test(text)) {
      cleanPrompt = text.replace(/^@agy\s*/i, '').trim() || text;
      targetSlots = tab.terminals.filter((s) => s.kind === 'agy');
      targetLabel = 'agy';
    } else if (/^@codex\b/i.test(text)) {
      cleanPrompt = text.replace(/^@codex\s*/i, '').trim() || text;
      targetSlots = tab.terminals.filter((s) => s.kind === 'codex');
      targetLabel = 'codex';
    } else if (/^@fish\b/i.test(text)) {
      cleanPrompt = text.replace(/^@fish\s*/i, '').trim() || text;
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

    if (hasDualAgents(tab) && (tab.dualRunState === 'idle' || tab.dualRunState === 'paused')) {
      if (targetSlots.some((s) => s.kind === 'agy' || s.kind === 'codex')) {
        tab.dualRunState = 'running';
      }
    }

    const activeCwd = targetSlots[0]?.displayCwd ?? `${folderBasename(tab.cwd)}/`;

    tab.messages.push({
      id: makeId('msg'),
      ts: nowTime(),
      role: 'user',
      target: targetLabel || 'sin destino',
      permission: targetSlots.some((s) => s.kind !== 'fish') ? tab.permission : undefined,
      cwd: activeCwd,
      text: cleanPrompt,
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
        await sendPrompt(slot.ptyId, cleanPrompt).catch((err) => {
          tab.messages.push({
            id: makeId('msg'),
            ts: nowTime(),
            role: 'system',
            target: 'fish',
            text: `Error enviando comando a fish: ${String(err)}`,
          });
        });
      } else {
        void this.dispatchToAgentSlot(tab, slot, cleanPrompt);
      }

      tab.activity.push({
        id: makeId('act'),
        ts: nowTime(),
        agent: slot.kind,
        cwd: slot.displayCwd,
        summary: cleanPrompt.length > 84 ? `${cleanPrompt.slice(0, 84)}…` : cleanPrompt,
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
