import type { BoardNode } from '../../../engine/board/types';
import { Tree, apply, invert, type Pt, type Rect } from './geom';
import { axes, handleAt, handleSign, oppositeOf, pickHandle, type HandleId, type TransformBox } from './handles';
import { MIN_SIZE, applyBox, normaliseAngle, worldBox } from './ops';
import { arrowAt, duplicateNodes } from './arrange';
import { snapMove } from './snap';
import { fitHeight } from './text';
import type { CanvasView } from './view';

export const DRAG_PX = 4;
const VIDEO_BADGE_PX = 16;
const ARROW_HIT_PX = 6;

const CURSORS: Record<HandleId, string> = {
  nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize', n: 'ns-resize', s: 'ns-resize', e: 'ew-resize', w: 'ew-resize', rot: 'grab',
};

type Gesture =
  | { kind: 'pan'; id: number; x: number; y: number }
  | { kind: 'move'; id: number; sx: number; sy: number; base: BoardNode[]; tree: Tree; ids: Set<string>; box: Rect; others: Rect[]; moved: boolean; toggleOff: string | null; narrow: string | null; dup: boolean; copies: string[] | null }
  | { kind: 'resize'; id: number; handle: Exclude<HandleId, 'rot'>; base: BoardNode[]; tree: Tree; ids: string[]; box: TransformBox; changed: boolean }
  | { kind: 'rotate'; id: number; base: BoardNode[]; tree: Tree; ids: string[]; box: TransformBox; a0: number; changed: boolean }
  | { kind: 'marquee'; id: number; sx: number; sy: number; start: Pt; began: boolean; additive: boolean; keep: Set<string> }
  | { kind: 'lasso'; id: number; sx: number; sy: number; began: boolean; additive: boolean; keep: Set<string> };

export class PointerInput {
  private gesture: Gesture | null = null;
  private space = false;
  private readonly off: Array<() => void> = [];

  constructor(private readonly v: CanvasView, private readonly el: HTMLCanvasElement, private readonly live: () => boolean) {
    this.on(el, 'pointerdown', (e) => this.down(e));
    this.on(el, 'pointermove', (e) => this.move(e));
    this.on(el, 'pointerup', (e) => this.up(e, true));
    this.on(el, 'pointercancel', (e) => this.up(e, false));
    this.on(el, 'pointerleave', () => this.leave());
    this.on(el, 'dblclick', (e) => this.dbl(e));
    this.on(el, 'wheel', (e) => this.wheel(e), { passive: false });
    this.on(el, 'contextmenu', (e) => e.preventDefault());
    this.on(window, 'keydown', (e) => this.key(e, true));
    this.on(window, 'keyup', (e) => this.key(e, false));
    this.on(window, 'blur', () => this.setSpace(false));
  }

  dispose(): void {
    for (const f of this.off) f();
    this.off.length = 0;
  }

  private on<K extends keyof HTMLElementEventMap>(t: HTMLElement, type: K, fn: (e: HTMLElementEventMap[K]) => void, opts?: AddEventListenerOptions): void;
  private on<K extends keyof WindowEventMap>(t: Window, type: K, fn: (e: WindowEventMap[K]) => void, opts?: AddEventListenerOptions): void;
  private on(t: EventTarget, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions): void {
    t.addEventListener(type, fn as EventListener, opts);
    this.off.push(() => t.removeEventListener(type, fn as EventListener, opts));
  }

  private setSpace(on: boolean): void {
    if (this.space === on) return;
    this.space = on;
    this.cursor(this.gesture ? 'grabbing' : on ? 'grab' : '');
  }

  private key(e: KeyboardEvent, down: boolean): void {
    if (e.code !== 'Space') return;
    if (!down) {
      this.setSpace(false);
      return;
    }
    if (!this.live() || this.v.editor.open) return;
    const t = e.target;
    if (t instanceof HTMLElement && (t.isContentEditable || t.closest('input, textarea, select, button, a[href], [role="button"], [role="menuitem"]'))) return;
    e.preventDefault();
    this.setSpace(true);
  }

  private cursor(c: string): void {
    if (this.el.style.cursor !== c) this.el.style.cursor = c;
  }

  private local(e: PointerEvent | MouseEvent | WheelEvent): { sx: number; sy: number; p: Pt } {
    const r = this.el.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    return { sx, sy, p: { x: (sx - this.v.vp.x) / this.v.vp.zoom, y: (sy - this.v.vp.y) / this.v.vp.zoom } };
  }

  private readonly fingers = new Map<number, { x: number; y: number }>();
  private squeeze: { x: number; y: number; far: number } | null = null;

  private span(): { x: number; y: number; far: number } {
    const [a, b] = Array.from(this.fingers.values());
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, far: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  private twoFingers(e: PointerEvent): boolean {
    const at = this.fingers.get(e.pointerId);
    if (at) {
      at.x = e.clientX;
      at.y = e.clientY;
    }
    const from = this.squeeze;
    if (!from || this.fingers.size < 2) return from !== null;
    const to = this.span();
    this.squeeze = to;
    const r = this.el.getBoundingClientRect();
    this.v.panBy(to.x - from.x, to.y - from.y);
    this.v.zoomAt(to.x - r.left, to.y - r.top, to.far / from.far);
    return true;
  }

  private lift(e: PointerEvent): boolean {
    this.fingers.delete(e.pointerId);
    if (!this.squeeze) return false;
    if (this.fingers.size < 2) {
      this.squeeze = null;
      this.v.flushViewport();
    }
    return true;
  }

  private down(e: PointerEvent): void {
    if (e.pointerType === 'touch') {
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.fingers.size > 1) {
        const g = this.gesture;
        if (g) this.finish(g, e, false);
        this.squeeze = this.span();
        return;
      }
    }
    if (this.gesture) return;
    const v = this.v;
    v.editor.finish(true);
    this.el.focus({ preventScroll: true });
    const { sx, sy, p } = this.local(e);
    if (e.button === 1 || (e.button === 0 && this.space)) {
      e.preventDefault();
      this.begin(e, { kind: 'pan', id: e.pointerId, x: e.clientX, y: e.clientY });
      this.cursor('grabbing');
      return;
    }
    if (e.button !== 0) return;
    const tree = v.tree();
    const box = v.transformBox(tree);
    if (box) {
      const h = pickHandle(box, p, v.vp.zoom);
      if (h === 'rot') {
        const ids = v.topSelection(tree);
        this.begin(e, { kind: 'rotate', id: e.pointerId, base: v.nodes().slice(), tree, ids, box, a0: Math.atan2(p.y - box.cy, p.x - box.cx), changed: false });
        this.cursor('grabbing');
        return;
      }
      if (h) {
        this.begin(e, { kind: 'resize', id: e.pointerId, handle: h, base: v.nodes().slice(), tree, ids: v.topSelection(tree), box, changed: false });
        return;
      }
    }
    const hit = tree.top.length ? this.hitTop(tree, p) : null;
    if (hit) {
      if (this.badge(tree, hit, p) && v.selection.size === 1 && v.selection.has(hit.id)) {
        v.toggleVideo(hit.id);
        return;
      }
      let toggleOff: string | null = null;
      let narrow: string | null = null;
      if (e.shiftKey) {
        if (v.selection.has(hit.id)) toggleOff = hit.id;
        else v.select([...v.selection, hit.id]);
      } else if (!v.selection.has(hit.id)) {
        v.select([hit.id]);
      } else if (v.selection.size > 1) {
        narrow = hit.id;
      }
      const dup = e.altKey;
      const ids = new Set(v.topSelection().filter((id) => dup || !tree.byId.get(id)?.locked));
      const rect = worldBox(tree, ids) ?? { x: 0, y: 0, w: 0, h: 0 };
      const others = tree.top.filter((n) => dup || !ids.has(n.id)).map((n) => tree.bounds(n));
      this.begin(e, { kind: 'move', id: e.pointerId, sx: e.clientX, sy: e.clientY, base: v.nodes().slice(), tree, ids, box: rect, others, moved: false, toggleOff, narrow, dup, copies: null });
      return;
    }
    const arrow = arrowAt(tree, p, ARROW_HIT_PX / v.vp.zoom);
    if (arrow) {
      v.select(e.shiftKey ? [...v.selection, arrow.id] : [arrow.id]);
      return;
    }
    const keep = new Set(e.shiftKey ? v.selection : []);
    if (v.tool === 'lasso') {
      this.begin(e, { kind: 'lasso', id: e.pointerId, sx, sy, began: false, additive: e.shiftKey, keep });
      return;
    }
    this.begin(e, { kind: 'marquee', id: e.pointerId, sx, sy, start: p, began: false, additive: e.shiftKey, keep });
  }

  private begin(e: PointerEvent, g: Gesture): void {
    this.gesture = g;
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      return;
    }
  }

  private hitTop(tree: Tree, p: Pt): BoardNode | null {
    const top = tree.top;
    for (let i = top.length - 1; i >= 0; i--) if (this.within(tree, top[i], p)) return top[i];
    return null;
  }

  private within(tree: Tree, n: BoardNode, p: Pt): boolean {
    const l = apply(invert(tree.world(n)), p);
    if (l.x >= 0 && l.y >= 0 && l.x <= n.width && l.y <= n.height) return true;
    if (n.kind !== 'group') return false;
    return tree.children(n.id).some((c) => this.within(tree, c, p));
  }

  private leaf(tree: Tree, n: BoardNode, p: Pt): BoardNode | null {
    if (n.kind === 'group') {
      const kids = tree.children(n.id);
      for (let i = kids.length - 1; i >= 0; i--) {
        const hit = this.leaf(tree, kids[i], p);
        if (hit) return hit;
      }
      return null;
    }
    const l = apply(invert(tree.world(n)), p);
    return l.x >= 0 && l.y >= 0 && l.x <= n.width && l.y <= n.height ? n : null;
  }

  private badge(tree: Tree, n: BoardNode, p: Pt): boolean {
    if (n.kind !== 'video') return false;
    const l = apply(invert(tree.world(n)), p);
    return Math.hypot(l.x - n.width / 2, l.y - n.height / 2) <= VIDEO_BADGE_PX / this.v.vp.zoom && Math.min(n.width, n.height) * this.v.vp.zoom >= 48;
  }

  private move(e: PointerEvent): void {
    if (this.twoFingers(e)) return;
    const v = this.v;
    const g = this.gesture;
    if (!g) {
      this.hover(e);
      return;
    }
    if (g.id !== e.pointerId) return;
    const { sx, sy, p } = this.local(e);
    switch (g.kind) {
      case 'pan':
        v.panBy(e.clientX - g.x, e.clientY - g.y);
        g.x = e.clientX;
        g.y = e.clientY;
        return;
      case 'move':
        this.dragMove(g, e);
        return;
      case 'resize':
        this.dragResize(g, p);
        return;
      case 'rotate':
        this.dragRotate(g, p, e.shiftKey);
        return;
      case 'marquee': {
        if (!g.began && Math.hypot(sx - g.sx, sy - g.sy) < DRAG_PX) return;
        g.began = true;
        const rect: Rect = { x: Math.min(g.start.x, p.x), y: Math.min(g.start.y, p.y), w: Math.abs(p.x - g.start.x), h: Math.abs(p.y - g.start.y) };
        v.marquee = rect;
        v.select([...g.keep, ...v.insideRect(rect)]);
        v.invalidate();
        return;
      }
      case 'lasso': {
        if (!g.began) {
          if (Math.hypot(sx - g.sx, sy - g.sy) < DRAG_PX) return;
          g.began = true;
          v.lasso = [{ x: (g.sx - v.vp.x) / v.vp.zoom, y: (g.sy - v.vp.y) / v.vp.zoom }];
        }
        const pts = v.lasso ?? [];
        const last = pts[pts.length - 1];
        if (!last || Math.hypot((p.x - last.x) * v.vp.zoom, (p.y - last.y) * v.vp.zoom) >= 2) pts.push(p);
        v.lasso = pts;
        v.select([...g.keep, ...v.insideLasso(pts)]);
        v.invalidate();
      }
    }
  }

  private dragMove(g: Extract<Gesture, { kind: 'move' }>, e: PointerEvent): void {
    const v = this.v;
    if (!g.moved) {
      if (Math.hypot(e.clientX - g.sx, e.clientY - g.sy) < DRAG_PX) return;
      g.moved = true;
      g.toggleOff = null;
      g.narrow = null;
      if (g.dup && g.ids.size) {
        const res = duplicateNodes(g.base, Array.from(g.ids), { x: 0, y: 0 });
        g.base = [...g.base, ...res.added];
        g.ids = new Set(res.roots);
        g.copies = res.roots;
      }
    }
    if (!g.ids.size) return;
    const z = v.vp.zoom;
    let dx = (e.clientX - g.sx) / z;
    let dy = (e.clientY - g.sy) / z;
    v.guides = [];
    if (v.port.snapping() && !e.shiftKey) {
      const s = snapMove({ x: g.box.x + dx, y: g.box.y + dy, w: g.box.w, h: g.box.h }, g.others, z);
      dx += s.dx;
      dy += s.dy;
      v.guides = s.guides;
    }
    v.draft = g.base.map((n) => (g.ids.has(n.id) ? { ...n, x: n.x + dx, y: n.y + dy } : n));
    v.touch();
  }

  private dragResize(g: Extract<Gesture, { kind: 'resize' }>, p: Pt): void {
    const v = this.v;
    const [sx, sy] = handleSign(g.handle);
    const { u, v: vv } = axes(g.box.rot);
    const opposite = handleAt(g.box, oppositeOf(g.handle), v.vp.zoom);
    const du = (p.x - opposite.x) * u.x + (p.y - opposite.y) * u.y;
    const dv = (p.x - opposite.x) * vv.x + (p.y - opposite.y) * vv.y;
    const w = sx !== 0 ? Math.max(MIN_SIZE, sx * du) : g.box.w;
    const h = sy !== 0 ? Math.max(MIN_SIZE, sy * dv) : g.box.h;
    const cx = opposite.x + u.x * ((sx * w) / 2) + vv.x * ((sy * h) / 2);
    const cy = opposite.y + u.y * ((sx * w) / 2) + vv.y * ((sy * h) / 2);
    g.changed = true;
    if (g.ids.length === 1) {
      const id = g.ids[0];
      let next = applyBox(g.base, id, { x: cx - w / 2, y: cy - h / 2, width: w, height: h });
      next = this.fitText(next, id);
      v.draft = next;
    } else {
      const kx = w / g.box.w;
      const ky = h / g.box.h;
      let next = g.base.slice();
      for (const id of g.ids) {
        const n = g.tree.byId.get(id);
        if (!n) continue;
        const c = g.tree.bounds(n);
        const ncx = opposite.x + (c.x + c.w / 2 - opposite.x) * kx;
        const ncy = opposite.y + (c.y + c.h / 2 - opposite.y) * ky;
        const nw = n.width * kx;
        const nh = n.height * ky;
        next = applyBox(next, id, { x: ncx - nw / 2, y: ncy - nh / 2, width: nw, height: nh });
        next = this.fitText(next, id);
      }
      v.draft = next;
    }
    v.touch();
  }

  private fitText(nodes: BoardNode[], id: string): BoardNode[] {
    return nodes.map((n) => (n.id === id && n.kind === 'text' ? { ...n, height: Math.max(n.height, fitHeight(n.text, n.width, 0)) } : n));
  }

  private dragRotate(g: Extract<Gesture, { kind: 'rotate' }>, p: Pt, snap: boolean): void {
    const v = this.v;
    let delta = ((Math.atan2(p.y - g.box.cy, p.x - g.box.cx) - g.a0) * 180) / Math.PI;
    if (snap) {
      const target = g.ids.length === 1 ? (g.tree.byId.get(g.ids[0])?.rotation ?? 0) + delta : delta;
      delta += Math.round(target / 15) * 15 - target;
    }
    const r = (delta * Math.PI) / 180;
    const cos = Math.cos(r);
    const sin = Math.sin(r);
    g.changed = true;
    v.draft = g.base.map((n) => {
      if (!g.ids.includes(n.id)) return n;
      if (g.ids.length === 1) return { ...n, rotation: normaliseAngle(n.rotation + delta) };
      const c = g.tree.bounds(n);
      const px = c.x + c.w / 2 - g.box.cx;
      const py = c.y + c.h / 2 - g.box.cy;
      const nx = g.box.cx + px * cos - py * sin;
      const ny = g.box.cy + px * sin + py * cos;
      return { ...n, x: nx - n.width / 2, y: ny - n.height / 2, rotation: normaliseAngle(n.rotation + delta) };
    });
    v.touch();
  }

  private up(e: PointerEvent, ok: boolean): void {
    if (this.lift(e)) return;
    const g = this.gesture;
    if (g && g.id === e.pointerId) this.finish(g, e, ok);
  }

  private finish(g: Gesture, e: PointerEvent, ok: boolean): void {
    this.gesture = null;
    const v = this.v;
    try {
      this.el.releasePointerCapture(g.id);
    } catch {
      this.cursor('');
    }
    this.cursor(this.space ? 'grab' : '');
    switch (g.kind) {
      case 'pan':
        v.flushViewport();
        break;
      case 'move': {
        v.guides = [];
        if (ok && g.moved && v.draft) {
          v.commit(v.draft);
          if (g.copies) v.select(g.copies);
        } else {
          v.draft = null;
          if (ok && g.toggleOff) v.select([...v.selection].filter((id) => id !== g.toggleOff));
          else if (ok && g.narrow) v.select([g.narrow]);
          v.touch();
        }
        break;
      }
      case 'resize':
      case 'rotate':
        if (ok && g.changed && v.draft) v.commit(v.draft);
        else {
          v.draft = null;
          v.touch();
        }
        break;
      case 'marquee': {
        v.marquee = null;
        if (!g.began) {
          const { p } = this.local(e);
          if (ok && v.tool === 'text' && !e.shiftKey) v.newNoteAt(p);
          else if (ok && !g.additive) v.clearSelection();
        }
        v.invalidate();
        break;
      }
      case 'lasso':
        v.lasso = null;
        if (!g.began && ok && !g.additive) v.clearSelection();
        v.invalidate();
        break;
    }
  }

  private leave(): void {
    if (this.gesture) return;
    if (this.v.hover !== null) {
      this.v.hover = null;
      this.v.invalidate();
    }
  }

  private hover(e: PointerEvent): void {
    const v = this.v;
    const { p } = this.local(e);
    if (this.space) {
      this.cursor('grab');
      return;
    }
    const tree = v.tree();
    const box = v.transformBox(tree);
    const h = box && !v.editor.open ? pickHandle(box, p, v.vp.zoom) : null;
    const hit = h ? null : this.hitTop(tree, p);
    const id = hit?.id ?? null;
    if (id !== v.hover) {
      v.hover = id;
      v.invalidate();
    }
    this.cursor(h ? CURSORS[h] : hit ? 'move' : v.tool === 'select' ? '' : 'crosshair');
  }

  private dbl(e: MouseEvent): void {
    const v = this.v;
    const { p } = this.local(e);
    const tree = v.tree();
    const top = this.hitTop(tree, p);
    if (!top) return;
    const leaf = this.leaf(tree, top, p);
    if (!leaf) return;
    if (leaf.kind === 'text') v.editNode(leaf.id);
    else if (leaf.kind === 'video') v.toggleVideo(leaf.id);
  }

  private wheel(e: WheelEvent): void {
    e.preventDefault();
    const t = e.target;
    if (t instanceof HTMLElement && t !== this.el) return;
    const { sx, sy } = this.local(e);
    let raw = e.deltaY;
    if (e.deltaMode === 1) raw *= 33;
    else if (e.deltaMode === 2) raw *= 400;
    const per = e.ctrlKey ? 20 : 100;
    const exp = Math.max(-4, Math.min(4, -raw / per));
    this.v.zoomAt(sx, sy, Math.pow(1.1, exp));
  }
}
