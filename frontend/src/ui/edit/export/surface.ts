import type { RenderSurface } from '../../../engine/edit/types';

type Ctx = OffscreenCanvasRenderingContext2D;

class Layer implements RenderSurface {
  constructor(
    readonly canvas: OffscreenCanvas,
    readonly ctx: Ctx,
    private readonly pool: Pool,
  ) {}

  get width(): number {
    return this.canvas.width;
  }

  get height(): number {
    return this.canvas.height;
  }

  scratch(width: number, height: number): RenderSurface {
    return this.pool.take(Math.max(1, Math.round(width)), Math.max(1, Math.round(height)));
  }
}

class Pool {
  private items: Layer[] = [];
  private cursor = 0;

  begin(): void {
    this.cursor = 0;
  }

  take(w: number, h: number): Layer {
    let layer = this.items[this.cursor];
    if (!layer) {
      const canvas = new OffscreenCanvas(w, h);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('The export could not create a drawing surface.');
      layer = new Layer(canvas, ctx, this);
      this.items.push(layer);
    }
    this.cursor++;
    if (layer.canvas.width !== w || layer.canvas.height !== h) {
      layer.canvas.width = w;
      layer.canvas.height = h;
    } else {
      layer.ctx.setTransform(1, 0, 0, 1, 0, 0);
      layer.ctx.clearRect(0, 0, w, h);
    }
    return layer;
  }

  free(): void {
    this.items = [];
    this.cursor = 0;
  }
}

export interface ExportSurface {
  readonly canvas: OffscreenCanvas;
  readonly surface: RenderSurface;
  begin(): void;
  free(): void;
}

export function createExportSurface(width: number, height: number): ExportSurface {
  const pool = new Pool();
  const main = new OffscreenCanvas(width, height);
  const ctx = main.getContext('2d');
  if (!ctx) throw new Error('The export could not create a drawing surface.');
  const surface = new Layer(main, ctx, pool);
  return {
    canvas: main,
    surface,
    begin(): void {
      pool.begin();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
      ctx.clearRect(0, 0, width, height);
    },
    free(): void {
      pool.free();
      main.width = 1;
      main.height = 1;
    },
  };
}
