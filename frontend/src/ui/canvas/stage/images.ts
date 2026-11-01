import { Emitter } from '../../../engine/emitter';
import { mediaFileUrl } from '../../../io/api';
import type { ImageLookup } from './render';

type Entry = { state: 'loading' | 'ready' | 'failed'; img: HTMLImageElement; done: Promise<void> };

export class ImageCache implements ImageLookup {
  private readonly entries = new Map<string, Entry>();
  private readonly emitter = new Emitter<{ load: [media: string] }>();

  on(fn: (media: string) => void): () => void {
    return this.emitter.on('load', fn);
  }

  private begin(media: string): Entry {
    const img = new Image();
    img.decoding = 'async';
    const entry: Entry = { state: 'loading', img, done: Promise.resolve() };
    entry.done = new Promise<void>((resolve) => {
      img.onload = () => {
        entry.state = 'ready';
        resolve();
        this.emitter.emit('load', media);
      };
      img.onerror = () => {
        entry.state = 'failed';
        resolve();
        this.emitter.emit('load', media);
      };
    });
    img.src = mediaFileUrl(media);
    this.entries.set(media, entry);
    return entry;
  }

  image(media: string): CanvasImageSource | null {
    const e = this.entries.get(media) ?? this.begin(media);
    return e.state === 'ready' ? e.img : null;
  }

  size(media: string): { width: number; height: number } | null {
    const e = this.entries.get(media);
    return e && e.state === 'ready' ? { width: e.img.naturalWidth, height: e.img.naturalHeight } : null;
  }

  async ready(ids: Iterable<string>): Promise<void> {
    const waits: Promise<void>[] = [];
    for (const id of ids) waits.push((this.entries.get(id) ?? this.begin(id)).done);
    await Promise.all(waits);
  }

  failed(media: string): boolean {
    return this.entries.get(media)?.state === 'failed';
  }

  retain(keep: ReadonlySet<string>): void {
    for (const [id, e] of this.entries) {
      if (keep.has(id) || e.state === 'loading') continue;
      e.img.onload = null;
      e.img.onerror = null;
      e.img.removeAttribute('src');
      this.entries.delete(id);
    }
  }
}
