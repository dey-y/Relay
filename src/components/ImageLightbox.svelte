<script lang="ts">
  import { attachmentStore } from '../lib/attachments.svelte';

  function handleKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && attachmentStore.lightbox) {
      e.preventDefault();
      attachmentStore.closeLightbox();
    }
  }
</script>

<svelte:window onkeydown={handleKeydown} />

{#if attachmentStore.lightbox}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <div
    class="lightbox-backdrop"
    role="dialog"
    aria-modal="true"
    aria-label={`Vista previa de ${attachmentStore.lightbox.name}`}
    tabindex="-1"
    onclick={() => attachmentStore.closeLightbox()}
  >
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <div class="lightbox-card" role="document" onclick={(e) => e.stopPropagation()}>
      <header class="lightbox-head">
        <div class="lightbox-meta">
          <strong class="lightbox-name">{attachmentStore.lightbox.name}</strong>
          <code class="lightbox-path" title={attachmentStore.lightbox.path}>
            {attachmentStore.lightbox.path}
          </code>
        </div>
        <button
          type="button"
          class="lightbox-close"
          aria-label="Cerrar vista previa"
          title="Cerrar (Esc)"
          onclick={() => attachmentStore.closeLightbox()}
        >
          ×
        </button>
      </header>
      <div class="lightbox-body">
        <img
          src={attachmentStore.lightbox.src}
          alt={attachmentStore.lightbox.name}
          class="lightbox-img"
        />
      </div>
    </div>
  </div>
{/if}

<style>
  .lightbox-backdrop {
    position: fixed;
    inset: 0;
    z-index: 200;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
    background: color-mix(in srgb, var(--bg) 72%, rgba(0, 0, 0, 0.72));
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
    animation: relay-fade-in 140ms var(--ease-out) both;
  }

  .lightbox-card {
    max-width: min(92vw, 1180px);
    max-height: 88vh;
    display: flex;
    flex-direction: column;
    border-radius: var(--radius-md);
    border: 1px solid var(--border-strong);
    background: var(--surface);
    box-shadow: 0 24px 60px rgba(0, 0, 0, 0.48);
    overflow: hidden;
    animation: relay-modal-in 160ms var(--ease-out) both;
  }

  .lightbox-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 10px 12px;
    border-bottom: 1px solid var(--border);
  }

  .lightbox-meta {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .lightbox-name {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .lightbox-path {
    font-family: var(--font-mono);
    font-size: 10.5px;
    color: var(--muted);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .lightbox-close {
    width: 26px;
    height: 26px;
    border-radius: 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 17px;
    color: var(--muted);
    flex-shrink: 0;
    transition: background var(--transition-fast), color var(--transition-fast);
  }

  .lightbox-close:hover {
    background: var(--surface-hover);
    color: var(--text);
  }

  .lightbox-body {
    padding: 12px;
    overflow: auto;
    display: flex;
    align-items: center;
    justify-content: center;
    background: color-mix(in srgb, var(--bg) 82%, transparent);
  }

  .lightbox-img {
    display: block;
    max-width: 100%;
    max-height: calc(88vh - 82px);
    object-fit: contain;
    border-radius: 6px;
  }
</style>
