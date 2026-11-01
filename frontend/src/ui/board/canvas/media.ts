import { mediaFileUrl, mediaThumbUrl } from '../../../io/api';

export interface Sprite { img: HTMLImageElement; rank: number }

const STEPS = [256, 512, 1024] as const;
const FILE_RANK = 4096;
const MAX_LOADING = 6;
const UPGRADE_MS = 160;

interface Entry {
  best: Sprite | null;
  loading: boolean;
  failed: boolean;
  tried: Set<number>;
  timer: number;
  video: boolean;
}

export function posterUrl(id: string): string {
  return mediaFileUrl(id).replace(/\/file$/, '/frame?t=0');
}

export function rankFor(screenPx: number): number {
  for (const s of STEPS) if (screenPx <= s) return s;
  return FILE_RANK;
}

function urlFor(id: string, rank: number, video: boolean): string {
  if (video) return rank === FILE_RANK ? posterUrl(id) : mediaThumbUrl(id, rank);
  return rank === FILE_RANK ? mediaFileUrl(id) : mediaThumbUrl(id, rank);
}

export class MediaCache {
  private readonly entries = new Map<string, Entry>();
  private readonly queue: Array<() => void> = [];
  private active = 0;
  private disposed = false;

  constructor(private readonly onChange: () => void) {}

  get(id: string, video: boolean, screenPx: number): Sprite | 'failed' | null {
    let e = this.entries.get(id);
    if (!e) {
      e = { best: null, loading: false, failed: false, tried: new Set(), timer: 0, video };
      this.entries.set(id, e);
    }
    const want = video ? FILE_RANK : rankFor(screenPx);
    if (!e.failed && !e.loading && !e.tried.has(want)) {
      if (!e.best) this.load(id, e, want);
      else if (want > e.best.rank && !e.timer) {
        const entry = e;
        e.timer = window.setTimeout(() => {
          entry.timer = 0;
          if (!this.disposed && this.entries.get(id) === entry && !entry.loading) this.load(id, entry, want);
        }, UPGRADE_MS);
      }
    }
    if (!e.best) return e.failed ? 'failed' : null;
    return e.best;
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  prune(keep: ReadonlySet<string>): void {
    for (const [id, e] of Array.from(this.entries)) {
      if (keep.has(id)) continue;
      window.clearTimeout(e.timer);
      this.entries.delete(id);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const e of this.entries.values()) window.clearTimeout(e.timer);
    this.entries.clear();
    this.queue.length = 0;
  }

  private load(id: string, e: Entry, rank: number): void {
    e.loading = true;
    e.tried.add(rank);
    this.queue.push(() => this.start(id, e, rank));
    this.pump();
  }

  private pump(): void {
    while (this.active < MAX_LOADING && this.queue.length) {
      this.active++;
      this.queue.shift()?.();
    }
  }

  private start(id: string, e: Entry, rank: number): void {
    const img = new Image();
    img.decoding = 'async';
    const settle = (): boolean => {
      this.active--;
      e.loading = false;
      this.pump();
      return !this.disposed && this.entries.get(id) === e;
    };
    img.onload = () => {
      if (!settle()) return;
      if (!e.best || rank >= e.best.rank) e.best = { img, rank };
      this.onChange();
    };
    img.onerror = () => {
      if (!settle()) return;
      if (e.video && rank === FILE_RANK && !e.tried.has(512)) {
        this.load(id, e, 512);
        return;
      }
      if (!e.best) e.failed = true;
      this.onChange();
    };
    img.src = urlFor(id, rank, e.video);
  }
}
