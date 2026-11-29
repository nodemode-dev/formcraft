import { BRUSH_SIZE, ERASER_SIZE, MASK_SIZE, type CanvasNode, type CanvasTool, type ShapeKind } from './types';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

const SHAPE_ORDER: readonly ShapeKind[] = ['rect', 'circle', 'triangle'];

export const cycleShape = (current: ShapeKind | null): ShapeKind => (current === null ? 'rect' : SHAPE_ORDER[(SHAPE_ORDER.indexOf(current) + 1) % SHAPE_ORDER.length]);

export type SizedTool = 'brush' | 'eraser' | 'mask';

export const isSizedTool = (tool: CanvasTool): tool is SizedTool => tool === 'brush' || tool === 'eraser' || tool === 'mask';

export function sizeRange(tool: SizedTool): { min: number; max: number; initial: number } {
  return tool === 'brush' ? BRUSH_SIZE : tool === 'eraser' ? ERASER_SIZE : MASK_SIZE;
}

export function stepSize(tool: CanvasTool, current: number, direction: 1 | -1, step = 2): number {
  if (!isSizedTool(tool)) return current;
  const r = sizeRange(tool);
  return Math.min(r.max, Math.max(r.min, Math.round(current) + direction * step));
}

const rad = (deg: number): number => (deg * Math.PI) / 180;

export function toWorld(node: Readonly<CanvasNode>, lx: number, ly: number): Point {
  const sx = lx * node.scaleX;
  const sy = ly * node.scaleY;
  const c = Math.cos(rad(node.rotation));
  const s = Math.sin(rad(node.rotation));
  return { x: node.x + sx * c - sy * s, y: node.y + sx * s + sy * c };
}

export function toLocal(node: Readonly<CanvasNode>, wx: number, wy: number): Point {
  const dx = wx - node.x;
  const dy = wy - node.y;
  const c = Math.cos(rad(-node.rotation));
  const s = Math.sin(rad(-node.rotation));
  return { x: (dx * c - dy * s) / node.scaleX, y: (dx * s + dy * c) / node.scaleY };
}

export function nodeCorners(node: Readonly<CanvasNode>): Point[] {
  if (node.kind === 'line') {
    const out: Point[] = [];
    for (let i = 0; i + 1 < node.points.length; i += 2) out.push(toWorld(node, node.points[i], node.points[i + 1]));
    return out;
  }
  return [toWorld(node, 0, 0), toWorld(node, node.width, 0), toWorld(node, node.width, node.height), toWorld(node, 0, node.height)];
}

export function nodeBounds(node: Readonly<CanvasNode>): Rect {
  const pts = nodeCorners(node);
  if (!pts.length) return { x: node.x, y: node.y, width: 0, height: 0 };
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  const pad = node.kind === 'line' ? (node.size / 2) * Math.max(Math.abs(node.scaleX), Math.abs(node.scaleY)) : 0;
  return { x: x0 - pad, y: y0 - pad, width: x1 - x0 + pad * 2, height: y1 - y0 + pad * 2 };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.width && b.x <= a.x + a.width && a.y <= b.y + b.height && b.y <= a.y + a.height;
}

export function unionBounds(nodes: ReadonlyArray<Readonly<CanvasNode>>): Rect | null {
  if (!nodes.length) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const n of nodes) {
    const b = nodeBounds(n);
    x0 = Math.min(x0, b.x);
    y0 = Math.min(y0, b.y);
    x1 = Math.max(x1, b.x + b.width);
    y1 = Math.max(y1, b.y + b.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

function segmentDistance(p: Point, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len = vx * vx + vy * vy;
  const t = len === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - ax) * vx + (p.y - ay) * vy) / len));
  return Math.hypot(p.x - (ax + t * vx), p.y - (ay + t * vy));
}

export function hitNode(node: Readonly<CanvasNode>, wx: number, wy: number, tolerance = 0): boolean {
  if (node.kind === 'line') {
    if (node.erase) return false;
    const p = toLocal(node, wx, wy);
    const reach = node.size / 2 + tolerance / Math.max(Math.abs(node.scaleX), Math.abs(node.scaleY), 1e-6);
    for (let i = 0; i + 3 < node.points.length; i += 2) {
      if (segmentDistance(p, node.points[i], node.points[i + 1], node.points[i + 2], node.points[i + 3]) <= reach) return true;
    }
    return false;
  }
  const p = toLocal(node, wx, wy);
  const tx = tolerance / Math.max(Math.abs(node.scaleX), 1e-6);
  const ty = tolerance / Math.max(Math.abs(node.scaleY), 1e-6);
  if (node.kind === 'shape' && node.shape === 'circle') {
    const rx = node.width / 2 + tx;
    const ry = node.height / 2 + ty;
    if (rx <= 0 || ry <= 0) return false;
    const dx = (p.x - node.width / 2) / rx;
    const dy = (p.y - node.height / 2) / ry;
    return dx * dx + dy * dy <= 1;
  }
  if (node.kind === 'shape' && node.shape === 'triangle') {
    const { width: w, height: h } = node;
    if (p.y < -ty || p.y > h + ty) return false;
    const f = h === 0 ? 1 : Math.min(1, Math.max(0, p.y / h));
    const half = (w / 2) * f;
    return Math.abs(p.x - w / 2) <= half + tx;
  }
  return p.x >= -tx && p.x <= node.width + tx && p.y >= -ty && p.y <= node.height + ty;
}

export function hitTest(nodes: ReadonlyArray<Readonly<CanvasNode>>, wx: number, wy: number, tolerance = 0): Readonly<CanvasNode> | null {
  for (let i = nodes.length - 1; i >= 0; i--) if (!nodes[i].hidden && hitNode(nodes[i], wx, wy, tolerance)) return nodes[i];
  return null;
}

export function normaliseRect(a: Point, b: Point): Rect {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) };
}

export function clampRectToCanvas(r: Rect, width: number, height: number): Rect {
  const x0 = Math.max(0, r.x);
  const y0 = Math.max(0, r.y);
  const x1 = Math.min(width, r.x + r.width);
  const y1 = Math.min(height, r.y + r.height);
  return { x: x0, y: y0, width: Math.max(0, x1 - x0), height: Math.max(0, y1 - y0) };
}

export function constrainSquare(start: Point, end: Point): Point {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const m = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: start.x + (dx < 0 ? -m : m), y: start.y + (dy < 0 ? -m : m) };
}

export function placeFit(naturalWidth: number, naturalHeight: number, canvasWidth: number, canvasHeight: number, fraction = 0.85): Rect {
  const nw = Math.max(1, naturalWidth);
  const nh = Math.max(1, naturalHeight);
  const k = Math.min(1, (canvasWidth * fraction) / nw, (canvasHeight * fraction) / nh);
  const width = Math.round(nw * k * 1000) / 1000;
  const height = Math.round(nh * k * 1000) / 1000;
  return { x: (canvasWidth - width) / 2, y: (canvasHeight - height) / 2, width, height };
}

export function placeAt(naturalWidth: number, naturalHeight: number, at: Point, maxWidth = 512): Rect {
  const nw = Math.max(1, naturalWidth);
  const nh = Math.max(1, naturalHeight);
  const k = Math.min(1, maxWidth / nw);
  const width = Math.round(nw * k * 1000) / 1000;
  const height = Math.round(nh * k * 1000) / 1000;
  return { x: at.x - width / 2, y: at.y - height / 2, width, height };
}

export function insideCanvas(p: Point, width: number, height: number): boolean {
  return p.x >= 0 && p.y >= 0 && p.x <= width && p.y <= height;
}

export function fitView(canvasWidth: number, canvasHeight: number, viewWidth: number, viewHeight: number, padding = 40, minZoom = 0.1, maxZoom = 10): { zoom: number; x: number; y: number } {
  const k = Math.min(1, Math.max(1, viewWidth - padding * 2) / Math.max(1, canvasWidth), Math.max(1, viewHeight - padding * 2) / Math.max(1, canvasHeight));
  const zoom = Math.min(maxZoom, Math.max(minZoom, k));
  return { zoom, x: (viewWidth - canvasWidth * zoom) / 2, y: (viewHeight - canvasHeight * zoom) / 2 };
}
