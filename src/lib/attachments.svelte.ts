import { readAttachmentDataUrl } from './ipc';
import type { ImageAttachment } from './types';

const IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'webp',
  'gif',
  'bmp',
  'avif',
  'heic',
  'heif',
]);

class AttachmentStore {
  previews = $state<Record<string, string>>({});
  lightbox = $state<{ name: string; path: string; src: string } | null>(null);
  private inFlight = new Set<string>();

  register(att: ImageAttachment): void {
    if (att.data_url && !this.previews[att.path]) {
      this.previews[att.path] = att.data_url;
    }
  }

  getPreview(att: ImageAttachment): string | null {
    if (att.data_url) {
      if (!this.previews[att.path]) {
        this.previews[att.path] = att.data_url;
      }
      return att.data_url;
    }
    const cached = this.previews[att.path];
    if (cached) return cached;
    if (!this.inFlight.has(att.path)) {
      this.inFlight.add(att.path);
      void readAttachmentDataUrl(att.path)
        .then((url) => {
          if (url) this.previews[att.path] = url;
        })
        .catch(() => {
          // Image file may have been removed externally
        })
        .finally(() => {
          this.inFlight.delete(att.path);
        });
    }
    return null;
  }

  async openLightbox(att: ImageAttachment): Promise<void> {
    let src = this.getPreview(att);
    if (!src) {
      try {
        src = await readAttachmentDataUrl(att.path);
        if (src) this.previews[att.path] = src;
      } catch {
        return;
      }
    }
    if (!src) return;
    this.lightbox = { name: att.name, path: att.path, src };
  }

  closeLightbox(): void {
    this.lightbox = null;
  }
}

export const attachmentStore = new AttachmentStore();

export function isImageFilePath(path: string): boolean {
  const idx = path.lastIndexOf('.');
  if (idx === -1) return false;
  return IMAGE_EXTENSIONS.has(path.slice(idx + 1).toLowerCase());
}

export function formatAttachmentSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function stripAttachmentDataUrls(
  attachments?: ImageAttachment[],
): ImageAttachment[] | undefined {
  if (!attachments || attachments.length === 0) return undefined;
  return attachments.map(({ id, name, path, mime, size_bytes }) => ({
    id,
    name,
    path,
    mime,
    size_bytes,
  }));
}
