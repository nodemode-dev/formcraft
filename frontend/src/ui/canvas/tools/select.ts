import { hitTest, insideCanvas, normaliseRect, type Point } from '../../../engine/canvas/geometry';
import type { CanvasStore, TransformPatch } from '../../../engine/canvas/store';
import type { CanvasNode } from '../../../engine/canvas/types';
import type { CanvasStage } from '../stage/stage';
import type { Override } from '../stage/render';
import type { Drag } from './drag';
import { cursorFor, fromFrame, frameOf, hitHandle, insideFrame, moveGesture, rotateGesture, scaleGesture, visibleHandles, handlePoint, framePoints, type Frame, type Gesture, type HandleId } from './transform';

const HIT_TOLERANCE_PX = 4;
const DRAG_THRESHOLD_PX = 3;

export class SelectController {
  gestureFrame: Frame | null = null;
  marquee: { a: Point; b: Point } | null = null;
  hover: HandleId | null = null;

  constructor(private readonly store: CanvasStore, private readonly stage: CanvasStage) {}

  selectedFrame(): Frame | null {
    return this.gestureFrame ?? frameOf(this.store.selectedNodes());
  }

  anyLocked(): boolean {
    return this.store.selectedNodes().some((n) => n.locked);
  }

  handleAt(p: Point): HandleId | null {
    const frame = this.selectedFrame();
    return frame && !this.anyLocked() ? hitHandle(frame, p, this.stage.zoom) : null;
  }

  hoverCursor(p: Point): string {
    const frame = this.selectedFrame();
    if (frame && !this.anyLocked()) {
      const h = hitHandle(frame, p, this.stage.zoom);
      if (h) return cursorFor(h, frame.angle);
    }
    const size = this.store.size;
    if (!insideCanvas(p, size.width, size.height)) return 'grab';
    const node = hitTest(this.store.nodes, p.x, p.y, HIT_TOLERANCE_PX / this.stage.zoom);
    return node && !node.locked ? 'move' : 'default';
  }

  down(e: PointerEvent, p: Point): Drag | 'pan' {
    const zoom = this.stage.zoom;
    const frame = this.selectedFrame();
    if (frame && !this.anyLocked()) {
      const h = hitHandle(frame, p, zoom);
      if (h) return this.transform(frame, h, p);
    }
    const size = this.store.size;
    if (!insideCanvas(p, size.width, size.height)) return 'pan';
    const additive = e.ctrlKey || e.metaKey || e.shiftKey;
    const hit = hitTest(this.store.nodes, p.x, p.y, HIT_TOLERANCE_PX / zoom);
    if (hit) {
      const members = e.altKey ? [hit.id] : this.store.groupMembers(hit.id);
      if (additive) {
        const was = this.store.isSelected(hit.id);
        if (was) this.store.select(this.store.selected.filter((id) => !members.includes(id)));
        else this.store.addToSelection(members);
        if (was) return this.idle();
      } else if (!this.store.isSelected(hit.id)) {
        this.store.select(members);
      }
      return this.move(p, additive ? null : hit.id);
    }
    if (this.store.selected.length > 1 && frame && insideFrame(frame, p)) return this.move(p, null);
    return this.marqueeDrag(p, additive);
  }

  private idle(): Drag {
    return { move: () => undefined, up: () => undefined, cancel: () => undefined };
  }

  private commit(over: Map<string, Override>, label: string): void {
    const patches: TransformPatch[] = [];
    for (const [id, o] of over) patches.push({ id, ...o });
    if (patches.length) this.store.transformNodes(patches, label);
  }

  private clear(): void {
    this.gestureFrame = null;
    this.stage.setOverrides(null);
    this.stage.setGesture(false);
  }

  private live(g: Gesture): void {
    this.gestureFrame = g.frame;
    this.stage.setOverrides(g.overrides);
  }

  private move(start: Point, collapseTo: string | null): Drag {
    const nodes = this.store.selectedNodes();
    const movable = nodes.filter((n) => !n.locked);
    const frame = frameOf(nodes);
    const zoom = this.stage.zoom;
    let moved = false;
    let last: Gesture | null = null;
    let dead = false;
    return {
      move: (ev) => {
        if (dead || !frame || !movable.length) return;
        const p = this.stage.clientToCanvas(ev.clientX, ev.clientY);
        const dx = p.x - start.x;
        const dy = p.y - start.y;
        if (!moved && Math.hypot(dx, dy) * zoom < DRAG_THRESHOLD_PX) return;
        if (!moved) {
          moved = true;
          this.stage.setGesture(true);
        }
        last = moveGesture(movable, frame, dx, dy);
        this.live(last);
      },
      up: () => {
        if (dead) return;
        dead = true;
        if (moved && last) {
          this.commit(last.overrides, 'Move');
          this.clear();
          return;
        }
        if (collapseTo && this.store.selected.length > 1) this.store.select(this.store.groupMembers(collapseTo));
      },
      cancel: () => {
        dead = true;
        if (moved) this.clear();
      },
    };
  }

  private transform(frame: Frame, handle: HandleId, start: Point): Drag {
    const nodes = this.store.selectedNodes();
    const single = nodes.length === 1 ? nodes[0] : null;
    const free = single?.kind === 'shape';
    let last: Gesture | null = null;
    let dead = false;
    this.stage.setGesture(true);
    return {
      move: (ev) => {
        if (dead) return;
        const p = this.stage.clientToCanvas(ev.clientX, ev.clientY);
        if (handle === 'rot') last = rotateGesture(nodes, frame, start, p, ev.shiftKey);
        else {
          const lock = free ? false : single ? !ev.shiftKey : true;
          last = scaleGesture(nodes, frame, handle, p, lock, ev.altKey);
        }
        this.live(last);
      },
      up: () => {
        if (dead) return;
        dead = true;
        if (last) this.commit(last.overrides, handle === 'rot' ? 'Rotate' : 'Resize');
        this.clear();
      },
      cancel: () => {
        dead = true;
        this.clear();
      },
    };
  }

  private marqueeDrag(start: Point, additive: boolean): Drag {
    const size = this.store.size;
    const clampPt = (p: Point): Point => ({ x: Math.min(size.width, Math.max(0, p.x)), y: Math.min(size.height, Math.max(0, p.y)) });
    let began = false;
    let end = start;
    let dead = false;
    const finish = (): void => {
      this.marquee = null;
      this.stage.invalidate();
    };
    return {
      move: (ev) => {
        if (dead) return;
        const p = this.stage.clientToCanvas(ev.clientX, ev.clientY);
        end = clampPt(p);
        if (!began && Math.hypot(p.x - start.x, p.y - start.y) * this.stage.zoom < DRAG_THRESHOLD_PX) return;
        began = true;
        this.marquee = { a: start, b: end };
        this.stage.invalidate();
      },
      up: () => {
        if (dead) return;
        dead = true;
        const was = began;
        finish();
        if (!was) {
          if (!additive) this.store.clearSelection();
          return;
        }
        this.store.selectInRect(normaliseRect(start, end), additive);
      },
      cancel: () => {
        dead = true;
        finish();
      },
    };
  }

  paintTop(g: CanvasRenderingContext2D): void {
    const pal = this.stage.palette();
    if (this.marquee) {
      const a = this.stage.canvasToView(this.marquee.a.x, this.marquee.a.y);
      const b = this.stage.canvasToView(this.marquee.b.x, this.marquee.b.y);
      const x = Math.min(a.x, b.x);
      const y = Math.min(a.y, b.y);
      const w = Math.abs(a.x - b.x);
      const h = Math.abs(a.y - b.y);
      g.fillStyle = pal.accent;
      g.globalAlpha = 0.16;
      g.fillRect(x, y, w, h);
      g.globalAlpha = 1;
      g.strokeStyle = pal.accent;
      g.lineWidth = 1;
      g.strokeRect(x + 0.5, y + 0.5, w, h);
    }
    const nodes = this.stage.gesturing || this.store.selected.length ? this.store.selectedNodes() : [];
    const frame = this.gestureFrame ?? frameOf(nodes);
    if (!frame) return;
    const locked = nodes.some((n) => n.locked);
    const zoom = this.stage.zoom;
    const quad = framePoints(frame).map((q) => this.stage.canvasToView(q.x, q.y));
    g.strokeStyle = pal.accent;
    g.lineWidth = 1;
    if (locked) g.setLineDash([4, 3]);
    g.beginPath();
    g.moveTo(quad[0].x, quad[0].y);
    for (let i = 1; i < 4; i++) g.lineTo(quad[i].x, quad[i].y);
    g.closePath();
    g.stroke();
    g.setLineDash([]);
    if (locked) return;
    const rot = this.stage.canvasToView(handlePoint(frame, 'rot', zoom).x, handlePoint(frame, 'rot', zoom).y);
    const top = this.stage.canvasToView(fromFrame(frame, 0, -frame.h / 2).x, fromFrame(frame, 0, -frame.h / 2).y);
    g.beginPath();
    g.moveTo(top.x, top.y);
    g.lineTo(rot.x, rot.y);
    g.stroke();
    g.fillStyle = pal.handle;
    for (const id of visibleHandles(frame, zoom)) {
      const hp = handlePoint(frame, id, zoom);
      const v = this.stage.canvasToView(hp.x, hp.y);
      g.beginPath();
      if (id === 'rot') g.arc(v.x, v.y, 5, 0, Math.PI * 2);
      else g.rect(v.x - 4, v.y - 4, 8, 8);
      g.fill();
      g.stroke();
    }
  }
}
