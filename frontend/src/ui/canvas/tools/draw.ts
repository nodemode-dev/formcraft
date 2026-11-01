import { constrainSquare, normaliseRect, type Point } from '../../../engine/canvas/geometry';
import type { CanvasStore } from '../../../engine/canvas/store';
import { newLineNode, newShapeNode } from '../../../engine/canvas/nodes';
import type { LineNode, MaskStroke, ShapeKind } from '../../../engine/canvas/types';
import type { CanvasStage } from '../stage/stage';
import type { Drag } from './drag';
import type { ToolState } from './state';

const MIN_SHAPE = 2;

export interface ShapePreview {
  kind: ShapeKind;
  a: Point;
  b: Point;
}

export class DrawController {
  shape: ShapePreview | null = null;

  constructor(
    private readonly store: CanvasStore,
    private readonly stage: CanvasStage,
    private readonly tools: ToolState,
  ) {}

  stroke(kind: 'brush' | 'eraser' | 'mask', start: Point): Drag {
    const points: number[] = [start.x, start.y];
    const size = kind === 'brush' ? this.tools.brushSize : kind === 'eraser' ? this.tools.eraserSize : this.tools.maskSize;
    const mode = this.tools.maskMode;
    const colour = this.tools.brushColour;
    const opacity = this.tools.brushOpacity;
    const line: LineNode | null =
      kind === 'mask' ? null : { ...newLineNode(points, { colour: kind === 'eraser' ? '#000000' : colour, size, opacity: kind === 'eraser' ? 1 : opacity, erase: kind === 'eraser' }) };
    if (line) line.points = points;
    const mask: MaskStroke | null = kind === 'mask' ? { id: 'preview', points, size, mode } : null;
    let dead = false;
    const show = (): void => this.stage.setPreview({ node: line, mask });
    this.stage.setGesture(true);
    const add = (e: PointerEvent): void => {
      const events = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      const list = events.length ? events : [e];
      const minStep = 1 / this.stage.zoom;
      let changed = false;
      for (const ev of list) {
        const p = this.stage.clientToCanvas(ev.clientX, ev.clientY);
        const lx = points[points.length - 2];
        const ly = points[points.length - 1];
        if (Math.hypot(p.x - lx, p.y - ly) < minStep) continue;
        points.push(p.x, p.y);
        changed = true;
      }
      if (changed) show();
    };
    const end = (): void => {
      this.stage.setPreview(null);
      this.stage.setGesture(false);
    };
    return {
      move: (e) => {
        if (!dead) add(e);
      },
      up: (e) => {
        if (dead) return;
        dead = true;
        add(e);
        end();
        if (points.length < 4) return;
        if (kind === 'mask') this.store.addMaskStroke({ points: [...points], size, mode });
        else if (line) this.store.addNode({ ...line, points: [...points] });
      },
      cancel: () => {
        dead = true;
        end();
      },
    };
  }

  shapeDrag(start: Point): Drag {
    const kind = this.tools.shape;
    const size = this.store.size;
    const clamp = (p: Point): Point => ({ x: Math.min(size.width, Math.max(0, p.x)), y: Math.min(size.height, Math.max(0, p.y)) });
    let end = start;
    let dead = false;
    const endOf = (p: Point, shift: boolean): Point => {
      const c = clamp(p);
      if (!shift) return c;
      const dx = c.x - start.x;
      const dy = c.y - start.y;
      const roomX = dx < 0 ? start.x : size.width - start.x;
      const roomY = dy < 0 ? start.y : size.height - start.y;
      const m = Math.min(Math.max(Math.abs(dx), Math.abs(dy)), roomX, roomY);
      const sq = constrainSquare(start, { x: start.x + (dx < 0 ? -1 : 1), y: start.y + (dy < 0 ? -1 : 1) });
      return { x: start.x + (sq.x - start.x) * m, y: start.y + (sq.y - start.y) * m };
    };
    this.stage.setGesture(true);
    const done = (): void => {
      this.shape = null;
      this.stage.invalidate();
      this.stage.setGesture(false);
    };
    return {
      move: (e) => {
        if (dead) return;
        end = endOf(this.stage.clientToCanvas(e.clientX, e.clientY), e.shiftKey);
        this.shape = { kind, a: start, b: end };
        this.stage.invalidate();
      },
      up: (e) => {
        if (dead) return;
        dead = true;
        end = endOf(this.stage.clientToCanvas(e.clientX, e.clientY), e.shiftKey);
        done();
        const r = normaliseRect(start, end);
        if (r.width < MIN_SHAPE || r.height < MIN_SHAPE) return;
        this.store.addNode(newShapeNode(kind, r, this.tools.shapeColour), true);
        this.tools.setTool('select');
      },
      cancel: () => {
        dead = true;
        done();
      },
    };
  }

  paintClipped(g: CanvasRenderingContext2D, zoom: number): void {
    const s = this.shape;
    if (!s) return;
    const r = normaliseRect(s.a, s.b);
    g.strokeStyle = this.stage.palette().accent;
    g.lineWidth = 1 / zoom;
    g.setLineDash([4 / zoom, 4 / zoom]);
    g.beginPath();
    if (s.kind === 'circle') g.ellipse(r.x + r.width / 2, r.y + r.height / 2, r.width / 2, r.height / 2, 0, 0, Math.PI * 2);
    else if (s.kind === 'triangle') {
      g.moveTo(r.x + r.width / 2, r.y);
      g.lineTo(r.x + r.width, r.y + r.height);
      g.lineTo(r.x, r.y + r.height);
      g.closePath();
    } else g.rect(r.x, r.y, r.width, r.height);
    g.stroke();
  }
}
