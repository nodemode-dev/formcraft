import { unionBounds, type Point } from '../../../engine/canvas/geometry';
import type { CanvasNode } from '../../../engine/canvas/types';
import { pickNear } from '../../finger';
import type { Override } from '../stage/render';

export interface Frame {
  cx: number;
  cy: number;
  w: number;
  h: number;
  angle: number;
}

export type ScaleHandle = 'tl' | 't' | 'tr' | 'r' | 'br' | 'b' | 'bl' | 'l';
export type HandleId = ScaleHandle | 'rot';

export const SCALE_HANDLES: readonly ScaleHandle[] = ['tl', 't', 'tr', 'r', 'br', 'b', 'bl', 'l'];

const DIRS: Record<ScaleHandle, readonly [number, number]> = {
  tl: [-1, -1], t: [0, -1], tr: [1, -1], r: [1, 0], br: [1, 1], b: [0, 1], bl: [-1, 1], l: [-1, 0],
};

export const MIN_FRAME = 5;
export const HANDLE_HIT = 8;
export const ROTATE_OFFSET = 26;
export const SNAP_STEP = 15;

const rad = (d: number): number => (d * Math.PI) / 180;
const deg = (r: number): number => (r * 180) / Math.PI;

function axes(angle: number): { ux: number; uy: number; vx: number; vy: number } {
  const c = Math.cos(rad(angle));
  const s = Math.sin(rad(angle));
  return { ux: c, uy: s, vx: -s, vy: c };
}

export function toFrame(f: Frame, x: number, y: number): { u: number; v: number } {
  const a = axes(f.angle);
  const dx = x - f.cx;
  const dy = y - f.cy;
  return { u: dx * a.ux + dy * a.uy, v: dx * a.vx + dy * a.vy };
}

export function fromFrame(f: Frame, u: number, v: number): Point {
  const a = axes(f.angle);
  return { x: f.cx + u * a.ux + v * a.vx, y: f.cy + u * a.uy + v * a.vy };
}

function worldOf(n: CanvasNode, lx: number, ly: number): Point {
  const a = axes(n.rotation);
  const sx = lx * n.scaleX;
  const sy = ly * n.scaleY;
  return { x: n.x + sx * a.ux + sy * a.vx, y: n.y + sx * a.uy + sy * a.vy };
}

export function frameOf(nodes: ReadonlyArray<Readonly<CanvasNode>>): Frame | null {
  if (!nodes.length) return null;
  if (nodes.length === 1) {
    const n = nodes[0];
    if (n.kind === 'line') {
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (let i = 0; i + 1 < n.points.length; i += 2) {
        x0 = Math.min(x0, n.points[i]);
        x1 = Math.max(x1, n.points[i]);
        y0 = Math.min(y0, n.points[i + 1]);
        y1 = Math.max(y1, n.points[i + 1]);
      }
      if (!Number.isFinite(x0)) return null;
      const pad = n.size / 2;
      x0 -= pad;
      y0 -= pad;
      x1 += pad;
      y1 += pad;
      const c = worldOf(n, (x0 + x1) / 2, (y0 + y1) / 2);
      return { cx: c.x, cy: c.y, w: (x1 - x0) * Math.abs(n.scaleX), h: (y1 - y0) * Math.abs(n.scaleY), angle: n.rotation };
    }
    const c = worldOf(n, n.width / 2, n.height / 2);
    return { cx: c.x, cy: c.y, w: n.width * Math.abs(n.scaleX), h: n.height * Math.abs(n.scaleY), angle: n.rotation };
  }
  const b = unionBounds(nodes);
  if (!b) return null;
  return { cx: b.x + b.width / 2, cy: b.y + b.height / 2, w: b.width, h: b.height, angle: 0 };
}

export function framePoints(f: Frame): Point[] {
  const hw = f.w / 2;
  const hh = f.h / 2;
  return [fromFrame(f, -hw, -hh), fromFrame(f, hw, -hh), fromFrame(f, hw, hh), fromFrame(f, -hw, hh)];
}

export function handlePoint(f: Frame, id: HandleId, zoom: number): Point {
  if (id === 'rot') return fromFrame(f, 0, -f.h / 2 - ROTATE_OFFSET / zoom);
  const [sx, sy] = DIRS[id];
  return fromFrame(f, (sx * f.w) / 2, (sy * f.h) / 2);
}

export function visibleHandles(f: Frame, zoom: number): HandleId[] {
  const edges = f.w * zoom >= 36 && f.h * zoom >= 36;
  const out: HandleId[] = ['tl', 'tr', 'br', 'bl'];
  if (edges) out.push('t', 'r', 'b', 'l');
  else {
    if (f.w * zoom >= 36) out.push('t', 'b');
    if (f.h * zoom >= 36) out.push('l', 'r');
  }
  out.push('rot');
  return out;
}

export function hitHandle(f: Frame, p: Point, zoom: number): HandleId | null {
  const all = visibleHandles(f, zoom);
  const corner = (h: HandleId): boolean => h === 'tl' || h === 'tr' || h === 'br' || h === 'bl';
  const order = [...all.filter((h) => h === 'rot'), ...all.filter(corner), ...all.filter((h) => h !== 'rot' && !corner(h))];
  const far = (q: Point): number => Math.hypot(q.x - p.x, q.y - p.y) * zoom;
  return pickNear(order, (h) => far(handlePoint(f, h, zoom)) - (h === 'rot' ? 2 : 0), HANDLE_HIT, far({ x: f.cx, y: f.cy }));
}

export function insideFrame(f: Frame, p: Point): boolean {
  const { u, v } = toFrame(f, p.x, p.y);
  return Math.abs(u) <= f.w / 2 && Math.abs(v) <= f.h / 2;
}

export function cursorFor(h: HandleId, angle: number): string {
  if (h === 'rot') return 'grab';
  const [sx, sy] = DIRS[h];
  let a = deg(Math.atan2(sy, sx)) + angle;
  a = ((a % 180) + 180) % 180;
  if (a < 22.5 || a >= 157.5) return 'ew-resize';
  if (a < 67.5) return 'nwse-resize';
  if (a < 112.5) return 'ns-resize';
  return 'nesw-resize';
}

const RECTLIKE = (n: CanvasNode): boolean => n.kind !== 'line' && n.kind !== 'text';

function place(n: CanvasNode, pos: Point, rotation: number, fx: number, fy: number): Override {
  const sx = n.scaleX * fx;
  const sy = n.scaleY * fy;
  if (RECTLIKE(n) && sx > 0 && sy > 0 && 'width' in n) {
    return { x: pos.x, y: pos.y, rotation, scaleX: 1, scaleY: 1, width: n.width * sx, height: n.height * sy };
  }
  return { x: pos.x, y: pos.y, rotation, scaleX: sx, scaleY: sy };
}

export interface Gesture {
  overrides: Map<string, Override>;
  frame: Frame;
}

export function moveGesture(nodes: ReadonlyArray<Readonly<CanvasNode>>, frame: Frame, dx: number, dy: number): Gesture {
  const overrides = new Map<string, Override>();
  for (const n of nodes) overrides.set(n.id, { x: n.x + dx, y: n.y + dy });
  return { overrides, frame: { ...frame, cx: frame.cx + dx, cy: frame.cy + dy } };
}

export function rotateGesture(nodes: ReadonlyArray<Readonly<CanvasNode>>, frame: Frame, start: Point, p: Point, snap: boolean): Gesture {
  const a0 = Math.atan2(start.y - frame.cy, start.x - frame.cx);
  const a1 = Math.atan2(p.y - frame.cy, p.x - frame.cx);
  let d = deg(a1 - a0);
  if (snap) d = Math.round((frame.angle + d) / SNAP_STEP) * SNAP_STEP - frame.angle;
  const c = Math.cos(rad(d));
  const s = Math.sin(rad(d));
  const overrides = new Map<string, Override>();
  for (const n of nodes) {
    const rx = n.x - frame.cx;
    const ry = n.y - frame.cy;
    overrides.set(n.id, { x: frame.cx + rx * c - ry * s, y: frame.cy + rx * s + ry * c, rotation: n.rotation + d });
  }
  return { overrides, frame: { ...frame, angle: frame.angle + d } };
}

export function scaleGesture(nodes: ReadonlyArray<Readonly<CanvasNode>>, frame: Frame, handle: ScaleHandle, p: Point, lock: boolean, fromCentre = false): Gesture {
  const [sx, sy] = DIRS[handle];
  const { u: pu, v: pv } = toFrame(frame, p.x, p.y);
  const hw = frame.w / 2;
  const hh = frame.h / 2;
  let nw = sx !== 0 ? (fromCentre ? 2 * sx * pu : sx * pu + hw) : frame.w;
  let nh = sy !== 0 ? (fromCentre ? 2 * sy * pv : sy * pv + hh) : frame.h;
  if (lock && frame.w > 0 && frame.h > 0) {
    let k = sx !== 0 && sy !== 0 ? Math.max(nw / frame.w, nh / frame.h) : sx !== 0 ? nw / frame.w : nh / frame.h;
    k = Math.max(k, MIN_FRAME / Math.min(frame.w, frame.h));
    nw = frame.w * k;
    nh = frame.h * k;
  } else {
    nw = Math.max(nw, Math.min(MIN_FRAME, frame.w));
    nh = Math.max(nh, Math.min(MIN_FRAME, frame.h));
  }
  const fx = frame.w > 0 ? nw / frame.w : 1;
  const fy = frame.h > 0 ? nh / frame.h : 1;
  const ax = sx !== 0 && !fromCentre ? -sx * hw : 0;
  const ay = sy !== 0 && !fromCentre ? -sy * hh : 0;
  const centre = fromFrame(frame, sx !== 0 && !fromCentre ? ax + (sx * nw) / 2 : 0, sy !== 0 && !fromCentre ? ay + (sy * nh) / 2 : 0);
  const overrides = new Map<string, Override>();
  for (const n of nodes) {
    const q = toFrame(frame, n.x, n.y);
    const pos = fromFrame(frame, ax + (q.u - ax) * fx, ay + (q.v - ay) * fy);
    overrides.set(n.id, place(n, pos, n.rotation, fx, fy));
  }
  return { overrides, frame: { cx: centre.x, cy: centre.y, w: nw, h: nh, angle: frame.angle } };
}

export function bakeScaleOnly(n: CanvasNode, over: Override): Override {
  if (!RECTLIKE(n) || !('width' in n)) return over;
  const sx = over.scaleX ?? n.scaleX;
  const sy = over.scaleY ?? n.scaleY;
  if (sx > 0 && sy > 0 && (sx !== 1 || sy !== 1)) {
    return { ...over, scaleX: 1, scaleY: 1, width: (over.width ?? n.width) * sx, height: (over.height ?? n.height) * sy };
  }
  return over;
}
