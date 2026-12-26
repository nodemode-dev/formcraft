import { Emitter } from '../../../engine/emitter';
import type { Point } from '../../../engine/canvas/geometry';
import type { CanvasStore } from '../../../engine/canvas/store';
import type { CanvasRect } from '../../../engine/canvas/types';
import { pickNear } from '../../finger';
import type { CanvasStage } from '../stage/stage';
import type { Drag } from './drag';

export type CropHandle = 'tl' | 't' | 'tr' | 'r' | 'br' | 'b' | 'bl' | 'l' | 'move';

export const CROP_ASPECTS: ReadonlyArray<{ id: string; label: string; ratio: number | null | 'original' }> = [
  { id: 'free', label: 'Free', ratio: null },
  { id: 'original', label: 'Original', ratio: 'original' },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '3:2', label: '3:2', ratio: 3 / 2 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '3:4', label: '3:4', ratio: 3 / 4 },
  { id: '2:3', label: '2:3', ratio: 2 / 3 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
];

const DIRS: Record<Exclude<CropHandle, 'move'>, readonly [number, number]> = {
  tl: [-1, -1], t: [0, -1], tr: [1, -1], r: [1, 0], br: [1, 1], b: [0, 1], bl: [-1, 1], l: [-1, 0],
};
const HIT_PX = 9;
const MIN = 8;
const MAX = 16384;

export class CropController {
  rect: CanvasRect | null = null;
  aspect = 'free';
  private readonly emitter = new Emitter<{ change: [] }>();

  constructor(private readonly store: CanvasStore, private readonly stage: CanvasStage) {
    store.on('base', () => this.reset());
    store.on('reset', () => this.reset());
  }

  on(fn: () => void): () => void {
    return this.emitter.on('change', fn);
  }

  private changed(): void {
    this.stage.invalidate();
    this.emitter.emit('change');
  }

  reset(): void {
    const s = this.store.size;
    this.rect = { x: 0, y: 0, width: s.width, height: s.height };
    this.aspect = 'free';
    this.changed();
  }

  private ratio(): number | null {
    const a = CROP_ASPECTS.find((x) => x.id === this.aspect)?.ratio ?? null;
    if (a === 'original') {
      const c = this.store.content;
      return c.width / Math.max(1, c.height);
    }
    return a;
  }

  setAspect(id: string): void {
    if (!CROP_ASPECTS.some((a) => a.id === id)) return;
    this.aspect = id;
    const r = this.ratio();
    if (r && this.rect) {
      const cx = this.rect.x + this.rect.width / 2;
      const cy = this.rect.y + this.rect.height / 2;
      let w = this.rect.width;
      let h = w / r;
      if (h > this.rect.height) {
        h = this.rect.height;
        w = h * r;
      }
      this.rect = this.round({ x: cx - w / 2, y: cy - h / 2, width: w, height: h });
    }
    this.changed();
  }

  setSize(width: number, height: number): void {
    if (!this.rect) this.reset();
    const r = this.rect!;
    const w = Math.min(MAX, Math.max(MIN, Math.round(width) || r.width));
    const h = Math.min(MAX, Math.max(MIN, Math.round(height) || r.height));
    const cx = r.x + r.width / 2;
    const cy = r.y + r.height / 2;
    this.rect = this.round({ x: cx - w / 2, y: cy - h / 2, width: w, height: h });
    this.changed();
  }

  apply(): boolean {
    const r = this.rect;
    if (!r) return false;
    const s = this.store.size;
    const grows = r.x < 0 || r.y < 0 || r.x + r.width > s.width || r.y + r.height > s.height;
    const ok = this.store.setFrame(r, grows ? 'Extend canvas' : 'Crop');
    this.reset();
    return ok;
  }

  private round(r: CanvasRect): CanvasRect {
    return { x: Math.round(r.x), y: Math.round(r.y), width: Math.max(MIN, Math.round(r.width)), height: Math.max(MIN, Math.round(r.height)) };
  }

  private handlePoint(h: Exclude<CropHandle, 'move'>, r: CanvasRect): Point {
    const [sx, sy] = DIRS[h];
    return { x: r.x + ((sx + 1) / 2) * r.width, y: r.y + ((sy + 1) / 2) * r.height };
  }

  hit(p: Point): CropHandle | null {
    const r = this.rect;
    if (!r) return null;
    const far = (q: Point): number => Math.hypot(q.x - p.x, q.y - p.y) * this.stage.zoom;
    const near = pickNear(Object.keys(DIRS) as Array<Exclude<CropHandle, 'move'>>, (h) => far(this.handlePoint(h, r)), HIT_PX, far({ x: r.x + r.width / 2, y: r.y + r.height / 2 }));
    if (near) return near;
    return p.x >= r.x && p.x <= r.x + r.width && p.y >= r.y && p.y <= r.y + r.height ? 'move' : null;
  }

  cursor(p: Point): string {
    const h = this.hit(p);
    if (!h) return 'crosshair';
    if (h === 'move') return 'move';
    return h === 't' || h === 'b' ? 'ns-resize' : h === 'l' || h === 'r' ? 'ew-resize' : h === 'tl' || h === 'br' ? 'nwse-resize' : 'nesw-resize';
  }

  down(p: Point): Drag {
    if (!this.rect) this.reset();
    const start = { ...this.rect! };
    const h = this.hit(p);
    let dead = false;
    this.stage.setGesture(true);
    const done = (): void => this.stage.setGesture(false);
    return {
      move: (e) => {
        if (dead) return;
        const q = this.stage.clientToCanvas(e.clientX, e.clientY);
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        if (h === 'move') this.rect = this.round({ ...start, x: start.x + dx, y: start.y + dy });
        else if (h) this.rect = this.resize(start, h, q, e.altKey, e.shiftKey);
        else this.rect = this.resize({ x: p.x, y: p.y, width: 0, height: 0 }, 'br', q, e.altKey, e.shiftKey);
        this.changed();
      },
      up: () => {
        dead = true;
        done();
      },
      cancel: () => {
        dead = true;
        this.rect = start;
        done();
        this.changed();
      },
    };
  }

  private resize(r: CanvasRect, h: Exclude<CropHandle, 'move'>, q: Point, centre: boolean, square: boolean): CanvasRect {
    const [sx, sy] = DIRS[h];
    let x0 = r.x;
    let y0 = r.y;
    let x1 = r.x + r.width;
    let y1 = r.y + r.height;
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    if (sx < 0) x0 = q.x;
    if (sx > 0) x1 = q.x;
    if (sy < 0) y0 = q.y;
    if (sy > 0) y1 = q.y;
    if (centre) {
      if (sx) {
        const half = Math.abs(q.x - cx);
        x0 = cx - half;
        x1 = cx + half;
      }
      if (sy) {
        const half = Math.abs(q.y - cy);
        y0 = cy - half;
        y1 = cy + half;
      }
    }
    let w = Math.max(MIN, Math.abs(x1 - x0));
    let hh = Math.max(MIN, Math.abs(y1 - y0));
    const ratio = this.ratio() ?? (square ? 1 : null);
    if (ratio) {
      if (sx && sy) {
        if (w / hh > ratio) hh = w / ratio;
        else w = hh * ratio;
      } else if (sx) hh = w / ratio;
      else w = hh * ratio;
    }
    const left = centre ? cx - w / 2 : sx < 0 ? Math.min(x1, r.x + r.width) - w : sx > 0 ? r.x : cx - w / 2;
    const top = centre ? cy - hh / 2 : sy < 0 ? Math.min(y1, r.y + r.height) - hh : sy > 0 ? r.y : cy - hh / 2;
    return this.round({ x: left, y: top, width: Math.min(MAX, w), height: Math.min(MAX, hh) });
  }

  paintTop(g: CanvasRenderingContext2D): void {
    const r = this.rect;
    if (!r) return;
    const pal = this.stage.palette();
    const s = this.store.size;
    const a = this.stage.canvasToView(r.x, r.y);
    const b = this.stage.canvasToView(r.x + r.width, r.y + r.height);
    const ca = this.stage.canvasToView(0, 0);
    const cb = this.stage.canvasToView(s.width, s.height);
    const shade = new Path2D();
    shade.rect(Math.min(a.x, ca.x) - 4000, Math.min(a.y, ca.y) - 4000, 8000 + Math.max(b.x, cb.x), 8000 + Math.max(b.y, cb.y));
    shade.rect(a.x, a.y, b.x - a.x, b.y - a.y);
    g.fillStyle = pal.scrim;
    g.fill(shade, 'evenodd');
    g.strokeStyle = pal.handle;
    g.lineWidth = 1;
    g.strokeRect(a.x + 0.5, a.y + 0.5, b.x - a.x, b.y - a.y);
    g.setLineDash([2, 4]);
    g.strokeStyle = pal.guide;
    for (let i = 1; i < 3; i++) {
      const x = a.x + ((b.x - a.x) * i) / 3;
      const y = a.y + ((b.y - a.y) * i) / 3;
      g.beginPath();
      g.moveTo(x, a.y);
      g.lineTo(x, b.y);
      g.moveTo(a.x, y);
      g.lineTo(b.x, y);
      g.stroke();
    }
    g.setLineDash([]);
    g.fillStyle = pal.handle;
    g.strokeStyle = pal.accent;
    for (const h of Object.keys(DIRS) as Array<Exclude<CropHandle, 'move'>>) {
      const q = this.handlePoint(h, r);
      const v = this.stage.canvasToView(q.x, q.y);
      g.beginPath();
      g.rect(v.x - 4, v.y - 4, 8, 8);
      g.fill();
      g.stroke();
    }
  }
}
