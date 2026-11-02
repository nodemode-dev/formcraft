import type { RenderSurface } from './types';

export type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface Raster {
  readonly width: number;
  readonly height: number;
  readonly ctx: Ctx2D;
  readonly canvas: CanvasImageSource;
}

interface CanvasLike {
  width: number;
  height: number;
  getContext(kind: '2d'): Ctx2D | null;
}

export function newRaster(width: number, height: number): Raster | null {
  const w = Math.max(1, Math.ceil(width));
  const h = Math.max(1, Math.ceil(height));
  const g = globalThis as unknown as {
    OffscreenCanvas?: new (w: number, h: number) => CanvasLike;
    document?: { createElement(tag: string): CanvasLike };
  };
  let canvas: CanvasLike | null = null;
  try {
    if (typeof g.OffscreenCanvas === 'function') canvas = new g.OffscreenCanvas(w, h);
    else if (g.document) {
      canvas = g.document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
    }
  } catch {
    canvas = null;
  }
  const ctx = canvas ? canvas.getContext('2d') : null;
  if (!canvas || !ctx) return null;
  return { width: w, height: h, ctx, canvas: canvas as unknown as CanvasImageSource };
}

export function rasterOrScratch(width: number, height: number, host: RenderSurface): { raster: Raster; cacheable: boolean } {
  const own = newRaster(width, height);
  if (own) return { raster: own, cacheable: true };
  const s = host.scratch(Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height)));
  s.ctx.setTransform(1, 0, 0, 1, 0, 0);
  s.ctx.clearRect(0, 0, s.width, s.height);
  return { raster: { width: s.width, height: s.height, ctx: s.ctx, canvas: s.ctx.canvas }, cacheable: false };
}

export class Lru<V> {
  private map = new Map<string, V>();
  constructor(private readonly cap: number) {}
  get(key: string): V | undefined {
    const v = this.map.get(key);
    if (v !== undefined) {
      this.map.delete(key);
      this.map.set(key, v);
    }
    return v;
  }
  set(key: string, value: V): void {
    this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.cap) {
      const first = this.map.keys().next().value as string;
      this.map.delete(first);
    }
  }
  clear(): void {
    this.map.clear();
  }
}

export function clearSurface(s: { ctx: Ctx2D; width: number; height: number }): void {
  const c = s.ctx;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalAlpha = 1;
  c.globalCompositeOperation = 'source-over';
  c.filter = 'none';
  c.clearRect(0, 0, s.width, s.height);
}
