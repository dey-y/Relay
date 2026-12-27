<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import ActivityView from './components/ActivityView.svelte';
  import HistoryView from './components/HistoryView.svelte';
  import IconRail from './components/IconRail.svelte';
  import ImageLightbox from './components/ImageLightbox.svelte';
  import ProjectsDrawer from './components/ProjectsDrawer.svelte';
  import QuickPanelModal from './components/QuickPanelModal.svelte';
  import QuotasView from './components/QuotasView.svelte';
  import SettingsView from './components/SettingsView.svelte';
  import TopBar from './components/TopBar.svelte';
  import WorkspaceView from './components/WorkspaceView.svelte';
  import WorktreeModal from './components/WorktreeModal.svelte';
  import {
    getAgentDefaults,
    getCaelestiaScheme,
    getInitialCwd,
    addPinnedProject,
    deleteRelaySession,
    onAgentEvent,
    onCaelestiaSchemeChanged,
    onMcpEvent,
    onPtyCommands,
    onPtyCwd,
    onPtyExit,
    removePinnedProject,
    renameRelaySession,
  } from './lib/ipc';
  import { RelayState } from './lib/state.svelte';
  import { hasDualAgents } from './lib/types';

  const appState = new RelayState();
  let quickPanelOpen = $state(false);
  let worktreeModalTabId = $state<string | null>(null);

  let worktreeModalTab = $derived(
    worktreeModalTabId ? appState.tabs.find((t) => t.id === worktreeModalTabId) ?? null : null,
  );

  let unlisteners: (() => void)[] = [];

  onMount(async () => {
    const [, , scheme, initialCwd] = await Promise.all([
      appState.hydrateConfig(),
      appState.loadProjects(),
      getCaelestiaScheme(),
      getInitialCwd(),
    ]);
    appState.initialCwd = initialCwd;
    appState.setScheme(scheme, true);

    if (appState.tabs.length === 0) {
      appState.createTab('empty', initialCwd);
    }

    void getAgentDefaults()
      .then((defaults) => {
        appState.agentDefaults = defaults;
      })
      .catch(() => {});

    void appState.refreshQuotas();

    const [unScheme, unExit, unCwd, unCmds, unAgent, unMcp] = await Promise.all([
      onCaelestiaSchemeChanged((next) => appState.setScheme(next)),
      onPtyExit(({ pty_id }) => appState.markPtyExited(pty_id)),
      onPtyCwd(({ pty_id, cwd, display_cwd }) => appState.updatePtyCwd(pty_id, cwd, display_cwd)),
      onPtyCommands(({ pty_id, commands }) => appState.updatePtyCommands(pty_id, commands)),
      onAgentEvent((ev) => appState.handleAgentEvent(ev)),
      onMcpEvent((ev) => appState.handleMcpEvent(ev)),
    ]);

    unlisteners = [unScheme, unExit, unCwd, unCmds, unAgent, unMcp];
  });

  onDestroy(() => {
    for (const un of unlisteners) un();
  });

  function handleWindowKeydown(e: KeyboardEvent) {
    const activeTab = appState.activeTab;

    // Ctrl+N: quick deploy panel palette (agy / codex / fish / dual / new tab)
    if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      quickPanelOpen = !quickPanelOpen;
      return;
    }

    if (quickPanelOpen) return;

    // Ctrl+B: toggle Chat panel
    if (e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      appState.toggleChatCollapsed();
      return;
    }

    if (e.ctrlKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'b') {
      e.preventDefault();
      appState.toggleProjectsDrawer();
      return;
    }

    // Ctrl+= / Ctrl+-: quick terminal font zoom
    if (e.ctrlKey && !e.altKey && (e.key === '=' || e.key === '+')) {
      e.preventDefault();
      appState.setTerminalFontSize(appState.terminalFontSize + 1);
      return;
    }
    if (e.ctrlKey && !e.altKey && e.key === '-') {
      e.preventDefault();
      appState.setTerminalFontSize(appState.terminalFontSize - 1);
      return;
    }

    if (!activeTab || appState.activeSection !== 'work') return;

    // Alt+1..9: jump straight to pane 1..9
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key >= '1' && e.key <= '9') {
      const idx = parseInt(e.key, 10) - 1;
      if (idx < activeTab.terminals.length) {
        e.preventDefault();
        appState.selectSlotByIndex(activeTab.id, idx);
      }
      return;
    }

    // Alt+ArrowLeft / Alt+ArrowRight: cycle panes
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === 'ArrowLeft') {
      if (activeTab.terminals.length > 1) {
        e.preventDefault();
        appState.cycleSlot(activeTab.id, -1);
      }
      return;
    }
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === 'ArrowRight') {
      if (activeTab.terminals.length > 1) {
        e.preventDefault();
        appState.cycleSlot(activeTab.id, 1);
      }
      return;
    }

    // Ctrl+Tab / Ctrl+Shift+Tab: cycle panes
    if (e.ctrlKey && !e.altKey && e.key === 'Tab') {
      if (activeTab.terminals.length > 1) {
        e.preventDefault();
        appState.cycleSlot(activeTab.id, e.shiftKey ? -1 : 1);
      }
      return;
    }

    // Alt+Z: toggle maximize active tile in current tab
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'z') {
      if (activeTab.terminals.length >= 2) {
        e.preventDefault();
        appState.toggleMaximizeSlot(activeTab.id);
      }
    }
  }
</script>

<svelte:window onkeydown={handleWindowKeydown} />

<div class="relay-shell">
  <IconRail
    activeSection={appState.activeSection}
    projectsOpen={appState.drawerOpen}
    onToggleProjects={() => appState.toggleProjectsDrawer()}
    onSelect={(section) => {
      appState.activeSection = section;
      if (section === 'quotas') {
        void appState.refreshQuotas(true);
      }
    }}
  />

  <ProjectsDrawer
    open={appState.drawerOpen}
    projects={appState.projects}
    activeTabId={appState.activeTabId}
    activeCwd={appState.activeTab?.cwd ?? appState.initialCwd}
    onClose={() => (appState.drawerOpen = false)}
    onNewChat={(cwd) => appState.createTab('empty', cwd)}
    onCreateProject={(path) => {
      void addPinnedProject({ name: path.split('/').filter(Boolean).at(-1) ?? 'Proyecto', path })
        .then(() => appState.loadProjects())
        .then(() => appState.createTab('empty', path));
    }}
    onOpenSession={(projectId, sessionId) => void appState.openSavedSession(projectId, sessionId)}
    onRenameSession={(projectId, sessionId, title) => {
      const openTab = appState.tabs.find((t) => t.id === sessionId);
      if (openTab) openTab.title = title;
      void renameRelaySession(projectId, sessionId, title).then(() => appState.loadProjects());
    }}
    onDeleteSession={async (projectId, sessionId) => {
      await deleteRelaySession(projectId, sessionId);
      await appState.closeTab(sessionId);
      await appState.loadProjects();
    }}
    onRemoveProject={(projectId) => {
      void removePinnedProject(projectId).then(() => appState.loadProjects());
    }}
  />

  <div class="main-column">
    <TopBar
      tabs={appState.tabs}
      activeTabId={appState.activeTabId}
      activeTab={appState.activeTab}
      defaultCwd={appState.initialCwd}
      chatCollapsed={appState.chatCollapsed}
      quotas={appState.quotas}
      onSelectTab={(id) => {
        appState.activeTabId = id;
        appState.activeSection = 'work';
      }}
      onCreateTab={(preset, cwd) => appState.createTab(preset, cwd)}
      onCloseTab={(id) => void appState.closeTab(id)}
      onAddPanelToActiveTab={(kind) => {
        if (appState.activeTab) {
          appState.addTerminalToTab(appState.activeTab.id, kind);
          appState.activeSection = 'work';
        }
      }}
      onSetCollabMode={(tabId, mode) => appState.setTabCollabMode(tabId, mode)}
      onSetDirector={(tabId, dir) => appState.setTabDirector(tabId, dir)}
      onToggleWorktree={(tabId) => {
        const t = appState.tabs.find((x) => x.id === tabId);
        if (!t) return;
        if (t.worktreeSession) {
          worktreeModalTabId = tabId;
        } else {
          void appState.enableIsolatedWorktrees(tabId);
        }
      }}
      onTogglePause={(tabId) => appState.togglePauseDual(tabId)}
      onToggleChat={() => appState.toggleChatCollapsed()}
      onOpenSection={(section) => {
        appState.activeSection = section;
        if (section === 'quotas') {
          void appState.refreshQuotas(true);
        }
      }}
    />

    <main class="stage">
      <!-- Keep all tab workspaces mounted (hidden via CSS) so live PTYs and xterm scrollback never reset -->
      {#each appState.tabs as tab (tab.id)}
        <WorkspaceView
          {tab}
          targetSlot={appState.getDefaultTargetSlot(tab)}
          agentDefaults={appState.agentDefaults}
          maxHops={appState.maxHops}
          visible={appState.activeSection === 'work' && appState.activeTabId === tab.id}
          scheme={appState.scheme}
          fontSize={appState.terminalFontSize}
          chatView={appState.activeChatView}
          chatSide={appState.chatSide}
          chatWidth={appState.chatWidth}
          chatCollapsed={appState.chatCollapsed}
          onChangeChatView={(view) => appState.setChatView(view)}
          onSetChatSide={(side) => appState.setChatSide(side)}
          onToggleChatSide={() => appState.toggleChatSide()}
          onToggleChatCollapsed={() => appState.toggleChatCollapsed()}
          onSetChatWidth={(w) => appState.setChatWidth(w)}
          onSetTabCwd={(cwd) => appState.setTabCwd(tab.id, cwd)}
          onAddTerminal={(kind) => appState.addTerminalToTab(tab.id, kind)}
          onAddDual={() => appState.addDualToTab(tab.id)}
          onRemoveTerminal={(slotId) => void appState.removeTerminalFromTab(tab.id, slotId)}
          onSelectSlot={(slotId) => appState.selectSlot(tab.id, slotId)}
          onCycleSlot={() => appState.cycleSlot(tab.id, 1)}
          onMoveSlotInLayout={(sourceId, targetId, zone) =>
            appState.moveSlotInLayout(tab.id, sourceId, targetId, zone)}
          onSelectSlotModelEffort={(slotId, modelId, modelLabel, effort) =>
            appState.setSlotModelAndEffort(tab.id, slotId, modelId, modelLabel, effort)}
          onToggleMaximizeSlot={(slotId) => appState.toggleMaximizeSlot(tab.id, slotId)}
          onSetPermission={(mode) => appState.setTabPermission(tab.id, mode)}
          onClearFinishedCommands={() => appState.clearFinishedCommands(tab.id)}
          onSendPrompt={(text, attachments) =>
            appState.sendChatPrompt(tab.id, text, attachments)}
          onApprovePlan={() => appState.approvePlan(tab.id)}
          onAdjustPlan={(feedback) => appState.adjustPlan(tab.id, feedback)}
          onCancelPlan={() => appState.cancelPlan(tab.id)}
          onAnswerQuestion={(answer) => appState.answerMastermindQuestion(tab.id, answer)}
          onCancelSlotTurn={(slotId) => void appState.cancelSlotTurn(tab.id, slotId)}
          onRetryAutonomous={(slotId, prompt) =>
            void appState.retryTurnAutonomous(tab.id, slotId, prompt)}
          onSlotSpawned={(slotId, ptyId, cwd, displayCwd) =>
            appState.markSlotSpawned(tab.id, slotId, ptyId, cwd, displayCwd)}
          onSlotError={(slotId, err) => appState.markSlotError(tab.id, slotId, err)}
          onRestartSlot={(slotId) => appState.restartSlot(tab.id, slotId)}
        />
      {/each}

      {#if appState.activeSection === 'settings'}
        <SettingsView
          scheme={appState.scheme}
          windowOpacity={appState.windowOpacity}
          caelestiaSync={appState.caelestiaSync}
          terminalFontSize={appState.terminalFontSize}
          defaultDirector={appState.defaultDirector}
          defaultPermission={appState.defaultPermission}
          maxHops={appState.maxHops}
          vaultPath={appState.vaultPath}
          configPath={appState.configPath}
          configSavedAt={appState.configSavedAt}
          onOpacityChange={(val) => appState.setWindowOpacity(val)}
          onCaelestiaSyncChange={async (enabled) => {
            appState.setCaelestiaSync(enabled);
            if (enabled) {
              const latest = await getCaelestiaScheme();
              appState.setScheme(latest, true);
            }
          }}
          onFontSizeChange={(size) => appState.setTerminalFontSize(size)}
          onDirectorChange={(dir) => appState.setDefaultDirector(dir)}
          onPermissionChange={(perm) => appState.setDefaultPermission(perm)}
          onMaxHopsChange={(hops) => appState.setMaxHops(hops)}
          onVaultPathChange={(path) => appState.setVaultPath(path)}
        />
      {:else if appState.activeSection === 'quotas'}
        <QuotasView
          quotas={appState.quotas}
          loading={appState.quotasLoading}
          activeDirector={
            appState.activeTab && hasDualAgents(appState.activeTab)
              ? appState.activeTab.director
              : appState.defaultDirector
          }
          activeTabIsDual={hasDualAgents(appState.activeTab)}
          sessionTokens={appState.liveSessionTokens}
          onRefresh={() => void appState.refreshQuotas()}
          onSelectDirector={(dir) => appState.promoteDirectorFromQuotas(dir)}
          onBackToWork={() => (appState.activeSection = 'work')}
        />
      {:else if appState.activeSection === 'activity'}
        <ActivityView onBackToWork={() => (appState.activeSection = 'work')} />
      {:else if appState.activeSection === 'history'}
        <HistoryView onBackToWork={() => (appState.activeSection = 'work')} />
      {/if}
    </main>
  </div>
</div>

<ImageLightbox />

<QuickPanelModal
  open={quickPanelOpen}
  onClose={() => (quickPanelOpen = false)}
  onAddPanel={(kind) => {
    if (appState.activeTab) {
      appState.addTerminalToTab(appState.activeTab.id, kind);
      appState.activeSection = 'work';
    }
  }}
  onAddDual={() => {
    if (appState.activeTab) {
      appState.addDualToTab(appState.activeTab.id);
      appState.activeSection = 'work';
    }
  }}
  onNewTab={() => appState.createTab('empty')}
/>

<WorktreeModal
  open={Boolean(worktreeModalTab?.worktreeSession)}
  session={worktreeModalTab?.worktreeSession ?? null}
  busy={worktreeModalTab?.worktreeBusy ?? false}
  onClose={() => (worktreeModalTabId = null)}
  onApply={async (winner) => {
    if (worktreeModalTab) {
      await appState.applyIsolatedWorktree(worktreeModalTab.id, winner);
    }
  }}
  onDiscard={async () => {
    if (worktreeModalTab) {
      await appState.discardIsolatedWorktrees(worktreeModalTab.id);
    }
  }}
/>

<style>
  .relay-shell {
    width: 100%;
    height: 100%;
    display: flex;
    flex-direction: row;
    background: transparent;
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 10px;
    overflow: hidden;
  }

  .main-column {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  .stage {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    position: relative;
    overflow: hidden;
  }
</style>
