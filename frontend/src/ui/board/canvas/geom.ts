import type { BoardNode } from '../../../engine/board/types';

export interface Pt { x: number; y: number }
export interface Rect { x: number; y: number; w: number; h: number }
export type Mat = readonly [number, number, number, number, number, number];

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];
export const RAD = Math.PI / 180;

export function mul(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function apply(m: Mat, p: Pt): Pt {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

export function invert(m: Mat): Mat {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-12;
  const a = m[3] / det;
  const b = -m[1] / det;
  const c = -m[2] / det;
  const d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

export function localMat(n: Pick<BoardNode, 'x' | 'y' | 'width' | 'height' | 'rotation'>): Mat {
  const r = n.rotation * RAD;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  const cx = n.width / 2;
  const cy = n.height / 2;
  return [cos, sin, -sin, cos, n.x + cx - (cos * cx - sin * cy), n.y + cy - (sin * cx + cos * cy)];
}

export class Tree {
  readonly byId = new Map<string, BoardNode>();
  readonly kids = new Map<string | null, BoardNode[]>();
  private readonly mats = new Map<string, Mat>();

  constructor(readonly nodes: readonly BoardNode[]) {
    for (const n of nodes) if (n.kind !== 'arrow') this.byId.set(n.id, n);
    for (const n of nodes) {
      if (n.kind === 'arrow') continue;
      const parent = n.parent && this.byId.has(n.parent) ? n.parent : null;
      const list = this.kids.get(parent);
      if (list) list.push(n);
      else this.kids.set(parent, [n]);
    }
  }

  get top(): readonly BoardNode[] {
    return this.kids.get(null) ?? [];
  }

  children(id: string): readonly BoardNode[] {
    return this.kids.get(id) ?? [];
  }

  parentMat(n: BoardNode): Mat {
    const p = n.parent ? this.byId.get(n.parent) : undefined;
    return p ? this.world(p) : IDENTITY;
  }

  world(n: BoardNode): Mat {
    const hit = this.mats.get(n.id);
    if (hit) return hit;
    const m = mul(this.parentMat(n), localMat(n));
    this.mats.set(n.id, m);
    return m;
  }

  corners(n: BoardNode): Pt[] {
    const m = this.world(n);
    return [apply(m, { x: 0, y: 0 }), apply(m, { x: n.width, y: 0 }), apply(m, { x: n.width, y: n.height }), apply(m, { x: 0, y: n.height })];
  }

  bounds(n: BoardNode): Rect {
    return boundsOf(this.corners(n));
  }

  descendants(id: string, out: BoardNode[] = []): BoardNode[] {
    for (const c of this.children(id)) {
      out.push(c);
      this.descendants(c.id, out);
    }
    return out;
  }
}

export function boundsOf(pts: readonly Pt[]): Rect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function unionRects(list: readonly Rect[]): Rect | null {
  if (!list.length) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of list) {
    x0 = Math.min(x0, r.x);
    y0 = Math.min(y0, r.y);
    x1 = Math.max(x1, r.x + r.w);
    y1 = Math.max(y1, r.y + r.h);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x <= b.x + b.w && a.x + a.w >= b.x && a.y <= b.y + b.h && a.y + a.h >= b.y;
}

export function pointInPoly(p: Pt, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function hitNode(tree: Tree, n: BoardNode, p: Pt): boolean {
  const l = apply(invert(tree.world(n)), p);
  return l.x >= 0 && l.y >= 0 && l.x <= n.width && l.y <= n.height;
}

export function topAt(tree: Tree, p: Pt): BoardNode | null {
  const top = tree.top;
  for (let i = top.length - 1; i >= 0; i--) {
    const n = top[i];
    if (nodeHit(tree, n, p)) return n;
  }
  return null;
}

function nodeHit(tree: Tree, n: BoardNode, p: Pt): boolean {
  if (n.kind !== 'group') return hitNode(tree, n, p);
  const kids = tree.children(n.id);
  for (let i = kids.length - 1; i >= 0; i--) if (nodeHit(tree, kids[i], p)) return true;
  return hitNode(tree, n, p);
}

export function polyHitsRect(poly: readonly Pt[], quad: readonly Pt[]): boolean {
  if (quad.some((c) => pointInPoly(c, poly))) return true;
  if (poly.some((p) => pointInPoly(p, quad))) return true;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    for (let j = 0; j < 4; j++) if (segsCross(a, b, quad[j], quad[(j + 1) % 4])) return true;
  }
  return false;
}

function segsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt): number => (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
