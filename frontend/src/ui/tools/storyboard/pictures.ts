import { Emitter } from '../../../engine/emitter';
import { mediaFileUrl, mediaThumbUrl } from '../../../io/api';
import type { Shot } from './model';

export class Pictures {
  private readonly local = new Map<string, string>();
  private readonly emitter = new Emitter<{ change: [shotId: string] }>();

  on(fn: (shotId: string) => void): () => void {
    return this.emitter.on('change', fn);
  }

  hold(shotId: string, blob: Blob): void {
    const previous = this.local.get(shotId);
    this.local.set(shotId, URL.createObjectURL(blob));
    this.emitter.emit('change', shotId);
    if (previous) URL.revokeObjectURL(previous);
  }

  release(shotId: string): void {
    const previous = this.local.get(shotId);
    if (!previous) return;
    this.local.delete(shotId);
    this.emitter.emit('change', shotId);
    window.setTimeout(() => URL.revokeObjectURL(previous), 2000);
  }

  holds(shotId: string): boolean {
    return this.local.has(shotId);
  }

  thumb(shot: Shot, width: number): string | null {
    return this.local.get(shot.id) ?? (shot.image ? mediaThumbUrl(shot.image, width) : null);
  }

  full(shot: Shot): string | null {
    return this.local.get(shot.id) ?? (shot.image ? mediaFileUrl(shot.image) : null);
  }
}
