import type { CanvasSink, Input, WrappedCanvas } from 'mediabunny';
import { fpsValue } from '../../../engine/edit/time';
import { TICKS_PER_SECOND, type FrameSource, type MediaResolver, type Rational, type Tick } from '../../../engine/edit/types';
import { mediaFileUrl } from '../../../io/api';
import { stickerSource } from './sticker-source';

type MB = typeof import('mediabunny');

let mbLoad: Promise<MB> | null = null;
function loadMb(): Promise<MB> {
  if (!mbLoad) {
    mbLoad = import('mediabunny').catch((err) => {
      mbLoad = null;
      throw err;
    });
  }
  return mbLoad;
}

const EPS = 1e-6;
const SEEK_GAP_SEC = 2;
const KEEP_BEHIND = 2;
const KEEP_AHEAD = 2;
const POOL = 8;
export const PREVIEW_IMAGE_MAX = 2048;

export interface MediaOptions {
  fps: () => Rational;
  onFrame: () => void;
  fullImages?: boolean;
}

export interface PreviewMedia extends MediaResolver {
  frameAsync(mediaId: string, sourceTick: Tick): Promise<FrameSource>;
  imageAsync(mediaId: string): Promise<FrameSource>;
  audioBuffer(mediaId: string): Promise<AudioBuffer | null>;
  missing(mediaId: string): boolean;
  release(keep: ReadonlySet<string>): void;
  dispose(): void;
}

interface Held {
  ts: number;
  end: number;
  canvas: CanvasImageSource;
}

class VideoEntry {
  state: 'loading' | 'ready' | 'failed' = 'loading';
  private input: Input | null = null;
  private sink: CanvasSink | null = null;
  private held: Held[] = [];
  private gen = 0;
  private want = 0;
  private wantSet = false;
  private running = false;
  private ended = false;
  private trimmed = false;
  private startedFor = 0;
  private pending = false;
  private sleeper: (() => void) | null = null;
  private waiters: Array<() => void> = [];
  private dead = false;

  constructor(
    private readonly id: string,
    private readonly onFrame: () => void,
  ) {
    void this.init();
  }

  private async init(): Promise<void> {
    try {
      const mb = await loadMb();
      if (this.dead) return;
      const url = mediaFileUrl(this.id);
      let input: Input = new mb.Input({ source: new mb.UrlSource(url), formats: mb.ALL_FORMATS });
      let track = await input.getPrimaryVideoTrack().catch(() => null);
      if (!track && !this.dead) {
        input.dispose();
        const res = await fetch(url);
        if (!res.ok) throw new Error(String(res.status));
        input = new mb.Input({ source: new mb.BlobSource(await res.blob()), formats: mb.ALL_FORMATS });
        track = await input.getPrimaryVideoTrack();
      }
      if (this.dead) {
        input.dispose();
        return;
      }
      if (!track || !(await track.canDecode())) {
        input.dispose();
        this.fail();
        return;
      }
      this.input = input;
      this.sink = new mb.CanvasSink(track, { poolSize: POOL });
      this.state = 'ready';
      if (this.wantSet) this.ensure(this.want);
    } catch {
      this.fail();
    }
  }

  private fail(): void {
    this.state = 'failed';
    this.flush();
    this.onFrame();
  }

  private flush(): void {
    const list = this.waiters;
    this.waiters = [];
    for (const fn of list) fn();
  }

  private poke(): void {
    const fn = this.sleeper;
    this.sleeper = null;
    if (fn) fn();
  }

  private find(t: number): Held | null {
    const h = this.held;
    let pick = -1;
    for (let i = 0; i < h.length; i += 1) {
      if (h[i].ts <= t + EPS) pick = i;
      else break;
    }
    if (pick < 0) return null;
    const f = h[pick];
    if (pick < h.length - 1) return f;
    if (t < f.end - EPS || this.ended) return f;
    return null;
  }

  lookup(t: number): CanvasImageSource | null {
    this.want = t;
    this.wantSet = true;
    if (this.state !== 'ready') {
      this.pending = this.state === 'loading';
      return null;
    }
    const hit = this.find(t);
    if (hit) {
      this.pending = false;
      this.poke();
      return hit.canvas;
    }
    this.pending = true;
    this.ensure(t);
    const h = this.held;
    for (let i = h.length - 1; i >= 0; i -= 1) if (h[i].ts <= t + EPS) return h[i].canvas;
    return h.length ? h[0].canvas : null;
  }

  async exact(t: number): Promise<CanvasImageSource | null> {
    for (;;) {
      if (this.dead || this.state === 'failed') return null;
      const got = this.lookup(t);
      if (this.state === 'ready' && this.find(t)) return got;
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
  }

  private ensure(t: number): void {
    if (!this.sink) return;
    const h = this.held;
    const first = h[0];
    const last = h[h.length - 1];
    const restart =
      (!this.running && !this.ended) ||
      (!first && (t < this.startedFor - EPS || t > this.startedFor + SEEK_GAP_SEC)) ||
      (!!first && t < first.ts - EPS && (this.trimmed || t < this.startedFor - EPS)) ||
      (!!last && t > last.end + SEEK_GAP_SEC);
    if (restart) this.start(t);
    else this.poke();
  }

  private start(t: number): void {
    this.gen += 1;
    this.held = [];
    this.ended = false;
    this.trimmed = false;
    this.startedFor = t;
    this.poke();
    void this.run(this.gen, Math.max(0, t));
  }

  private ahead(): boolean {
    let future = 0;
    for (const f of this.held) if (f.ts > this.want + EPS) future += 1;
    return future >= KEEP_AHEAD;
  }

  private async run(gen: number, t: number): Promise<void> {
    const sink = this.sink;
    if (!sink) return;
    this.running = true;
    const it = sink.canvases(t)[Symbol.asyncIterator]();
    try {
      for (;;) {
        while (gen === this.gen && this.ahead()) await new Promise<void>((r) => (this.sleeper = r));
        if (gen !== this.gen) return;
        const r = await it.next();
        if (gen !== this.gen) return;
        if (r.done) {
          this.ended = true;
          this.afterPush();
          return;
        }
        this.push(r.value);
      }
    } catch {
      if (gen === this.gen) this.fail();
    } finally {
      if (gen === this.gen) this.running = false;
      try {
        await it.return?.(undefined);
      } catch {
        void 0;
      }
    }
  }

  private push(c: WrappedCanvas): void {
    const dur = c.duration > 0 ? c.duration : 0;
    this.held.push({ ts: c.timestamp, end: c.timestamp + dur, canvas: c.canvas });
    let answer = -1;
    for (let i = 0; i < this.held.length; i += 1) if (this.held[i].ts <= this.want + EPS) answer = i;
    const drop = answer - KEEP_BEHIND;
    if (drop > 0) {
      this.held.splice(0, drop);
      this.trimmed = true;
    }
    this.afterPush();
  }

  private afterPush(): void {
    if (this.pending && this.find(this.want)) {
      this.pending = false;
      this.onFrame();
    }
    this.flush();
  }

  dispose(): void {
    this.dead = true;
    this.gen += 1;
    this.held = [];
    this.poke();
    this.flush();
    try {
      this.input?.dispose();
    } catch {
      this.input = null;
    }
    this.input = null;
    this.sink = null;
  }
}

type Img = { state: 'loading' | 'ready' | 'failed'; src: ImageBitmap | HTMLImageElement | null; waiters: Array<() => void> };

function bitmapSize(src: ImageBitmap | HTMLImageElement): { w: number; h: number } {
  return src instanceof HTMLImageElement ? { w: src.naturalWidth, h: src.naturalHeight } : { w: src.width, h: src.height };
}

async function decodeImage(blob: Blob, full: boolean): Promise<ImageBitmap | HTMLImageElement> {
  try {
    const big = await createImageBitmap(blob);
    const longest = Math.max(big.width, big.height);
    if (full || longest <= PREVIEW_IMAGE_MAX) return big;
    const k = PREVIEW_IMAGE_MAX / longest;
    const small = await createImageBitmap(big, {
      resizeWidth: Math.max(1, Math.round(big.width * k)),
      resizeHeight: Math.max(1, Math.round(big.height * k)),
      resizeQuality: 'high',
    });
    big.close();
    return small;
  } catch {
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }
}

export function createMediaResolver(opts: MediaOptions): PreviewMedia {
  const videos = new Map<string, VideoEntry>();
  const images = new Map<string, Img>();
  const audio = new Map<string, Promise<AudioBuffer | null>>();
  let decodeCtx: OfflineAudioContext | null = null;
  let disposed = false;

  const video = (id: string): VideoEntry => {
    let v = videos.get(id);
    if (!v) {
      v = new VideoEntry(id, opts.onFrame);
      videos.set(id, v);
    }
    return v;
  };

  const sourceSeconds = (tick: Tick): number => tick / TICKS_PER_SECOND + 0.5 / fpsValue(opts.fps());

  const image = (id: string): Img => {
    let img = images.get(id);
    if (img) return img;
    const rec: Img = { state: 'loading', src: null, waiters: [] };
    images.set(id, rec);
    const settle = (): void => {
      const list = rec.waiters;
      rec.waiters = [];
      for (const fn of list) fn();
    };
    void (async () => {
      try {
        const res = await fetch(mediaFileUrl(id));
        if (!res.ok) throw new Error(String(res.status));
        const src = await decodeImage(await res.blob(), !!opts.fullImages);
        if (disposed || images.get(id) !== rec) {
          if (src instanceof ImageBitmap) src.close();
          return;
        }
        rec.src = src;
        rec.state = 'ready';
      } catch {
        rec.state = 'failed';
      }
      settle();
      if (!disposed) opts.onFrame();
    })();
    img = rec;
    return img;
  };

  return {
    videoFrame(mediaId, sourceTick) {
      if (disposed) return null;
      return video(mediaId).lookup(sourceSeconds(sourceTick));
    },
    image(mediaId) {
      if (disposed) return null;
      const rec = image(mediaId);
      return rec.state === 'ready' ? rec.src : null;
    },
    sticker(key) {
      return stickerSource(key);
    },
    frameAsync(mediaId, sourceTick) {
      if (disposed) return Promise.resolve(null);
      return video(mediaId).exact(sourceSeconds(sourceTick));
    },
    async imageAsync(mediaId) {
      if (disposed) return null;
      const rec = image(mediaId);
      if (rec.state === 'loading') await new Promise<void>((resolve) => rec.waiters.push(resolve));
      return rec.state === 'ready' ? rec.src : null;
    },
    audioBuffer(mediaId) {
      let p = audio.get(mediaId);
      if (!p) {
        p = (async () => {
          try {
            const res = await fetch(mediaFileUrl(mediaId));
            if (!res.ok) return null;
            decodeCtx ??= new OfflineAudioContext(2, 1, 48000);
            return await decodeCtx.decodeAudioData(await res.arrayBuffer());
          } catch {
            return null;
          }
        })();
        audio.set(mediaId, p);
      }
      return p;
    },
    missing(mediaId) {
      return videos.get(mediaId)?.state === 'failed' || images.get(mediaId)?.state === 'failed';
    },
    release(keep) {
      for (const [id, v] of videos) {
        if (keep.has(id)) continue;
        v.dispose();
        videos.delete(id);
      }
      for (const [id, img] of images) {
        if (keep.has(id)) continue;
        if (img.src instanceof ImageBitmap) img.src.close();
        images.delete(id);
      }
      for (const id of Array.from(audio.keys())) if (!keep.has(id)) audio.delete(id);
    },
    dispose() {
      disposed = true;
      for (const v of videos.values()) v.dispose();
      videos.clear();
      for (const img of images.values()) if (img.src instanceof ImageBitmap) img.src.close();
      images.clear();
      audio.clear();
    },
  };
}

export { bitmapSize };
