<script lang="ts">
  import { computeLayoutRects, type LayoutRect, type PanelDropZone } from '../lib/layout';
  import {
    hasDualAgents,
    slotDisplayName,
    type AgentDefaults,
    type AgentKind,
    type CaelestiaScheme,
    type ChatSide,
    type ChatViewTab,
    type ImageAttachment,
    type PermissionMode,
    type ReasoningEffort,
    type TerminalSlot,
    type WorkspaceTab,
  } from '../lib/types';
  import AgentPane from './AgentPane.svelte';
  import ChatPanel from './ChatPanel.svelte';
  import TerminalPane from './TerminalPane.svelte';

  interface Props {
    tab: WorkspaceTab;
    targetSlot: TerminalSlot | null;
    agentDefaults: AgentDefaults;
    maxHops: number;
    visible: boolean;
    scheme: CaelestiaScheme;
    fontSize: number;
    chatView: ChatViewTab;
    chatSide: ChatSide;
    chatWidth: number;
    chatCollapsed: boolean;
    onChangeChatView: (view: ChatViewTab) => void;
    onSetChatSide: (side: ChatSide) => void;
    onToggleChatSide: () => void;
    onToggleChatCollapsed: () => void;
    onSetChatWidth: (width: number) => void;
    onSetTabCwd: (cwd: string) => void;
    onAddTerminal: (kind: AgentKind) => void;
    onAddDual: () => void;
    onRemoveTerminal: (slotId: string) => void;
    onSelectSlot: (slotId: string) => void;
    onCycleSlot: () => void;
    onMoveSlotInLayout: (sourceId: string, targetId: string | null, zone: PanelDropZone) => void;
    onSelectSlotModelEffort: (
      slotId: string,
      modelId: string,
      modelLabel: string,
      effort: ReasoningEffort,
    ) => void;
    onToggleMaximizeSlot: (slotId: string) => void;
    onSetPermission: (mode: PermissionMode) => void;
    onClearFinishedCommands: () => void;
    onSendPrompt: (text: string, attachments?: ImageAttachment[]) => Promise<void>;
    onApprovePlan: () => Promise<void>;
    onAdjustPlan: (feedback: string) => Promise<void>;
    onCancelPlan: () => void;
    onAnswerQuestion: (answer: string) => Promise<void>;
    onCancelSlotTurn: (slotId: string) => void;
    onRetryAutonomous: (slotId: string, prompt: string) => void;
    onSlotSpawned: (slotId: string, ptyId: string, cwd: string, displayCwd: string) => void;
    onSlotError: (slotId: string, errorMessage: string) => void;
    onRestartSlot: (slotId: string) => void;
  }

  let {
    tab,
    targetSlot,
    agentDefaults,
    maxHops,
    visible,
    scheme,
    fontSize,
    chatView,
    chatSide,
    chatWidth,
    chatCollapsed,
    onChangeChatView,
    onSetChatSide,
    onToggleChatSide,
    onToggleChatCollapsed,
    onSetChatWidth,
    onRemoveTerminal,
    onSelectSlot,
    onCycleSlot,
    onMoveSlotInLayout,
    onSelectSlotModelEffort,
    onToggleMaximizeSlot,
    onSetPermission,
    onClearFinishedCommands,
    onSendPrompt,
    onApprovePlan,
    onAdjustPlan,
    onCancelPlan,
    onAnswerQuestion,
    onCancelSlotTurn,
    onRetryAutonomous,
    onSlotSpawned,
    onSlotError,
    onRestartSlot,
  }: Props = $props();

  let workspaceEl: HTMLDivElement | undefined = $state();
  let stageEl: HTMLDivElement | undefined = $state();
  let resizing = $state(false);
  let draggingChat = $state(false);
  let hoverDropSide = $state<ChatSide | null>(null);

  // Directional pane drag-and-drop state
  let draggedSlotId = $state<string | null>(null);
  let dropPreview = $state<{
    targetId: string | null;
    zone: PanelDropZone;
    left: number;
    top: number;
    width: number;
    height: number;
    label: string;
  } | null>(null);

  let isDual = $derived(hasDualAgents(tab));

  let layoutRects = $derived.by(() => {
    if (tab.maximizedSlotId) {
      const full: Record<string, LayoutRect> = {};
      full[tab.maximizedSlotId] = {
        left: 0,
        top: 0,
        width: 100,
        height: 100,
        borderRight: false,
        borderBottom: false,
      };
      return full;
    }
    return computeLayoutRects(tab.layoutTree);
  });

  function rectFor(slotId: string): LayoutRect {
    return (
      layoutRects[slotId] ?? {
        left: 0,
        top: 0,
        width: 100,
        height: 100,
        borderRight: false,
        borderBottom: false,
      }
    );
  }

  function isSlotVisible(slotId: string): boolean {
    if (!tab.maximizedSlotId) return true;
    return tab.maximizedSlotId === slotId;
  }

  function startResize(e: MouseEvent) {
    e.preventDefault();
    resizing = true;
    const startX = e.clientX;
    const initialWidth = chatWidth;

    const onMove = (moveEvent: MouseEvent) => {
      const delta = moveEvent.clientX - startX;
      const next = chatSide === 'right' ? initialWidth - delta : initialWidth + delta;
      onSetChatWidth(next);
    };

    const onUp = () => {
      resizing = false;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  function handleChatDragStart(e: DragEvent) {
    if (!e.dataTransfer) return;
    draggingChat = true;
    e.dataTransfer.setData('text/x-relay-chat', 'chat');
    e.dataTransfer.effectAllowed = 'move';
  }

  function handlePaneDragStart(e: DragEvent, slotId: string) {
    if (!e.dataTransfer) return;
    draggedSlotId = slotId;
    e.dataTransfer.setData('text/x-relay-pane', slotId);
    e.dataTransfer.effectAllowed = 'move';
  }

  function handleStageDragOver(e: DragEvent) {
    if (!draggedSlotId || !stageEl || tab.terminals.length < 2) return;
    if (!e.dataTransfer?.types.includes('text/x-relay-pane')) return;
    e.preventDefault();

    const rect = stageEl.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const px = (x / rect.width) * 100;
    const py = (y / rect.height) * 100;
    const edgePx = 28;

    // 1. Outer full-span edges (top / bottom / left / right of whole stage)
    if (y <= edgePx) {
      dropPreview = {
        targetId: null,
        zone: 'edge-top',
        left: 0,
        top: 0,
        width: 100,
        height: 36,
        label: 'Acoplar arriba (ancho completo)',
      };
      return;
    }
    if (y >= rect.height - edgePx) {
      dropPreview = {
        targetId: null,
        zone: 'edge-bottom',
        left: 0,
        top: 64,
        width: 100,
        height: 36,
        label: 'Acoplar abajo (ancho completo)',
      };
      return;
    }
    if (x <= edgePx) {
      dropPreview = {
        targetId: null,
        zone: 'edge-left',
        left: 0,
        top: 0,
        width: 38,
        height: 100,
        label: 'Acoplar a la izquierda (altura completa)',
      };
      return;
    }
    if (x >= rect.width - edgePx) {
      dropPreview = {
        targetId: null,
        zone: 'edge-right',
        left: 62,
        top: 0,
        width: 38,
        height: 100,
        label: 'Acoplar a la derecha (altura completa)',
      };
      return;
    }

    // 2. Per-cell directional split or swap
    const hitSlot = tab.terminals.find((s) => {
      if (s.slotId === draggedSlotId || !isSlotVisible(s.slotId)) return false;
      const r = rectFor(s.slotId);
      return px >= r.left && px <= r.left + r.width && py >= r.top && py <= r.top + r.height;
    });

    if (!hitSlot) {
      dropPreview = null;
      return;
    }

    const r = rectFor(hitSlot.slotId);
    const rx = (px - r.left) / r.width;
    const ry = (py - r.top) / r.height;
    const hitName = slotDisplayName(tab, hitSlot);

    if (ry < 0.28) {
      dropPreview = {
        targetId: hitSlot.slotId,
        zone: 'top',
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height / 2,
        label: `Encima de ${hitName}`,
      };
    } else if (ry > 0.72) {
      dropPreview = {
        targetId: hitSlot.slotId,
        zone: 'bottom',
        left: r.left,
        top: r.top + r.height / 2,
        width: r.width,
        height: r.height / 2,
        label: `Debajo de ${hitName}`,
      };
    } else if (rx < 0.28) {
      dropPreview = {
        targetId: hitSlot.slotId,
        zone: 'left',
        left: r.left,
        top: r.top,
        width: r.width / 2,
        height: r.height,
        label: `Izquierda de ${hitName}`,
      };
    } else if (rx > 0.72) {
      dropPreview = {
        targetId: hitSlot.slotId,
        zone: 'right',
        left: r.left + r.width / 2,
        top: r.top,
        width: r.width / 2,
        height: r.height,
        label: `Derecha de ${hitName}`,
      };
    } else {
      dropPreview = {
        targetId: hitSlot.slotId,
        zone: 'center',
        left: r.left,
        top: r.top,
        width: r.width,
        height: r.height,
        label: `Intercambiar con ${hitName}`,
      };
    }
  }

  function handleStageDrop(e: DragEvent) {
    if (!draggedSlotId || !dropPreview) {
      draggedSlotId = null;
      dropPreview = null;
      return;
    }
    e.preventDefault();
    onMoveSlotInLayout(draggedSlotId, dropPreview.targetId, dropPreview.zone);
    draggedSlotId = null;
    dropPreview = null;
  }

  function handleWorkspaceDragOver(e: DragEvent) {
    if (!e.dataTransfer?.types.includes('text/x-relay-chat') || !workspaceEl) return;
    e.preventDefault();
    const rect = workspaceEl.getBoundingClientRect();
    const side: ChatSide = e.clientX - rect.left < rect.width / 2 ? 'left' : 'right';
    hoverDropSide = side;
  }

  function handleWorkspaceDrop(e: DragEvent) {
    if (!e.dataTransfer?.types.includes('text/x-relay-chat')) return;
    e.preventDefault();
    if (hoverDropSide && hoverDropSide !== chatSide) {
      onSetChatSide(hoverDropSide);
    }
    draggingChat = false;
    hoverDropSide = null;
  }

  function handleWorkspaceDragEnd() {
    draggingChat = false;
    hoverDropSide = null;
    draggedSlotId = null;
    dropPreview = null;
  }
</script>

<div
  class={['workspace', { hidden: !visible, resizing, 'chat-left': chatSide === 'left' }]}
  bind:this={workspaceEl}
  role="presentation"
  ondragover={handleWorkspaceDragOver}
  ondrop={handleWorkspaceDrop}
  ondragend={handleWorkspaceDragEnd}
>
  <div class="main-stage">
    {#if tab.terminals.length === 0}
      <!-- Minimal Caelestia-tinted empty stage -->
      <section class="empty-stage" aria-label="Espacio de trabajo vacío">
        <p class="empty-hint">
          <kbd>Ctrl + N</kbd> para empezar a crear
        </p>
      </section>
    {:else}
      <!-- Arbitrary directional binary-split tiling stage (flat-keyed so PTYs never unmount on drag!) -->
      <div
        class="terminals-stage"
        bind:this={stageEl}
        role="presentation"
        ondragover={handleStageDragOver}
        ondrop={handleStageDrop}
      >
        {#each tab.terminals as slot, idx (slot.slotId)}
          <div
            class={[
              'terminal-cell',
              {
                'cell-hidden': !isSlotVisible(slot.slotId),
                'border-right': rectFor(slot.slotId).borderRight,
                'border-bottom': rectFor(slot.slotId).borderBottom,
              },
            ]}
            style:left={`${rectFor(slot.slotId).left}%`}
            style:top={`${rectFor(slot.slotId).top}%`}
            style:width={`${rectFor(slot.slotId).width}%`}
            style:height={`${rectFor(slot.slotId).height}%`}
          >
            {#if slot.kind === 'fish'}
              <TerminalPane
                {slot}
                label={slotDisplayName(tab, slot)}
                indexNumber={idx + 1}
                tabPermission={tab.permission}
                isDirector={false}
                isActive={tab.activeSlotId === slot.slotId}
                showDragHandle={tab.terminals.length >= 2}
                canMaximize={tab.terminals.length >= 2}
                isMaximized={tab.maximizedSlotId === slot.slotId}
                visible={visible && isSlotVisible(slot.slotId)}
                {scheme}
                {fontSize}
                onSpawned={(ptyId, cwd, displayCwd) =>
                  onSlotSpawned(slot.slotId, ptyId, cwd, displayCwd)}
                onError={(err) => onSlotError(slot.slotId, err)}
                onRestart={() => onRestartSlot(slot.slotId)}
                onClose={() => onRemoveTerminal(slot.slotId)}
                onFocusPane={() => onSelectSlot(slot.slotId)}
                onToggleMaximize={() => onToggleMaximizeSlot(slot.slotId)}
                onDragStartPane={(e) => handlePaneDragStart(e, slot.slotId)}
              />
            {:else}
              <AgentPane
                {slot}
                label={slotDisplayName(tab, slot)}
                indexNumber={idx + 1}
                availableModels={slot.kind === 'agy'
                  ? agentDefaults.agy_models
                  : agentDefaults.codex_models}
                isDirector={isDual && tab.director === slot.kind}
                isActive={tab.activeSlotId === slot.slotId}
                showDragHandle={tab.terminals.length >= 2}
                canMaximize={tab.terminals.length >= 2}
                isMaximized={tab.maximizedSlotId === slot.slotId}
                onSelectModelEffort={(modelId, modelLabel, effort) =>
                  onSelectSlotModelEffort(slot.slotId, modelId, modelLabel, effort)}
                onCancelTurn={() => onCancelSlotTurn(slot.slotId)}
                onResetSession={() => onRestartSlot(slot.slotId)}
                onRetryAutonomous={(prompt) => onRetryAutonomous(slot.slotId, prompt)}
                onClose={() => onRemoveTerminal(slot.slotId)}
                onFocusPane={() => onSelectSlot(slot.slotId)}
                onToggleMaximize={() => onToggleMaximizeSlot(slot.slotId)}
                onDragStartPane={(e) => handlePaneDragStart(e, slot.slotId)}
              />
            {/if}
          </div>
        {/each}

        {#if dropPreview}
          <div
            class="pane-drop-preview"
            style:left={`calc(${dropPreview.left}% + 4px)`}
            style:top={`calc(${dropPreview.top}% + 4px)`}
            style:width={`calc(${dropPreview.width}% - 8px)`}
            style:height={`calc(${dropPreview.height}% - 8px)`}
          >
            <span>{dropPreview.label}</span>
          </div>
        {/if}
      </div>
    {/if}
  </div>

  <div
    class={['chat-drawer', chatSide, { collapsed: chatCollapsed, resizing }]}
    style:width={chatCollapsed ? '0px' : `${chatWidth + 1}px`}
    aria-hidden={chatCollapsed}
    inert={chatCollapsed || undefined}
  >
    <div class={['chat-drawer-inner', chatSide]} style:width={`${chatWidth + 1}px`}>
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
      <div
        class="resize-handle"
        role="separator"
        aria-orientation="vertical"
        aria-label="Ajustar ancho del Chat"
        onmousedown={startResize}
      ></div>

      <ChatPanel
        {tab}
        {targetSlot}
        {agentDefaults}
        {maxHops}
        {visible}
        {chatView}
        {chatSide}
        {chatWidth}
        onChangeView={onChangeChatView}
        onToggleSide={onToggleChatSide}
        onCollapse={onToggleChatCollapsed}
        onCycleTarget={onCycleSlot}
        {onSetPermission}
        {onClearFinishedCommands}
        {onSendPrompt}
        {onApprovePlan}
        {onAdjustPlan}
        {onCancelPlan}
        {onAnswerQuestion}
        onHeaderDragStart={handleChatDragStart}
      />
    </div>
  </div>

  {#if draggingChat && hoverDropSide && hoverDropSide !== chatSide}
    <div class={['chat-drop-zone', hoverDropSide]}>
      Soltar aquí para mover el Chat a la {hoverDropSide === 'left' ? 'izquierda' : 'derecha'}
    </div>
  {/if}
</div>

<style>
  .workspace {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: row;
    height: 100%;
    width: 100%;
  }

  .workspace.chat-left {
    flex-direction: row-reverse;
  }

  .workspace.hidden {
    display: none;
  }

  .workspace.resizing {
    cursor: col-resize;
  }

  .main-stage {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    height: 100%;
  }

  /* Minimal Caelestia-tinted empty workspace stage */
  .empty-stage {
    flex: 1;
    min-height: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: var(--bg-terminal);
    backdrop-filter: blur(12px);
    -webkit-backdrop-filter: blur(12px);
    user-select: none;
  }

  .empty-hint {
    margin: 0;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 450;
    letter-spacing: 0.01em;
    color: var(--text-secondary);
  }

  .empty-hint kbd {
    font-family: var(--font-mono);
    font-size: 12px;
    padding: 2px 7px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: color-mix(in srgb, var(--surface) 72%, transparent);
    color: var(--text);
  }

  /* Directional binary-split tiling stage */
  .terminals-stage {
    position: relative;
    flex: 1;
    min-width: 0;
    min-height: 0;
    width: 100%;
    height: 100%;
    background: transparent;
    overflow: hidden;
  }

  .terminal-cell {
    position: absolute;
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: transparent;
    animation: relay-item-in 170ms var(--ease-out) both;
    transition:
      left 210ms var(--ease-out),
      top 210ms var(--ease-out),
      width 210ms var(--ease-out),
      height 210ms var(--ease-out);
  }

  .workspace.resizing .terminal-cell {
    transition: none;
  }

  .chat-drawer {
    flex-shrink: 0;
    height: 100%;
    overflow: hidden;
    opacity: 1;
    transition:
      width var(--transition-panel),
      opacity 180ms ease;
    will-change: width, opacity;
  }

  .chat-drawer.resizing {
    transition: none;
  }

  .chat-drawer.collapsed {
    opacity: 0;
    pointer-events: none;
  }

  .chat-drawer-inner {
    height: 100%;
    display: flex;
    flex-direction: row;
    flex-shrink: 0;
    transform: translateX(0);
    transition: transform var(--transition-panel);
    will-change: transform;
  }

  .chat-drawer-inner.left {
    flex-direction: row-reverse;
  }

  .chat-drawer.collapsed.right .chat-drawer-inner {
    transform: translateX(14px);
  }

  .chat-drawer.collapsed.left .chat-drawer-inner {
    transform: translateX(-14px);
  }

  .chat-drawer.resizing .chat-drawer-inner {
    transition: none;
  }

  .terminal-cell.border-right {
    border-right: 1px solid var(--border);
  }

  .terminal-cell.border-bottom {
    border-bottom: 1px solid var(--border);
  }

  .terminal-cell.cell-hidden {
    display: none;
  }

  .pane-drop-preview {
    position: absolute;
    border-radius: var(--radius-md);
    border: 1.5px dashed var(--primary);
    background: var(--primary-soft);
    backdrop-filter: blur(6px);
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    z-index: 45;
    transition: left 90ms ease, top 90ms ease, width 90ms ease, height 90ms ease;
  }

  .pane-drop-preview span {
    padding: 4px 10px;
    border-radius: 999px;
    background: var(--surface-elevated);
    border: 1px solid var(--border-strong);
    font-size: 12px;
    font-weight: 550;
    color: var(--primary);
  }

  .resize-handle {
    width: 1px;
    flex-shrink: 0;
    cursor: col-resize;
    position: relative;
    z-index: 10;
    background: var(--border);
  }

  .resize-handle::before {
    content: '';
    position: absolute;
    top: 0;
    bottom: 0;
    left: -3px;
    right: -3px;
    background: transparent;
  }

  .resize-handle:hover,
  .workspace.resizing .resize-handle {
    background: var(--primary);
  }

  .chat-drop-zone {
    position: absolute;
    top: 10px;
    bottom: 10px;
    width: 280px;
    border-radius: var(--radius-md);
    border: 1.5px dashed var(--primary);
    background: var(--primary-soft);
    backdrop-filter: blur(8px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    text-align: center;
    font-size: 12.5px;
    font-weight: 550;
    color: var(--primary);
    pointer-events: none;
    z-index: 40;
  }

  .chat-drop-zone.left {
    left: 10px;
  }

  .chat-drop-zone.right {
    right: 10px;
  }
</style>
