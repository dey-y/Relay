<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import {
    attachmentStore,
    formatAttachmentSize,
    isImageFilePath,
  } from '../lib/attachments.svelte';
  import {
    completeInput,
    importAttachmentFile,
    onWindowDragDrop,
    pickImageFiles,
    readClipboardImage,
    saveAttachmentBytes,
  } from '../lib/ipc';
  import { renderMarkdown } from '../lib/markdown';
  import {
    EFFORT_LEVELS,
    hasDualAgents,
    PERMISSION_OPTIONS,
    slotDisplayName,
    type AgentDefaults,
    type ChatSide,
    type ChatViewTab,
    type CompletionItem,
    type ImageAttachment,
    type PermissionMode,
    type TerminalSlot,
    type WorkspaceTab,
  } from '../lib/types';
  import LiveCommandStrip from './LiveCommandStrip.svelte';

  interface Props {
    tab: WorkspaceTab;
    targetSlot: TerminalSlot | null;
    agentDefaults: AgentDefaults;
    maxHops: number;
    visible: boolean;
    chatView: ChatViewTab;
    chatSide: ChatSide;
    chatWidth: number;
    onChangeView: (view: ChatViewTab) => void;
    onToggleSide: () => void;
    onCollapse: () => void;
    onCycleTarget: () => void;
    onSetPermission: (mode: PermissionMode) => void;
    onClearFinishedCommands: () => void;
    onSendPrompt: (text: string, attachments?: ImageAttachment[]) => Promise<void>;
    onApprovePlan: () => Promise<void>;
    onAdjustPlan: (feedback: string) => Promise<void>;
    onCancelPlan: () => void;
    onAnswerQuestion: (answer: string) => Promise<void>;
    onHeaderDragStart: (e: DragEvent) => void;
  }

  let {
    tab,
    targetSlot,
    agentDefaults,
    maxHops,
    visible,
    chatView,
    chatSide,
    chatWidth,
    onChangeView,
    onToggleSide,
    onCollapse,
    onCycleTarget,
    onSetPermission,
    onClearFinishedCommands,
    onSendPrompt,
    onApprovePlan,
    onAdjustPlan,
    onCancelPlan,
    onAnswerQuestion,
    onHeaderDragStart,
  }: Props = $props();

  let draft = $state('');
  let pendingAttachments = $state<ImageAttachment[]>([]);
  let attachError = $state<string | null>(null);
  let attaching = $state(false);
  let draggingFiles = $state(false);
  let permMenuOpen = $state(false);
  let unlistenDragDrop: (() => void) | null = null;
  let attachErrorTimer: ReturnType<typeof setTimeout> | null = null;
  let sending = $state(false);
  let adjustingPlan = $state(false);
  let adjustText = $state('');
  let questionReply = $state('');
  let expandedContract = $state<string | null>(null);
  let feedEl: HTMLDivElement | undefined = $state();
  let textareaEl: HTMLTextAreaElement | undefined = $state();

  // Tab autocomplete state
  let suggestions = $state<CompletionItem[]>([]);
  let selectedSuggestion = $state(0);
  let completionStart = $state(0);
  let completionEnd = $state(0);

  let currentPermOption = $derived(
    PERMISSION_OPTIONS.find((p) => p.value === tab.permission) ?? PERMISSION_OPTIONS[1],
  );

  let hasAgentTerminals = $derived(tab.terminals.some((t) => t.kind !== 'fish'));
  let isTeamMode = $derived(tab.collabMode === 'team' && hasDualAgents(tab));
  let directorLiveTurn = $derived.by(() => {
    if (!isTeamMode) return null;
    const dirSlot = tab.terminals.find((s) => s.kind === tab.director);
    if (!dirSlot || !dirSlot.isBusy) return null;
    const last = dirSlot.turns[dirSlot.turns.length - 1];
    return last && last.status === 'running' ? last : null;
  });

  // Auto-scroll Chat feed when new messages, Plan Card, or live Director streaming text arrive
  $effect(() => {
    const _deps = [
      chatView,
      tab.messages.length,
      tab.pendingPlan?.goal,
      tab.pendingQuestion?.id,
      directorLiveTurn?.responseText.length ?? 0,
    ];
    void _deps;
    if (chatView === 'chat' && feedEl) {
      queueMicrotask(() => {
        if (feedEl) {
          feedEl.scrollTop = feedEl.scrollHeight;
        }
      });
    }
  });
  let canSubmitDraft = $derived(
    Boolean(
      (draft.trim() || pendingAttachments.length > 0) &&
        !sending &&
        (targetSlot || tab.pendingQuestion || draft.trimStart().toLowerCase().startsWith('/dual')),
    ),
  );

  function showAttachError(message: string) {
    attachError = message;
    if (attachErrorTimer) clearTimeout(attachErrorTimer);
    attachErrorTimer = setTimeout(() => {
      attachError = null;
      attachErrorTimer = null;
    }, 4000);
  }

  function addSavedAttachment(att: ImageAttachment) {
    attachmentStore.register(att);
    if (!pendingAttachments.some((a) => a.path === att.path)) {
      pendingAttachments = [...pendingAttachments, att];
    }
  }

  function removePendingAttachment(id: string) {
    pendingAttachments = pendingAttachments.filter((a) => a.id !== id);
  }

  function fileToDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result ?? ''));
      reader.onerror = () => reject(new Error('No se pudo leer la imagen.'));
      reader.readAsDataURL(file);
    });
  }

  async function attachFileObjects(files: File[]) {
    const imageFiles = files.filter(
      (f) => f.type.startsWith('image/') || isImageFilePath(f.name),
    );
    if (imageFiles.length === 0) return;
    attaching = true;
    try {
      for (const file of imageFiles) {
        const dataUrl = await fileToDataUrl(file);
        const saved = await saveAttachmentBytes({
          name: file.name || 'captura.png',
          mime: file.type || undefined,
          bytesBase64: dataUrl,
        });
        addSavedAttachment(saved);
      }
    } catch (err) {
      showAttachError(String(err));
    } finally {
      attaching = false;
    }
  }

  async function attachFilePaths(paths: string[]) {
    const imagePaths = paths.filter((p) => isImageFilePath(p));
    if (imagePaths.length === 0) return;
    attaching = true;
    try {
      for (const path of imagePaths) {
        const saved = await importAttachmentFile(path);
        addSavedAttachment(saved);
      }
    } catch (err) {
      showAttachError(String(err));
    } finally {
      attaching = false;
    }
  }

  async function handlePickImages() {
    if (attaching) return;
    try {
      const paths = await pickImageFiles();
      if (paths.length > 0) {
        await attachFilePaths(paths);
        textareaEl?.focus();
      }
    } catch (err) {
      showAttachError(String(err));
    }
  }

  async function handlePaste(e: ClipboardEvent) {
    const items = Array.from(e.clipboardData?.items ?? []);
    const imageFiles: File[] = [];
    for (const item of items) {
      if (item.kind === 'file' && item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) imageFiles.push(file);
      }
    }

    if (imageFiles.length > 0) {
      e.preventDefault();
      await attachFileObjects(imageFiles);
      return;
    }

    // Wayland/Hyprland fallback (e.g. grim/slurp -> wl-copy): if WebKitGTK didn't expose image bytes or text
    const plainText = e.clipboardData?.getData('text/plain') ?? '';
    if (!plainText) {
      try {
        const saved = await readClipboardImage();
        if (saved) {
          e.preventDefault();
          addSavedAttachment(saved);
        }
      } catch (err) {
        showAttachError(String(err));
      }
    }
  }

  function handleComposerDragOver(e: DragEvent) {
    const hasFiles = e.dataTransfer?.types?.includes('Files');
    if (!hasFiles) return;
    e.preventDefault();
    draggingFiles = true;
  }

  function handleComposerDragLeave(e: DragEvent) {
    if (e.currentTarget === e.target) {
      draggingFiles = false;
    }
  }

  async function handleComposerDrop(e: DragEvent) {
    draggingFiles = false;
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length === 0) return;
    const hasImages = files.some((f) => f.type.startsWith('image/') || isImageFilePath(f.name));
    if (!hasImages) return;
    e.preventDefault();
    await attachFileObjects(files);
  }

  onMount(() => {
    void onWindowDragDrop((ev) => {
      if (!visible) return;
      if (ev.type === 'enter') {
        const hasImages = (ev.paths ?? []).some((p) => isImageFilePath(p));
        if (hasImages) draggingFiles = true;
      } else if (ev.type === 'leave') {
        draggingFiles = false;
      } else if (ev.type === 'drop') {
        draggingFiles = false;
        const paths = (ev.paths ?? []).filter((p) => isImageFilePath(p));
        if (paths.length > 0) {
          void attachFilePaths(paths);
        }
      }
    }).then((un) => {
      unlistenDragDrop = un;
    });
  });

  onDestroy(() => {
    unlistenDragDrop?.();
    if (attachErrorTimer) clearTimeout(attachErrorTimer);
  });

  let targetBadge = $derived.by(() => {
    if (isTeamMode) {
      return { label: `Equipo ★`, kind: 'team' };
    }
    if (!targetSlot) return { label: 'sin panel', kind: 'empty' };
    const name = slotDisplayName(tab, targetSlot);
    const isDir = hasDualAgents(tab) && targetSlot.kind === tab.director;
    return {
      label: isDir ? `${name} ★` : name,
      kind: targetSlot.kind,
    };
  });

  function teamPhaseLabel(phase: WorkspaceTab['teamPhase']): string {
    switch (phase) {
      case 'planning':
        return `Planificando (${tab.director} ★ en solo lectura)…`;
      case 'awaiting_approval':
        return 'Plan listo · esperando tu aprobación';
      case 'executing':
        return `Ejecutando en paralelo · relevos ${tab.hopCount}/${maxHops}`;
      case 'paused':
        return 'Colaboración pausada';
      case 'waiting_mastermind':
        return 'Esperando tu respuesta';
      case 'completed':
        return 'Objetivo completado';
      default:
        return 'Modo Equipo listo';
    }
  }

  function taskStatusLabel(status: string): string {
    switch (status) {
      case 'in_progress':
        return 'en curso';
      case 'needs_review':
        return 'revisión';
      case 'blocked':
        return 'bloqueada';
      case 'done':
        return 'hecha';
      default:
        return 'pendiente';
    }
  }

  async function submitPlanAdjustment() {
    const text = adjustText.trim();
    if (!text) return;
    adjustingPlan = false;
    adjustText = '';
    await onAdjustPlan(text);
  }

  async function submitQuestionReply() {
    const text = questionReply.trim();
    if (!text) return;
    questionReply = '';
    await onAnswerQuestion(text);
  }

  function clearSuggestions() {
    suggestions = [];
    selectedSuggestion = 0;
  }

  function buildSlashSuggestions(input: string): {
    start: number;
    items: CompletionItem[];
  } {
    const trimmedStart = input.trimStart();
    if (!trimmedStart.startsWith('/')) {
      return { start: 0, items: [] };
    }

    const leadingSpaces = input.length - trimmedStart.length;
    const spaceIdx = trimmedStart.indexOf(' ');
    const targetKind = targetSlot?.kind ?? 'agy';

    // Completing arguments after `/effort `, `/mode `, `/model `
    if (spaceIdx !== -1) {
      const cmd = trimmedStart.slice(0, spaceIdx).toLowerCase();
      const rawArg = trimmedStart.slice(spaceIdx + 1);
      const argLower = rawArg.trimStart().toLowerCase();
      const argStart = leadingSpaces + spaceIdx + 1 + (rawArg.length - rawArg.trimStart().length);

      if (cmd === '/effort') {
        return {
          start: argStart,
          items: EFFORT_LEVELS.filter((l) => l.startsWith(argLower)).map((l) => ({
            value: l,
            description:
              l === 'low'
                ? 'Rápido y ligero'
                : l === 'medium'
                  ? 'Equilibrado (por defecto)'
                  : l === 'high'
                    ? 'Razonamiento profundo'
                    : 'Máximo razonamiento',
          })),
        };
      }

      if (cmd === '/mode' || cmd === '/permissions') {
        return {
          start: argStart,
          items: PERMISSION_OPTIONS.filter(
            (o) => o.value.startsWith(argLower) || o.label.toLowerCase().startsWith(argLower),
          ).map((o) => ({
            value: o.value,
            description: o.shortDesc,
          })),
        };
      }

      if (cmd === '/model') {
        const catalog =
          targetKind === 'codex' ? agentDefaults.codex_models : agentDefaults.agy_models;
        const seen = new Set<string>();
        const unique = catalog.filter((m) => {
          const key = m.label.toLowerCase();
          if (seen.has(key)) return false;
          seen.add(key);
          return (
            m.id.toLowerCase().includes(argLower) || m.label.toLowerCase().includes(argLower)
          );
        });
        return {
          start: argStart,
          items: unique.slice(0, 12).map((m) => ({
            value: m.id,
            description: m.label,
          })),
        };
      }

      return { start: 0, items: [] };
    }

    // Completing the slash command itself
    const prefix = trimmedStart.toLowerCase();
    const baseCommands: CompletionItem[] = [
      { value: '/dual', description: 'Equipo · Lanzar tarea colaborativa con Plan obligatorio' },
      { value: '/handover', description: 'Relevo · Pasar liderazgo y contexto al otro agente' },
      { value: '/model', description: 'Cambiar modelo activo (p. ej. /model gemini)' },
      { value: '/effort', description: 'Cambiar esfuerzo: low | medium | high | xhigh' },
      { value: '/mode', description: 'Cambiar permisos: plan | ask | auto-edit | autonomous' },
      { value: '/new', description: 'Empezar una conversación limpia en el panel activo' },
      { value: '/stop', description: 'Detener el turno actual del agente' },
      { value: '/usage', description: 'Abrir vista de Cuotas y Tokens' },
    ];

    const agyCommands: CompletionItem[] = [
      { value: '/plan', description: 'agy · Planificar paso a paso antes de ejecutar' },
      { value: '/compact', description: 'agy · Resumir y compactar el contexto' },
      { value: '/grill-me', description: 'agy · Alinear decisiones de diseño con preguntas' },
      { value: '/goal', description: 'agy · Ejecutar objetivo largo hasta completarlo' },
      { value: '/boost', description: 'agy · Pensamiento profundo y verificación rigurosa' },
      { value: '/learn', description: 'agy · Persistir aprendizaje en skills/reglas' },
    ];

    const codexCommands: CompletionItem[] = [
      { value: '/review', description: 'codex · Revisar cambios actuales (git diff)' },
      { value: '/compact', description: 'codex · Compactar el hilo de conversación' },
    ];

    const pool =
      targetKind === 'agy'
        ? [...baseCommands, ...agyCommands]
        : targetKind === 'codex'
          ? [...baseCommands, ...codexCommands]
          : baseCommands.filter(
              (c) => c.value === '/dual' || c.value === '/new' || c.value === '/usage',
            );

    return {
      start: leadingSpaces,
      items: pool.filter((c) => c.value.startsWith(prefix)),
    };
  }

  function updateAutoSlashMenu() {
    if (!textareaEl) return;
    const cursorPos = textareaEl.selectionStart ?? draft.length;
    const beforeCursor = draft.slice(0, cursorPos);
    if (beforeCursor.trimStart().startsWith('/')) {
      const { start, items } = buildSlashSuggestions(beforeCursor);
      completionStart = start;
      completionEnd = cursorPos;
      suggestions = items;
      selectedSuggestion = 0;
    } else if (suggestions.length > 0) {
      clearSuggestions();
    }
  }

  function buildMentionSuggestions(token: string): CompletionItem[] {
    const lower = token.toLowerCase();
    const candidates: CompletionItem[] = [];

    tab.terminals.forEach((slot, idx) => {
      const numTag = `@${idx + 1}`;
      candidates.push({
        value: numTag,
        description: `Panel ${idx + 1} (${slotDisplayName(tab, slot)})`,
      });
    });

    if (tab.terminals.some((t) => t.kind === 'agy')) {
      candidates.push({ value: '@agy', description: 'Enviar a agy' });
    }
    if (tab.terminals.some((t) => t.kind === 'codex')) {
      candidates.push({ value: '@codex', description: 'Enviar a codex' });
    }
    if (tab.terminals.some((t) => t.kind === 'fish')) {
      candidates.push({ value: '@fish', description: 'Enviar a terminal fish' });
    }
    if (tab.terminals.length > 1) {
      candidates.push({ value: '@ambos', description: 'Enviar a todos los paneles' });
    }

    return candidates.filter((c) => c.value.toLowerCase().startsWith(lower));
  }

  function longestCommonPrefix(values: string[]): string {
    if (values.length === 0) return '';
    let prefix = values[0];
    for (let i = 1; i < values.length; i++) {
      while (prefix && !values[i].startsWith(prefix)) {
        prefix = prefix.slice(0, -1);
      }
      if (!prefix) break;
    }
    return prefix;
  }

  async function applyCompletion(item: CompletionItem) {
    const suffix = item.value.endsWith('/') ? '' : ' ';
    const before = draft.slice(0, completionStart);
    const after = draft.slice(completionEnd);
    draft = `${before}${item.value}${suffix}${after}`;
    const nextPos = before.length + item.value.length + suffix.length;
    clearSuggestions();
    await tick();
    if (textareaEl) {
      textareaEl.focus();
      textareaEl.setSelectionRange(nextPos, nextPos);
      // If user just picked `/effort`, `/model` or `/mode`, auto-open its argument choices!
      if (
        item.value === '/effort' ||
        item.value === '/model' ||
        item.value === '/mode' ||
        item.value === '/permissions'
      ) {
        updateAutoSlashMenu();
      }
    }
  }

  async function triggerTabCompletion() {
    if (!textareaEl) return;
    const cursorPos = textareaEl.selectionStart ?? draft.length;
    const beforeCursor = draft.slice(0, cursorPos);
    const lastSpaceIdx = beforeCursor.search(/\s[^\s]*$/);
    const tokenStart = lastSpaceIdx === -1 ? 0 : lastSpaceIdx + 1;
    const token = beforeCursor.slice(tokenStart);

    // Local @mentions completion
    if (token.startsWith('@')) {
      const matches = buildMentionSuggestions(token);
      if (matches.length === 1) {
        completionStart = tokenStart;
        completionEnd = cursorPos;
        await applyCompletion(matches[0]);
      } else if (matches.length > 1) {
        completionStart = tokenStart;
        completionEnd = cursorPos;
        suggestions = matches;
        selectedSuggestion = 0;
      }
      return;
    }

    const kind = targetSlot?.kind ?? 'fish';
    const cwd = targetSlot?.cwd ?? tab.cwd;
    const res = await completeInput(kind, cwd, beforeCursor).catch(() => ({
      replacement_start: tokenStart,
      items: [],
    }));

    if (res.items.length === 0) {
      clearSuggestions();
      return;
    }

    completionStart = res.replacement_start;
    completionEnd = cursorPos;

    if (res.items.length === 1) {
      await applyCompletion(res.items[0]);
      return;
    }

    const currentToken = beforeCursor.slice(res.replacement_start);
    const lcp = longestCommonPrefix(res.items.map((i) => i.value));
    if (lcp.length > currentToken.length) {
      const before = draft.slice(0, res.replacement_start);
      const after = draft.slice(cursorPos);
      draft = `${before}${lcp}${after}`;
      const nextPos = before.length + lcp.length;
      completionEnd = nextPos;
      await tick();
      textareaEl?.setSelectionRange(nextPos, nextPos);
    }

    suggestions = res.items;
    selectedSuggestion = 0;
  }

  async function submitDraft() {
    const value = draft.trim();
    const attachmentsToSend = [...pendingAttachments];
    if ((!value && attachmentsToSend.length === 0) || sending) return;
    clearSuggestions();
    sending = true;
    draft = '';
    pendingAttachments = [];
    attachError = null;
    try {
      await onSendPrompt(value, attachmentsToSend);
      await tick();
      if (feedEl) {
        feedEl.scrollTop = feedEl.scrollHeight;
      }
    } finally {
      sending = false;
    }
  }

  function handleKeydown(e: KeyboardEvent) {
    if (suggestions.length > 0) {
      if (e.key === 'Tab') {
        e.preventDefault();
        const delta = e.shiftKey ? -1 : 1;
        selectedSuggestion = (selectedSuggestion + delta + suggestions.length) % suggestions.length;
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        selectedSuggestion = (selectedSuggestion + 1) % suggestions.length;
        return;
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        selectedSuggestion = (selectedSuggestion - 1 + suggestions.length) % suggestions.length;
        return;
      }
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        void applyCompletion(suggestions[selectedSuggestion]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        clearSuggestions();
        return;
      }
    }

    if (e.key === 'Tab' && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      void triggerTabCompletion();
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void submitDraft();
    }
  }

  function handleWindowClick(e: MouseEvent) {
    const el = e.target as HTMLElement | null;
    if (!el?.closest('.perm-anchor')) {
      permMenuOpen = false;
    }
    if (!el?.closest('.composer')) {
      clearSuggestions();
    }
  }
</script>

<svelte:window onclick={handleWindowClick} />

<aside
  class={['chat-panel', chatSide]}
  style:width={`${chatWidth}px`}
  aria-label="Centro de mando"
>
  <header class="chat-header">
    <div
      class="chat-title-drag"
      role="button"
      tabindex="0"
      draggable="true"
      title="Arrastra para mover el Chat a izquierda ↔ derecha"
      ondragstart={onHeaderDragStart}
    >
      <span class="grip" aria-hidden="true">⠿</span>
      <span class="chat-title">Centro de mando</span>
    </div>

    <div class="chat-header-right">
      <button
        type="button"
        class={['target-badge', targetBadge.kind]}
        title={tab.terminals.length > 1
          ? 'Clic para cambiar destino activo (o usa @1, @2, @agy, @codex, @fish)'
          : 'Destino actual del Chat'}
        onclick={onCycleTarget}
      >
        → {targetBadge.label}
      </button>
      <button
        type="button"
        class="side-flip-btn"
        title={chatSide === 'right' ? 'Mover Chat a la izquierda' : 'Mover Chat a la derecha'}
        aria-label="Cambiar lado del Chat"
        onclick={onToggleSide}
      >
        ⇄
      </button>
      <button
        type="button"
        class="side-flip-btn"
        title="Ocultar Centro de mando (Ctrl+B)"
        aria-label="Ocultar panel de Chat"
        onclick={onCollapse}
      >
        {chatSide === 'right' ? '»' : '«'}
      </button>
    </div>
  </header>

  <div class="chat-body" bind:this={feedEl}>
    {#if chatView === 'chat'}
      {#if isTeamMode && tab.teamPhase !== 'idle'}
        <div class={['team-status-bar', tab.teamPhase]}>
          <span class="team-dot"></span>
          <span>{teamPhaseLabel(tab.teamPhase)}</span>
        </div>
      {/if}

      <div class="message-list">
        {#each tab.messages as msg (msg.id)}
          <article class={['msg', msg.role]}>
            <div class="msg-meta">
              <span class={['msg-role', msg.role]}>
                {msg.role === 'user'
                  ? 'Tú'
                  : msg.role === 'director'
                    ? 'Director'
                    : 'Relay'}
              </span>
              <span class="msg-target">→ {msg.target}</span>
              {#if msg.permission}
                <span class="msg-perm">{msg.permission}</span>
              {/if}
              <span class="msg-ts">{msg.ts}</span>
            </div>
            {#if msg.role === 'director'}
              <div class="msg-md">{@html renderMarkdown(msg.text)}</div>
            {:else if msg.text}
              <p class="msg-text">{msg.text}</p>
            {/if}
            {#if msg.attachments && msg.attachments.length > 0}
              <div class="msg-attachments">
                {#each msg.attachments as att (att.id)}
                  <button
                    type="button"
                    class="msg-att-thumb"
                    title={`${att.name} · Clic para ampliar`}
                    onclick={() => void attachmentStore.openLightbox(att)}
                  >
                    {#if attachmentStore.getPreview(att)}
                      <img src={attachmentStore.getPreview(att) ?? ''} alt={att.name} />
                    {:else}
                      <span class="msg-att-fallback">{att.name}</span>
                    {/if}
                  </button>
                {/each}
              </div>
            {/if}
          </article>
        {/each}

        {#if directorLiveTurn}
          <article class="msg director streaming">
            <div class="msg-meta">
              <span class="msg-role">Director</span>
              <span class="msg-target">→ {tab.director} ★</span>
              <span class="msg-ts">escribiendo…</span>
            </div>
            {#if directorLiveTurn.responseText.trim()}
              <div class="msg-md">{@html renderMarkdown(directorLiveTurn.responseText)}</div>
            {:else}
              <p class="msg-thinking">
                {tab.teamPhase === 'planning'
                  ? 'Analizando el proyecto y preparando respuesta…'
                  : 'Coordinando con el equipo…'}
              </p>
            {/if}
          </article>
        {/if}

        {#if tab.pendingPlan}
          <section class="orch-block plan-block" aria-label="Plan inicial obligatorio">
            <div class="orch-head">
              <span class="orch-eyebrow">Plan inicial · Director {tab.pendingPlan.director} ★</span>
              <span class="orch-badge">Aprobación requerida</span>
            </div>

            <div class="plan-goal">{tab.pendingPlan.goal}</div>
            {#if tab.pendingPlan.summary}
              <p class="plan-summary">{tab.pendingPlan.summary}</p>
            {/if}

            <div class="plan-tasks">
              {#each tab.pendingPlan.tasks as task (task.id)}
                <div class="plan-task-row">
                  <span class={['owner-dot', task.owner]}></span>
                  <div class="plan-task-copy">
                    <div class="plan-task-head">
                      <code>{task.id}</code>
                      <span class={['owner-tag', task.owner]}>{task.owner}</span>
                      <strong>{task.title}</strong>
                    </div>
                    {#if task.details}
                      <p class="plan-task-details">{task.details}</p>
                    {/if}
                  </div>
                </div>
              {/each}
            </div>

            {#if tab.pendingPlan.contracts.length > 0}
              <div class="plan-contracts">
                <span class="plan-sub-label">Contratos previstos</span>
                <ul>
                  {#each tab.pendingPlan.contracts as item (item)}
                    <li>{item}</li>
                  {/each}
                </ul>
              </div>
            {/if}

            {#if adjustingPlan}
              <div class="inline-reply-box">
                <textarea
                  class="inline-textarea"
                  rows="2"
                  bind:value={adjustText}
                  placeholder="Indica qué cambiar en el plan antes de empezar…"
                  onkeydown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void submitPlanAdjustment();
                    }
                  }}
                ></textarea>
                <div class="inline-actions">
                  <button
                    type="button"
                    class="orch-btn primary"
                    disabled={!adjustText.trim()}
                    onclick={() => void submitPlanAdjustment()}
                  >
                    Enviar ajuste
                  </button>
                  <button
                    type="button"
                    class="orch-btn ghost"
                    onclick={() => {
                      adjustingPlan = false;
                      adjustText = '';
                    }}
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            {:else}
              <div class="orch-actions">
                <button
                  type="button"
                  class="orch-btn primary"
                  onclick={() => void onApprovePlan()}
                >
                  ✓ Aprobar y ejecutar
                </button>
                <button
                  type="button"
                  class="orch-btn"
                  onclick={() => (adjustingPlan = true)}
                >
                  ✎ Ajustar
                </button>
                <button
                  type="button"
                  class="orch-btn danger"
                  onclick={onCancelPlan}
                >
                  ✕ Cancelar
                </button>
              </div>
            {/if}
          </section>
        {/if}

        {#if tab.pendingQuestion}
          <section class="orch-block question-block" aria-label="Pregunta escalada del equipo">
            <div class="orch-head">
              <span class="orch-eyebrow">Consulta de {tab.pendingQuestion.from}</span>
              <span class="msg-ts">{tab.pendingQuestion.ts}</span>
            </div>
            <p class="question-text">{tab.pendingQuestion.question}</p>
            {#if tab.pendingQuestion.context}
              <p class="question-ctx">{tab.pendingQuestion.context}</p>
            {/if}
            <div class="inline-reply-box">
              <input
                type="text"
                class="inline-input"
                bind:value={questionReply}
                placeholder={`Responder a ${tab.pendingQuestion.from}…`}
                onkeydown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void submitQuestionReply();
                  }
                }}
              />
              <button
                type="button"
                class="orch-btn primary"
                disabled={!questionReply.trim()}
                onclick={() => void submitQuestionReply()}
              >
                Responder
              </button>
            </div>
          </section>
        {/if}
      </div>
    {:else if chatView === 'agents'}
      {#if tab.tasks.length === 0 && tab.contracts.length === 0 && tab.locks.length === 0 && tab.busMessages.length === 0}
        <div class="quiet-empty">
          <div class="quiet-title">Bus MCP en vivo (agy ↔ codex)</div>
          <p class="quiet-copy">
            Activa <strong>Equipo</strong> en la barra superior (cuando tengas <code>agy</code> y
            <code>codex</code> en la pestaña) o escribe <code>/dual &lt;objetivo&gt;</code> en Chat
            para ver aquí las subtareas, contratos compartidos, candados de archivo y mensajes tipados.
          </p>
        </div>
      {:else}
        <div class="agents-bus">
          {#if tab.tasks.length > 0}
            <section class="bus-section">
              <div class="bus-section-head">
                <span>Subtareas</span>
                <span class="bus-count">
                  {tab.tasks.filter((t) => t.status === 'done').length}/{tab.tasks.length}
                </span>
              </div>
              <div class="bus-list">
                {#each tab.tasks as task (task.id)}
                  <div class="bus-task-item">
                    <div class="bus-task-top">
                      <code class="bus-task-id">{task.id}</code>
                      <span class={['owner-tag', task.owner]}>{task.owner}</span>
                      <span class={['status-tag', task.status]}>{taskStatusLabel(task.status)}</span>
                    </div>
                    <div class="bus-task-title">{task.title}</div>
                    {#if task.summary}
                      <div class="bus-task-summary">{task.summary}</div>
                    {/if}
                  </div>
                {/each}
              </div>
            </section>
          {/if}

          {#if tab.contracts.length > 0}
            <section class="bus-section">
              <div class="bus-section-head">
                <span>Contratos</span>
                <span class="bus-count">{tab.contracts.length}</span>
              </div>
              <div class="bus-list">
                {#each tab.contracts as contract (contract.name)}
                  <div class="contract-item">
                    <button
                      type="button"
                      class="contract-toggle"
                      onclick={() =>
                        (expandedContract =
                          expandedContract === contract.name ? null : contract.name)}
                    >
                      <span class={['owner-dot', contract.author]}></span>
                      <strong>{contract.name}</strong>
                      <span class="msg-ts">{contract.author} · {contract.ts}</span>
                    </button>
                    {#if expandedContract === contract.name}
                      <pre class="contract-spec">{contract.spec}</pre>
                    {/if}
                  </div>
                {/each}
              </div>
            </section>
          {/if}

          {#if tab.locks.length > 0}
            <section class="bus-section">
              <div class="bus-section-head">
                <span>Candados de archivo</span>
                <span class="bus-count">{tab.locks.length}</span>
              </div>
              <div class="lock-chips">
                {#each tab.locks as lock (lock.path)}
                  <span class="lock-chip" title={`Bloqueado por ${lock.owner}`}>
                    <span class={['owner-dot', lock.owner]}></span>
                    <code>{lock.path}</code>
                  </span>
                {/each}
              </div>
            </section>
          {/if}

          {#if tab.busMessages.length > 0}
            <section class="bus-section">
              <div class="bus-section-head">
                <span>Mensajes MCP</span>
                <span class="bus-count">{tab.busMessages.length}</span>
              </div>
              <div class="bus-msg-list">
                {#each tab.busMessages as bmsg (bmsg.id)}
                  <article class="bus-msg">
                    <div class="bus-msg-meta">
                      <span class={['bus-actor', bmsg.from]}>{bmsg.from}</span>
                      <span class="bus-arrow">→</span>
                      <span class={['bus-actor', bmsg.to]}>{bmsg.to}</span>
                      <span class={['bus-type', bmsg.msg_type.toLowerCase()]}>{bmsg.msg_type}</span>
                      {#if bmsg.task_id}
                        <code class="bus-task-ref">{bmsg.task_id}</code>
                      {/if}
                      <span class="msg-ts">{bmsg.ts}</span>
                    </div>
                    <p class="bus-msg-body">{bmsg.body}</p>
                  </article>
                {/each}
              </div>
            </section>
          {/if}
        </div>
      {/if}
    {:else}
      <div class="activity-list">
        {#each tab.activity as entry (entry.id)}
          <div class="activity-row">
            <span class="act-ts">{entry.ts}</span>
            <span class={['act-agent', entry.agent]}>{entry.agent}</span>
            <span class="act-cwd" title={entry.cwd}>{entry.cwd}</span>
            <span class="act-summary">{entry.summary}</span>
          </div>
        {/each}
      </div>
    {/if}
  </div>

  <!-- Live background commands strip (always visible in real time, never hidden in a 4th tab) -->
  <LiveCommandStrip commands={tab.liveCommands} onClearFinished={onClearFinishedCommands} />

  <div class="view-switcher" role="tablist" aria-label="Vistas del panel">
    <button
      type="button"
      role="tab"
      aria-selected={chatView === 'chat'}
      class={['switch-btn', { active: chatView === 'chat' }]}
      onclick={() => onChangeView('chat')}
    >
      Chat
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={chatView === 'agents'}
      class={['switch-btn', { active: chatView === 'agents' }]}
      onclick={() => onChangeView('agents')}
    >
      Agentes
      {#if tab.unreadAgentMessages > 0}
        <span class="count-pill unread">{tab.unreadAgentMessages}</span>
      {:else if tab.busMessages.length > 0}
        <span class="count-pill">{tab.busMessages.length}</span>
      {/if}
    </button>
    <button
      type="button"
      role="tab"
      aria-selected={chatView === 'activity'}
      class={['switch-btn', { active: chatView === 'activity' }]}
      onclick={() => onChangeView('activity')}
    >
      Actividad
      {#if tab.activity.length > 0}
        <span class="count-pill">{tab.activity.length}</span>
      {/if}
    </button>
  </div>

  <div
    class={['composer', { 'drag-active': draggingFiles }]}
    role="presentation"
    ondragover={handleComposerDragOver}
    ondragleave={handleComposerDragLeave}
    ondrop={handleComposerDrop}
  >
    {#if draggingFiles}
      <div class="drop-overlay" aria-hidden="true">
        Suelta aquí las imágenes o capturas
      </div>
    {/if}

    {#if suggestions.length > 0}
      <div class="completion-popup" role="listbox" aria-label="Sugerencias de autocompletado">
        {#each suggestions as item, idx (item.value)}
          <button
            type="button"
            role="option"
            aria-selected={idx === selectedSuggestion}
            class={['comp-item', { selected: idx === selectedSuggestion }]}
            onclick={() => void applyCompletion(item)}
          >
            <span class="comp-val">{item.value}</span>
            {#if item.description}
              <span class="comp-desc">{item.description}</span>
            {/if}
          </button>
        {/each}
      </div>
    {/if}

    {#if pendingAttachments.length > 0}
      <div class="attachments-strip" aria-label="Imágenes adjuntas">
        {#each pendingAttachments as att (att.id)}
          <div class="att-chip">
            <button
              type="button"
              class="att-thumb-btn"
              title={`${att.name} (${formatAttachmentSize(att.size_bytes)}) · Clic para ampliar`}
              onclick={() => void attachmentStore.openLightbox(att)}
            >
              {#if attachmentStore.getPreview(att)}
                <img src={attachmentStore.getPreview(att) ?? ''} alt={att.name} />
              {:else}
                <span class="att-thumb-fallback">IMG</span>
              {/if}
            </button>
            <button
              type="button"
              class="att-remove-btn"
              title="Quitar imagen"
              aria-label={`Quitar ${att.name}`}
              onclick={() => removePendingAttachment(att.id)}
            >
              ×
            </button>
          </div>
        {/each}
      </div>
    {/if}

    {#if attachError}
      <div class="attach-error" role="alert">{attachError}</div>
    {/if}

    <textarea
      bind:this={textareaEl}
      class="composer-input"
      rows="3"
      bind:value={draft}
      placeholder={tab.pendingQuestion
        ? `Responde a ${tab.pendingQuestion.from}…`
        : isTeamMode
          ? `Objetivo para el equipo (Director: ${tab.director} ★) o /dual…`
          : targetSlot
            ? targetSlot.kind === 'fish'
              ? `Comando para ${targetBadge.label} (Tab completa fish)…`
              : `Escribe para ${targetBadge.label} (/ comandos · Ctrl+V capturas)…`
            : 'Despliega un panel con Ctrl+N o escribe /dual <objetivo>…'}
      oninput={updateAutoSlashMenu}
      onkeydown={handleKeydown}
      onpaste={handlePaste}
    ></textarea>

    <div class="composer-bar">
      {#if hasAgentTerminals}
        <div class="perm-anchor">
          <button
            type="button"
            class="perm-btn"
            title={`${currentPermOption.shortDesc}\nagy: ${currentPermOption.agyFlag}\ncodex: ${currentPermOption.codexFlag}`}
            aria-expanded={permMenuOpen}
            onclick={(e) => {
              e.stopPropagation();
              permMenuOpen = !permMenuOpen;
            }}
          >
            <span class={['perm-dot', tab.permission]}></span>
            <span>{currentPermOption.label}</span>
            <span class="caret">▾</span>
          </button>

          {#if permMenuOpen}
            <div class="perm-popover" role="menu">
              {#each PERMISSION_OPTIONS as opt (opt.value)}
                <button
                  type="button"
                  class={['perm-item', { selected: tab.permission === opt.value }]}
                  onclick={() => {
                    onSetPermission(opt.value);
                    permMenuOpen = false;
                  }}
                >
                  <div class="perm-item-head">
                    <span class={['perm-dot', opt.value]}></span>
                    <strong>{opt.label}</strong>
                  </div>
                  <small>{opt.shortDesc}</small>
                  <code>agy: {opt.agyFlag} · codex: {opt.codexFlag}</code>
                </button>
              {/each}
            </div>
          {/if}
        </div>
      {:else}
        <span class="shell-hint">Tab: autocompletar</span>
      {/if}

      <div class="composer-actions">
        <button
          type="button"
          class="attach-btn"
          disabled={attaching}
          title="Adjuntar imagen o captura (también puedes pegar con Ctrl+V o arrastrar)"
          aria-label="Adjuntar imagen"
          onclick={() => void handlePickImages()}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <rect x="3" y="3" width="18" height="18" rx="3" />
            <circle cx="8.5" cy="8.5" r="1.5" />
            <path d="M21 15l-5-5L5 21" />
          </svg>
        </button>

        <button
          type="button"
          class="send-btn"
          disabled={!canSubmitDraft}
          title="Enviar (Enter)"
          aria-label="Enviar prompt"
          onclick={submitDraft}
        >
          ↵
        </button>
      </div>
    </div>
  </div>
</aside>

<style>
  .chat-panel {
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: 100%;
    background: var(--surface);
  }

  .chat-header {
    height: 30px;
    flex-shrink: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding: 0 8px;
    border-bottom: 1px solid var(--border);
  }

  .chat-title-drag {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    overflow: hidden;
    cursor: grab;
  }

  .chat-title-drag:active {
    cursor: grabbing;
  }

  .grip {
    color: var(--muted);
    font-size: 13px;
    opacity: 0.75;
    flex-shrink: 0;
  }

  .chat-title {
    font-size: 12px;
    font-weight: 600;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .chat-header-right {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .target-badge {
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 2px 7px;
    border-radius: 999px;
    background: var(--surface-hover);
    color: var(--text-secondary);
    white-space: nowrap;
    flex-shrink: 0;
    transition: filter var(--transition-fast);
  }

  .target-badge:hover {
    filter: brightness(1.06);
  }

  .target-badge.agy {
    background: var(--primary-soft);
    color: var(--primary);
  }

  .target-badge.codex {
    background: var(--tertiary-soft);
    color: var(--tertiary);
  }

  .target-badge.fish {
    background: var(--success-soft);
    color: var(--success);
  }

  .target-badge.team {
    background: var(--primary);
    color: var(--on-primary);
    font-weight: 600;
  }

  .side-flip-btn {
    width: 22px;
    height: 22px;
    border-radius: 5px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--muted);
    font-size: 13px;
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .side-flip-btn:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .chat-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 10px 10px 8px;
    user-select: text;
  }

  .message-list {
    display: flex;
    flex-direction: column;
    gap: 9px;
  }

  .msg {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 7px 9px;
    border-radius: var(--radius-md);
    border: 1px solid var(--border);
    background: color-mix(in srgb, var(--surface) 75%, transparent);
    animation: relay-item-in 150ms var(--ease-out) both;
  }

  .msg.user {
    border-color: color-mix(in srgb, var(--primary) 30%, var(--border));
    background: color-mix(in srgb, var(--primary-soft) 72%, var(--surface));
  }

  .msg.director {
    border-color: color-mix(in srgb, var(--tertiary) 28%, var(--border));
    border-left: 3px solid var(--tertiary);
    background: var(--bg);
  }

  .msg.director.streaming {
    border-left-color: var(--primary);
  }

  .msg.system {
    padding: 5px 8px;
    border-color: transparent;
    border-left: 2px solid var(--border-strong);
    border-radius: 0;
    background: transparent;
    opacity: 0.85;
  }

  .msg.system .msg-text {
    font-size: 11.5px;
    color: var(--text-secondary);
  }

  .msg-thinking {
    margin: 0;
    font-size: 12px;
    font-style: italic;
    color: var(--muted);
  }

  .team-status-bar {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 5px 8px;
    margin-bottom: 10px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg);
    font-size: 11.5px;
    color: var(--text-secondary);
  }

  .team-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    flex-shrink: 0;
    background: var(--primary);
  }

  .team-status-bar.awaiting_approval .team-dot,
  .team-status-bar.waiting_mastermind .team-dot {
    background: var(--tertiary);
  }

  .team-status-bar.paused .team-dot {
    background: var(--muted);
  }

  .team-status-bar.completed .team-dot {
    background: var(--success);
  }

  .msg-md {
    font-size: 12.5px;
    line-height: 1.48;
    color: var(--text);
    word-break: break-word;
  }

  .msg-md :global(.md-p) {
    margin: 0 0 6px;
  }

  .msg-md :global(.md-p:last-child) {
    margin-bottom: 0;
  }

  .msg-md :global(.md-list) {
    margin: 4px 0 6px;
    padding-left: 16px;
  }

  .msg-md :global(.md-inline-code) {
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 1px 4px;
    border-radius: 4px;
    background: var(--surface-hover);
  }

  .msg-md :global(.md-pre) {
    margin: 6px 0;
    padding: 7px 9px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg);
    font-family: var(--font-mono);
    font-size: 11px;
    overflow-x: auto;
  }

  /* Interactive Plan & Escalation blocks */
  .orch-block {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 10px 10px 9px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--bg);
    animation: relay-item-in 165ms var(--ease-out) both;
  }

  .plan-block {
    border-left: 3px solid var(--primary);
  }

  .question-block {
    border-left: 3px solid var(--tertiary);
  }

  .orch-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .orch-eyebrow {
    font-size: 11px;
    font-weight: 600;
    color: var(--primary);
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }

  .question-block .orch-eyebrow {
    color: var(--tertiary);
  }

  .orch-badge {
    font-family: var(--font-mono);
    font-size: 10px;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--primary-soft);
    color: var(--primary);
  }

  .plan-goal {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text);
  }

  .plan-summary {
    margin: 0;
    font-size: 12px;
    color: var(--text-secondary);
    line-height: 1.45;
  }

  .plan-tasks {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 6px;
    border-top: 1px solid var(--border);
  }

  .plan-task-row {
    display: flex;
    align-items: flex-start;
    gap: 7px;
  }

  .owner-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    margin-top: 5px;
    flex-shrink: 0;
    background: var(--muted);
  }

  .owner-dot.agy {
    background: var(--primary);
  }

  .owner-dot.codex {
    background: var(--tertiary);
  }

  .plan-task-copy {
    flex: 1;
    min-width: 0;
  }

  .plan-task-head {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 5px;
    font-size: 12px;
    color: var(--text);
  }

  .plan-task-head code {
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--muted);
  }

  .owner-tag {
    font-family: var(--font-mono);
    font-size: 10px;
    font-weight: 600;
    padding: 0 5px;
    border-radius: 4px;
    background: var(--surface-hover);
    color: var(--text-secondary);
  }

  .owner-tag.agy {
    background: var(--primary-soft);
    color: var(--primary);
  }

  .owner-tag.codex {
    background: var(--tertiary-soft);
    color: var(--tertiary);
  }

  .plan-task-details {
    margin: 2px 0 0;
    font-size: 11.5px;
    color: var(--text-secondary);
    line-height: 1.4;
  }

  .plan-contracts {
    padding-top: 6px;
    border-top: 1px solid var(--border);
  }

  .plan-sub-label {
    font-size: 10.5px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--muted);
  }

  .plan-contracts ul {
    margin: 4px 0 0;
    padding-left: 16px;
    font-size: 11.5px;
    color: var(--text-secondary);
  }

  .orch-actions,
  .inline-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding-top: 4px;
  }

  .orch-btn {
    height: 26px;
    padding: 0 9px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    font-size: 11.5px;
    font-weight: 500;
    color: var(--text);
    transition: background var(--transition-fast), border-color var(--transition-fast), filter var(--transition-fast);
  }

  .orch-btn:hover:not(:disabled) {
    background: var(--surface-hover);
  }

  .orch-btn:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .orch-btn.primary {
    background: var(--primary);
    border-color: var(--primary);
    color: var(--on-primary);
    font-weight: 600;
  }

  .orch-btn.primary:hover:not(:disabled) {
    background: var(--primary);
    filter: brightness(1.07);
  }

  .orch-btn.danger {
    color: var(--error);
    border-color: var(--border);
  }

  .orch-btn.danger:hover {
    background: var(--error-soft);
    border-color: var(--error);
  }

  .orch-btn.ghost {
    border-color: transparent;
    background: transparent;
    color: var(--text-secondary);
  }

  .inline-reply-box {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .inline-textarea,
  .inline-input {
    width: 100%;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--surface);
    padding: 6px 8px;
    font-size: 12px;
    color: var(--text);
    user-select: text;
  }

  .inline-textarea:focus,
  .inline-input:focus {
    outline: none;
    border-color: var(--primary);
  }

  .question-text {
    margin: 0;
    font-size: 12.5px;
    color: var(--text);
    line-height: 1.45;
  }

  .question-ctx {
    margin: 0;
    font-size: 11.5px;
    color: var(--text-secondary);
    white-space: pre-wrap;
  }

  /* Agentes MCP live bus */
  .agents-bus {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }

  .bus-section {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .bus-section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 10.5px;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--muted);
    padding-bottom: 4px;
    border-bottom: 1px solid var(--border);
  }

  .bus-count {
    font-family: var(--font-mono);
    color: var(--text-secondary);
  }

  .bus-list,
  .bus-msg-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .bus-task-item {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 6px 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg);
  }

  .bus-task-top {
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .bus-task-id {
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--muted);
  }

  .status-tag {
    margin-left: auto;
    font-family: var(--font-mono);
    font-size: 10px;
    padding: 0 5px;
    border-radius: 999px;
    background: var(--surface-hover);
    color: var(--text-secondary);
  }

  .status-tag.in_progress {
    background: var(--primary-soft);
    color: var(--primary);
  }

  .status-tag.needs_review {
    background: var(--tertiary-soft);
    color: var(--tertiary);
  }

  .status-tag.done {
    background: var(--success-soft);
    color: var(--success);
  }

  .status-tag.blocked {
    background: var(--error-soft);
    color: var(--error);
  }

  .bus-task-title {
    font-size: 12px;
    font-weight: 500;
    color: var(--text);
  }

  .bus-task-summary {
    font-size: 11px;
    color: var(--text-secondary);
  }

  .contract-item {
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--bg);
    overflow: hidden;
  }

  .contract-toggle {
    width: 100%;
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 6px 8px;
    font-size: 12px;
    color: var(--text);
    text-align: left;
  }

  .contract-toggle .owner-dot {
    margin-top: 0;
  }

  .contract-toggle:hover {
    background: var(--surface-hover);
  }

  .contract-spec {
    margin: 0;
    padding: 7px 8px;
    border-top: 1px solid var(--border);
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--text-secondary);
    white-space: pre-wrap;
    word-break: break-word;
    max-height: 180px;
    overflow-y: auto;
  }

  .lock-chips {
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .lock-chip {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 7px;
    border-radius: 999px;
    border: 1px solid var(--border);
    background: var(--bg);
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--text-secondary);
  }

  .lock-chip .owner-dot {
    margin-top: 0;
  }

  .bus-msg {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding-left: 8px;
    border-left: 2px solid var(--border-strong);
  }

  .bus-msg-meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    font-size: 10.5px;
  }

  .bus-actor {
    font-family: var(--font-mono);
    font-weight: 600;
    color: var(--text-secondary);
  }

  .bus-actor.agy {
    color: var(--primary);
  }

  .bus-actor.codex {
    color: var(--tertiary);
  }

  .bus-actor.mastermind {
    color: var(--success);
  }

  .bus-arrow {
    color: var(--muted);
  }

  .bus-type {
    font-family: var(--font-mono);
    font-size: 9.5px;
    padding: 0 5px;
    border-radius: 4px;
    background: var(--surface-hover);
    color: var(--text-secondary);
  }

  .bus-type.done {
    background: var(--success-soft);
    color: var(--success);
  }

  .bus-type.blocked {
    background: var(--error-soft);
    color: var(--error);
  }

  .bus-type.contract,
  .bus-type.review_request {
    background: var(--tertiary-soft);
    color: var(--tertiary);
  }

  .bus-type.task_assign {
    background: var(--primary-soft);
    color: var(--primary);
  }

  .bus-task-ref {
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--muted);
  }

  .bus-msg-body {
    margin: 0;
    font-size: 12px;
    color: var(--text);
    white-space: pre-wrap;
    word-break: break-word;
    line-height: 1.42;
  }

  .msg-meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
    font-size: 11px;
    color: var(--muted);
  }

  .msg-role {
    font-weight: 650;
    color: var(--text-secondary);
  }

  .msg-role.user {
    color: var(--primary);
  }

  .msg-role.director {
    color: var(--tertiary);
  }

  .msg-target {
    font-family: var(--font-mono);
    color: var(--primary);
  }

  .msg-perm {
    font-family: var(--font-mono);
    padding: 0 5px;
    border-radius: 4px;
    background: var(--surface-hover);
    font-size: 10px;
  }

  .msg-ts {
    margin-left: auto;
    font-family: var(--font-mono);
    font-size: 10px;
  }

  .msg-text {
    margin: 0;
    font-size: 12.5px;
    color: var(--text);
    white-space: pre-wrap;
    word-break: break-word;
  }

  .quiet-empty {
    padding: 16px 6px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .quiet-title {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text);
  }

  .quiet-copy {
    margin: 0;
    font-size: 12px;
    color: var(--text-secondary);
    line-height: 1.55;
  }

  .quiet-copy code {
    font-family: var(--font-mono);
    font-size: 11px;
    padding: 1px 4px;
    border-radius: 4px;
    background: var(--surface-hover);
  }

  .activity-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .activity-row {
    display: grid;
    grid-template-columns: auto auto auto 1fr;
    align-items: baseline;
    gap: 6px;
    font-size: 11.5px;
    padding-bottom: 5px;
    border-bottom: 1px solid var(--border);
  }

  .act-ts {
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--muted);
  }

  .act-agent {
    font-family: var(--font-mono);
    font-size: 11px;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .act-agent.agy {
    color: var(--primary);
  }

  .act-agent.codex {
    color: var(--tertiary);
  }

  .act-agent.fish {
    color: var(--success);
  }

  .act-cwd {
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--muted);
    max-width: 80px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .act-summary {
    color: var(--text);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  /* 3-view switcher */
  .view-switcher {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    border-top: 1px solid var(--border);
    border-bottom: 1px solid var(--border);
    padding: 3px;
    gap: 3px;
    flex-shrink: 0;
  }

  .switch-btn {
    height: 25px;
    border-radius: 5px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    font-size: 12px;
    font-weight: 500;
    color: var(--text-secondary);
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .switch-btn:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .switch-btn.active {
    background: var(--surface-active);
    color: var(--primary);
    font-weight: 600;
  }

  .count-pill {
    font-family: var(--font-mono);
    font-size: 10px;
    padding: 0 5px;
    border-radius: 999px;
    background: var(--surface-hover);
    color: var(--text-secondary);
  }

  .count-pill.unread {
    background: var(--primary);
    color: var(--on-primary);
    font-weight: 600;
  }

  /* Composer + Tab completion popup */
  .composer {
    position: relative;
    padding: 7px 9px 9px;
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex-shrink: 0;
  }

  .completion-popup {
    position: absolute;
    bottom: calc(100% + 4px);
    left: 9px;
    right: 9px;
    max-height: 210px;
    overflow-y: auto;
    background: var(--surface-elevated);
    border: 1px solid var(--border-strong);
    animation: relay-popover-up 140ms var(--ease-out) both;
    border-radius: var(--radius-md);
    padding: 4px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    z-index: 55;
    backdrop-filter: blur(18px);
    box-shadow: 0 10px 26px rgba(0, 0, 0, 0.2);
  }

  .comp-item {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
    padding: 5px 8px;
    border-radius: 5px;
    text-align: left;
    transition: background var(--transition-fast);
  }

  .comp-item:hover,
  .comp-item.selected {
    background: var(--surface-active);
  }

  .comp-val {
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-weight: 600;
    color: var(--text);
    white-space: nowrap;
  }

  .comp-item.selected .comp-val {
    color: var(--primary);
  }

  .comp-desc {
    font-size: 10.5px;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .composer-input {
    width: 100%;
    resize: none;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg);
    padding: 7px 9px;
    font-size: 12.5px;
    line-height: 1.42;
    color: var(--text);
    user-select: text;
    transition: border-color var(--transition-fast);
  }

  .composer-input:focus {
    outline: none;
    border-color: var(--primary);
  }

  .composer-input::placeholder {
    color: var(--muted);
  }

  .composer-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .perm-anchor {
    position: relative;
  }

  .perm-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 25px;
    padding: 0 8px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg);
    font-size: 12px;
    color: var(--text);
    transition: border-color var(--transition-fast), background var(--transition-fast);
  }

  .perm-btn:hover {
    border-color: var(--border-strong);
    background: var(--surface-hover);
  }

  .perm-dot {
    width: 7px;
    height: 7px;
    border-radius: 999px;
    flex-shrink: 0;
  }

  .perm-dot.plan {
    background: var(--muted);
  }

  .perm-dot.ask {
    background: var(--primary);
  }

  .perm-dot.auto-edit {
    background: var(--tertiary);
  }

  .perm-dot.autonomous {
    background: var(--success);
  }

  .caret {
    color: var(--muted);
    font-size: 11px;
  }

  .perm-popover {
    position: absolute;
    bottom: calc(100% + 6px);
    left: 0;
    width: 280px;
    background: var(--surface-elevated);
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-md);
    padding: 5px;
    display: flex;
    animation: relay-popover-up 145ms var(--ease-out) both;
    flex-direction: column;
    gap: 2px;
    z-index: 50;
    backdrop-filter: blur(18px);
    box-shadow: 0 10px 28px rgba(0, 0, 0, 0.2);
  }

  .perm-item {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 7px 8px;
    border-radius: var(--radius-sm);
    text-align: left;
    transition: background var(--transition-fast);
  }

  .perm-item:hover {
    background: var(--surface-hover);
  }

  .perm-item.selected {
    background: var(--surface-active);
  }

  .perm-item-head {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
  }

  .perm-item small {
    font-size: 11px;
    color: var(--text-secondary);
  }

  .perm-item code {
    font-family: var(--font-mono);
    font-size: 10px;
    color: var(--muted);
    margin-top: 1px;
  }

  .shell-hint {
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--muted);
  }

  .send-btn {
    height: 25px;
    min-width: 34px;
    padding: 0 10px;
    border-radius: var(--radius-sm);
    background: var(--primary);
    color: var(--on-primary);
    font-size: 13px;
    font-weight: 600;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: filter var(--transition-fast), opacity var(--transition-fast);
  }

  .send-btn:hover:not(:disabled) {
    filter: brightness(1.08);
  }

  .send-btn:disabled {
    opacity: 0.42;
    cursor: default;
  }

  .composer-actions {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }

  .attach-btn {
    width: 26px;
    height: 25px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg);
    color: var(--text-secondary);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition:
      border-color var(--transition-fast),
      background var(--transition-fast),
      color var(--transition-fast);
  }

  .attach-btn:hover:not(:disabled) {
    border-color: var(--border-strong);
    background: var(--surface-hover);
    color: var(--primary);
  }

  .attach-btn:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .composer.drag-active {
    position: relative;
  }

  .drop-overlay {
    position: absolute;
    inset: 4px;
    z-index: 40;
    border-radius: var(--radius-sm);
    border: 1.5px dashed var(--primary);
    background: color-mix(in srgb, var(--surface) 88%, var(--primary) 12%);
    backdrop-filter: blur(6px);
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    font-weight: 600;
    color: var(--primary);
    pointer-events: none;
  }

  .attachments-strip {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 6px;
  }

  .att-chip {
    position: relative;
    width: 50px;
    height: 44px;
    border-radius: 6px;
    border: 1px solid var(--border-strong);
    background: var(--bg);
    overflow: hidden;
  }

  .att-thumb-btn {
    width: 100%;
    height: 100%;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .att-thumb-btn img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .att-thumb-fallback {
    font-family: var(--font-mono);
    font-size: 9.5px;
    color: var(--muted);
  }

  .att-remove-btn {
    position: absolute;
    top: 2px;
    right: 2px;
    width: 16px;
    height: 16px;
    border-radius: 999px;
    background: color-mix(in srgb, var(--bg) 82%, rgba(0, 0, 0, 0.72));
    color: var(--text);
    font-size: 11px;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    opacity: 0.85;
    transition: opacity var(--transition-fast), background var(--transition-fast);
  }

  .att-remove-btn:hover {
    opacity: 1;
    background: var(--danger);
    color: #fff;
  }

  .attach-error {
    margin-bottom: 6px;
    padding: 4px 7px;
    border-radius: var(--radius-sm);
    border: 1px solid color-mix(in srgb, var(--danger) 45%, transparent);
    background: color-mix(in srgb, var(--danger) 12%, transparent);
    font-size: 11px;
    color: var(--danger);
  }

  .msg-attachments {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 4px;
  }

  .msg-att-thumb {
    width: 68px;
    height: 50px;
    border-radius: 6px;
    border: 1px solid var(--border);
    background: var(--bg);
    overflow: hidden;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    transition: border-color var(--transition-fast), transform var(--transition-fast);
  }

  .msg-att-thumb:hover {
    border-color: var(--primary);
    transform: translateY(-1px);
  }

  .msg-att-thumb img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }

  .msg-att-fallback {
    font-family: var(--font-mono);
    font-size: 9.5px;
    color: var(--muted);
    padding: 4px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
