import type { BoardNode } from '../../../engine/board/types';
import { Tree, unionRects, type Pt, type Rect } from './geom';
import { newId } from './ids';
import type { Guide } from './snap';

export type Align = 'left' | 'centre' | 'right' | 'top' | 'middle' | 'bottom';
export type Axis = 'h' | 'v';

const HORIZONTAL: ReadonlySet<Align> = new Set<Align>(['left', 'centre', 'right']);

function movable(tree: Tree, ids: readonly string[]): BoardNode[] {
  return ids.map((id) => tree.byId.get(id)).filter((n): n is BoardNode => !!n && !n.parent && !n.locked);
}

function shifted(nodes: readonly BoardNode[], moves: ReadonlyMap<string, Pt>): BoardNode[] {
  return nodes.map((n) => {
    const d = moves.get(n.id);
    return d && (d.x || d.y) ? { ...n, x: n.x + d.x, y: n.y + d.y } : n;
  });
}

const edge = (b: Rect, how: Align): number =>
  how === 'left' ? b.x : how === 'centre' ? b.x + b.w / 2 : how === 'right' ? b.x + b.w : how === 'top' ? b.y : how === 'middle' ? b.y + b.h / 2 : b.y + b.h;

export function alignNodes(nodes: readonly BoardNode[], ids: readonly string[], how: Align): { nodes: BoardNode[]; guides: Guide[] } | null {
  const tree = new Tree(nodes);
  const list = movable(tree, ids);
  if (list.length < 2) return null;
  const boxes = list.map((n) => [n.id, tree.bounds(n)] as const);
  const all = unionRects(boxes.map((b) => b[1]));
  if (!all) return null;
  const target = edge(all, how);
  const horiz = HORIZONTAL.has(how);
  const moves = new Map<string, Pt>();
  for (const [id, b] of boxes) {
    const d = target - edge(b, how);
    moves.set(id, horiz ? { x: d, y: 0 } : { x: 0, y: d });
  }
  const guide: Guide = horiz ? { axis: 'x', at: target, from: all.y, to: all.y + all.h } : { axis: 'y', at: target, from: all.x, to: all.x + all.w };
  return { nodes: shifted(nodes, moves), guides: [guide] };
}

export function distributeNodes(nodes: readonly BoardNode[], ids: readonly string[], axis: Axis): BoardNode[] | null {
  const tree = new Tree(nodes);
  const list = movable(tree, ids);
  if (list.length < 3) return null;
  const h = axis === 'h';
  const boxes = list
    .map((n) => ({ id: n.id, b: tree.bounds(n) }))
    .sort((p, q) => (h ? p.b.x + p.b.w / 2 - (q.b.x + q.b.w / 2) : p.b.y + p.b.h / 2 - (q.b.y + q.b.h / 2)));
  const lo = Math.min(...boxes.map((x) => (h ? x.b.x : x.b.y)));
  const hi = Math.max(...boxes.map((x) => (h ? x.b.x + x.b.w : x.b.y + x.b.h)));
  const used = boxes.reduce((s, x) => s + (h ? x.b.w : x.b.h), 0);
  const gap = (hi - lo - used) / (boxes.length - 1);
  const moves = new Map<string, Pt>();
  let at = lo;
  for (const x of boxes) {
    const d = at - (h ? x.b.x : x.b.y);
    moves.set(x.id, h ? { x: d, y: 0 } : { x: 0, y: d });
    at += (h ? x.b.w : x.b.h) + gap;
  }
  return shifted(nodes, moves);
}

export function duplicateNodes(nodes: readonly BoardNode[], roots: readonly string[], offset: Pt): { added: BoardNode[]; roots: string[] } {
  const tree = new Tree(nodes);
  const map = new Map<string, string>();
  const walk = (n: BoardNode): void => {
    map.set(n.id, newId());
    for (const c of tree.children(n.id)) walk(c);
  };
  for (const id of roots) {
    const n = tree.byId.get(id);
    if (n && !n.parent) walk(n);
  }
  const added: BoardNode[] = [];
  for (const n of nodes) {
    if (n.kind === 'arrow') {
      const a = map.get(n.from ?? '');
      const b = map.get(n.to ?? '');
      if (a && b) added.push({ ...n, id: newId(), from: a, to: b });
      continue;
    }
    const id = map.get(n.id);
    if (!id) continue;
    const root = !n.parent;
    const copy: BoardNode = { ...n, id, asset: n.asset ? { ...n.asset } : null, parent: n.parent ? map.get(n.parent) ?? null : null };
    delete copy.locked;
    if (root) {
      copy.x += offset.x;
      copy.y += offset.y;
    }
    added.push(copy);
  }
  return { added, roots: roots.map((id) => map.get(id)).filter((x): x is string => !!x) };
}

export function connectNodes(nodes: readonly BoardNode[], ids: readonly string[]): BoardNode[] | null {
  const tree = new Tree(nodes);
  const ends = ids.filter((id) => tree.byId.has(id));
  if (ends.length < 2) return null;
  const have = new Set(nodes.filter((n) => n.kind === 'arrow').map((n) => `${n.from}>${n.to}`));
  const made: BoardNode[] = [];
  for (let i = 0; i + 1 < ends.length; i++) {
    const key = `${ends[i]}>${ends[i + 1]}`;
    if (have.has(key)) continue;
    have.add(key);
    made.push({ id: newId(), kind: 'arrow', asset: null, text: '', x: 0, y: 0, width: 1, height: 1, rotation: 0, parent: null, from: ends[i], to: ends[i + 1] });
  }
  return made.length ? [...nodes, ...made] : null;
}

export function toggleLock(nodes: readonly BoardNode[], ids: readonly string[]): { nodes: BoardNode[]; locked: boolean } | null {
  const want = new Set(ids);
  const list = nodes.filter((n) => want.has(n.id) && n.kind !== 'arrow');
  if (!list.length) return null;
  const lock = list.some((n) => !n.locked);
  return {
    locked: lock,
    nodes: nodes.map((n) => {
      if (!want.has(n.id) || n.kind === 'arrow') return n;
      const copy = { ...n };
      if (lock) copy.locked = true;
      else delete copy.locked;
      return copy;
    }),
  };
}

export function unlockAll(nodes: readonly BoardNode[]): BoardNode[] | null {
  if (!nodes.some((n) => n.locked)) return null;
  return nodes.map((n) => {
    if (!n.locked) return n;
    const copy = { ...n };
    delete copy.locked;
    return copy;
  });
}

function clipToBox(from: Pt, to: Pt, b: Rect): Pt {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const hw = b.w / 2;
  const hh = b.h / 2;
  const k = Math.min(dx ? hw / Math.abs(dx) : Infinity, dy ? hh / Math.abs(dy) : Infinity);
  return k < 1 ? { x: from.x + dx * k, y: from.y + dy * k } : from;
}

export function arrowEnds(tree: Tree, n: BoardNode): { a: Pt; b: Pt } | null {
  const p = tree.byId.get(n.from ?? '');
  const q = tree.byId.get(n.to ?? '');
  if (!p || !q) return null;
  const bp = tree.bounds(p);
  const bq = tree.bounds(q);
  const cp = { x: bp.x + bp.w / 2, y: bp.y + bp.h / 2 };
  const cq = { x: bq.x + bq.w / 2, y: bq.y + bq.h / 2 };
  if (Math.hypot(cq.x - cp.x, cq.y - cp.y) < 1) return null;
  return { a: clipToBox(cp, cq, bp), b: clipToBox(cq, cp, bq) };
}

export function arrowAt(tree: Tree, p: Pt, tolerance: number): BoardNode | null {
  for (let i = tree.nodes.length - 1; i >= 0; i--) {
    const n = tree.nodes[i];
    if (n.kind !== 'arrow') continue;
    const e = arrowEnds(tree, n);
    if (!e) continue;
    const vx = e.b.x - e.a.x;
    const vy = e.b.y - e.a.y;
    const len = vx * vx + vy * vy || 1;
    const k = Math.max(0, Math.min(1, ((p.x - e.a.x) * vx + (p.y - e.a.y) * vy) / len));
    if (Math.hypot(e.a.x + vx * k - p.x, e.a.y + vy * k - p.y) <= tolerance) return n;
  }
  return null;
}
