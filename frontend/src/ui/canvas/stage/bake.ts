import type { CanvasStore } from '../../../engine/canvas/store';
import { composeNodes, drawMaskStrokes, drawOutpaint, fontsReady, mediaIds } from './render';
import type { ImageCache } from './images';

export const BAKE_DELAY_MS = 300;
export const HONOUR_BACKGROUND_ON_BLANK = true;

export interface BakeOptions {
  maskEdit?: 'white' | 'black';
}

export interface BakeResult {
  composite: Blob;
  mask: Blob | null;
}

interface Flight {
  version: number;
  key: string;
  promise: Promise<BakeResult | null>;
}

interface Done {
  version: number;
  key: string;
  result: BakeResult;
}

function make(width: number, height: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D canvas is not available');
  return { c, g };
}

function release(c: HTMLCanvasElement): void {
  c.width = 0;
  c.height = 0;
}

function blobOf(c: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    c.toBlob((b) => (b ? resolve(b) : reject(new Error('The canvas could not be encoded.'))), 'image/png');
  });
}

export class Baker {
  private version = 0;
  private timer = 0;
  private flight: Flight | null = null;
  private done: Done | null = null;
  private runs = 0;

  constructor(private readonly store: CanvasStore, private readonly images: ImageCache) {
    const bump = (): void => this.invalidate();
    store.on('scene', bump);
    store.on('base', bump);
    store.on('reset', bump);
    images.on(bump);
  }

  get completed(): number {
    return this.runs;
  }

  get pending(): boolean {
    return this.timer !== 0 || this.flight !== null;
  }

  invalidate(): void {
    this.version++;
    this.done = null;
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      if (this.store.base) void this.run('white').catch(() => undefined);
    }, BAKE_DELAY_MS);
  }

  async bake(opts: BakeOptions = {}): Promise<BakeResult> {
    if (!this.store.base) throw new Error('There is no canvas to bake.');
    const edit = opts.maskEdit ?? 'white';
    window.clearTimeout(this.timer);
    this.timer = 0;
    for (let attempt = 0; attempt < 8; attempt++) {
      const key = edit;
      if (this.done && this.done.version === this.version && this.done.key === key) return this.done.result;
      const flight = this.flight && this.flight.version === this.version && this.flight.key === key ? this.flight : this.start(edit);
      const out = await flight.promise;
      if (out && flight.version === this.version) return out;
    }
    throw new Error('The canvas kept changing while it was being prepared.');
  }

  private run(edit: 'white' | 'black'): Promise<BakeResult | null> {
    if (this.done && this.done.version === this.version && this.done.key === edit) return Promise.resolve(this.done.result);
    if (this.flight && this.flight.version === this.version && this.flight.key === edit) return this.flight.promise;
    return this.start(edit).promise;
  }

  private start(edit: 'white' | 'black'): Flight {
    const version = this.version;
    const flight: Flight = { version, key: edit, promise: Promise.resolve(null) };
    flight.promise = this.render(version, edit).then(
      (result) => {
        if (this.flight === flight) this.flight = null;
        if (result && version === this.version) {
          this.done = { version, key: edit, result };
          this.runs++;
          return result;
        }
        return null;
      },
      (err: unknown) => {
        if (this.flight === flight) this.flight = null;
        throw err;
      },
    );
    this.flight = flight;
    return flight;
  }

  private async render(version: number, edit: 'white' | 'black'): Promise<BakeResult | null> {
    const store = this.store;
    const base = store.base;
    if (!base) return null;
    const { width, height } = store.size;
    const content = store.content;
    const extended = store.extended;
    const nodes = store.nodes.slice();
    const strokes = store.mask.slice();
    const fill = store.background;
    const want = mediaIds(nodes);
    if (base.kind === 'media') want.push(base.$media);
    await Promise.all([this.images.ready(want), fontsReady(nodes)]);
    if (version !== this.version) return null;
    const surfaces: HTMLCanvasElement[] = [];
    const area = { width, height };
    try {
      const out = make(width, height);
      surfaces.push(out.c);
      const g = out.g;
      g.imageSmoothingEnabled = true;
      g.imageSmoothingQuality = 'high';
      if (base.kind === 'media') {
        const img = this.images.image(base.$media);
        if (img) g.drawImage(img, content.x, content.y, content.width, content.height);
      } else {
        g.fillStyle = HONOUR_BACKGROUND_ON_BLANK ? fill : '#ffffff';
        g.fillRect(content.x, content.y, content.width, content.height);
      }
      const draw = make(width, height);
      surfaces.push(draw.c);
      composeNodes(g, {
        g: draw.g,
        flush: () => g.drawImage(draw.c, 0, 0),
        clear: () => draw.g.clearRect(0, 0, width, height),
      }, nodes, this.images, null, area);
      release(draw.c);
      const composite = await blobOf(out.c);
      release(out.c);
      let mask: Blob | null = null;
      if (strokes.length || extended) {
        const m = make(width, height);
        surfaces.push(m.c);
        const ink = edit === 'white' ? '#ffffff' : '#000000';
        const paper = edit === 'white' ? '#000000' : '#ffffff';
        m.g.fillStyle = paper;
        m.g.fillRect(0, 0, width, height);
        const strokeLayer = make(width, height);
        surfaces.push(strokeLayer.c);
        if (extended) drawOutpaint(strokeLayer.g, area, content, ink);
        drawMaskStrokes(strokeLayer.g, strokes, ink, area);
        m.g.drawImage(strokeLayer.c, 0, 0);
        release(strokeLayer.c);
        mask = await blobOf(m.c);
        release(m.c);
      }
      if (version !== this.version) return null;
      return { composite, mask };
    } finally {
      for (const c of surfaces) release(c);
    }
  }
}
