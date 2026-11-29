import { Emitter } from '../../../engine/emitter';
import type { Point } from '../../../engine/canvas/geometry';
import { newRegionNode } from '../../../engine/canvas/nodes';
import type { CanvasStore } from '../../../engine/canvas/store';
import { FEATHER_MAX } from '../../../engine/canvas/types';
import type { CanvasStage } from '../stage/stage';
import type { Drag } from './drag';

const MIN_DRAG_PX = 3;

export class RegionController {
  points: number[] | null = null;
  inverted = false;
  feather = 0;
  private draft: number[] | null = null;
  private readonly emitter = new Emitter<{ change: [] }>();

  constructor(private readonly store: CanvasStore, private readonly stage: CanvasStage) {
    const drop = (): void => this.clear();
    store.on('base', drop);
    store.on('reset', drop);
  }

  on(fn: () => void): () => void {
    return this.emitter.on('change', fn);
  }

  get active(): boolean {
    return this.points !== null;
  }

  private changed(): void {
    this.stage.invalidate();
    this.emitter.emit('change');
  }

  clear(): void {
    if (!this.points && !this.draft) return;
    this.points = null;
    this.draft = null;
    this.inverted = false;
    this.changed();
  }

  invert(): void {
    if (!this.points) {
      const s = this.store.size;
      this.points = [0, 0, s.width, 0, s.width, s.height, 0, s.height];
      this.inverted = false;
    } else this.inverted = !this.inverted;
    this.changed();
  }

  setFeather(v: number): void {
    const f = Math.min(FEATHER_MAX, Math.max(0, Math.round(Number.isFinite(v) ? v : 0)));
    if (f === this.feather) return;
    this.feather = f;
    this.emitter.emit('change');
  }

  selectAll(): void {
    const s = this.store.size;
    this.points = [0, 0, s.width, 0, s.width, s.height, 0, s.height];
    this.inverted = false;
    this.changed();
  }

  down(kind: 'marquee' | 'lasso', start: Point): Drag {
    const pts: number[] = [start.x, start.y];
    let end = start;
    let began = false;
    let dead = false;
    this.stage.setGesture(true);
    const rect = (a: Point, b: Point): number[] => [a.x, a.y, b.x, a.y, b.x, b.y, a.x, b.y];
    const finish = (): void => {
      this.draft = null;
      this.stage.setGesture(false);
    };
    return {
      move: (e) => {
        if (dead) return;
        const p = this.stage.clientToCanvas(e.clientX, e.clientY);
        if (!began && Math.hypot(p.x - start.x, p.y - start.y) * this.stage.zoom < MIN_DRAG_PX) return;
        began = true;
        if (kind === 'marquee') {
          end = e.shiftKey ? { x: start.x + Math.sign(p.x - start.x) * Math.max(Math.abs(p.x - start.x), Math.abs(p.y - start.y)), y: start.y + Math.sign(p.y - start.y) * Math.max(Math.abs(p.x - start.x), Math.abs(p.y - start.y)) } : p;
          this.draft = rect(start, end);
        } else {
          const lx = pts[pts.length - 2];
          const ly = pts[pts.length - 1];
          if (Math.hypot(p.x - lx, p.y - ly) * this.stage.zoom >= 2) pts.push(p.x, p.y);
          this.draft = pts.slice();
        }
        this.stage.invalidate();
      },
      up: () => {
        if (dead) return;
        dead = true;
        const shape = this.draft;
        finish();
        if (!began || !shape || shape.length < 6) {
          this.clear();
          return;
        }
        this.points = shape;
        this.inverted = false;
        this.changed();
      },
      cancel: () => {
        dead = true;
        finish();
        this.stage.invalidate();
      },
    };
  }

  fill(colour: string): boolean {
    if (!this.points) return false;
    const node = newRegionNode(this.points, { fill: colour, feather: this.feather, invert: this.inverted });
    return !!(node && this.store.addNode({ ...node, name: 'Fill' }));
  }

  erase(): boolean {
    if (!this.points) return false;
    const node = newRegionNode(this.points, { fill: '#000000', feather: this.feather, invert: this.inverted, erase: true });
    return !!(node && this.store.addNode({ ...node, name: 'Clear' }));
  }

  toMask(): boolean {
    if (!this.points) return false;
    return !!this.store.addMaskStroke({ points: this.points.slice(), size: 1, mode: 'add', fill: true, invert: this.inverted, feather: this.feather });
  }

  paintTop(g: CanvasRenderingContext2D): void {
    const pts = this.draft ?? this.points;
    if (!pts || pts.length < 4) return;
    const pal = this.stage.palette();
    g.beginPath();
    for (let i = 0; i + 1 < pts.length; i += 2) {
      const v = this.stage.canvasToView(pts[i], pts[i + 1]);
      if (i === 0) g.moveTo(v.x, v.y);
      else g.lineTo(v.x, v.y);
    }
    g.closePath();
    if (this.inverted && !this.draft) {
      const s = this.store.size;
      const a = this.stage.canvasToView(0, 0);
      const b = this.stage.canvasToView(s.width, s.height);
      g.rect(a.x, a.y, b.x - a.x, b.y - a.y);
    }
    g.lineWidth = 1;
    g.setLineDash([]);
    g.strokeStyle = pal.handle;
    g.stroke();
    g.setLineDash([5, 4]);
    g.strokeStyle = pal.accent;
    g.stroke();
    g.setLineDash([]);
    g.globalAlpha = 0.08;
    g.fillStyle = pal.accent;
    if (!this.draft) g.fill('evenodd');
    g.globalAlpha = 1;
  }
}
