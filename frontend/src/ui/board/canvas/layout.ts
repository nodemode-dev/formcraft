import type { BoardNode } from '../../../engine/board/types';
import { Tree, unionRects } from './geom';
import { applyBox, groupNodes } from './ops';

export const ROW_HEIGHT = 180;
export const ROW_GAP = 8;
export const CLUSTER_FACTOR = 1.5;
const MIN_ROW_WIDTH = ROW_HEIGHT * 2;

export function pickTargets(nodes: readonly BoardNode[], selected: ReadonlySet<string>): string[] {
  const tree = new Tree(nodes);
  const free = tree.top.filter((n) => !n.locked);
  const chosen = free.filter((n) => selected.has(n.id));
  return (chosen.length >= 2 ? chosen : free).map((n) => n.id);
}

export function packCollage(nodes: readonly BoardNode[], targets: readonly string[]): BoardNode[] | null {
  if (targets.length < 2) return null;
  const tree = new Tree(nodes);
  const items = targets.map((id) => tree.byId.get(id)).filter((n): n is BoardNode => !!n);
  const box = unionRects(items.map((n) => tree.bounds(n)));
  if (!box || items.length < 2) return null;
  const centreOf = new Map(items.map((n) => {
    const b = tree.bounds(n);
    return [n.id, { x: b.x + b.w / 2, y: b.y + b.h / 2 }] as const;
  }));
  const ordered = items.slice().sort((a, b) => {
    const ca = centreOf.get(a.id)!;
    const cb = centreOf.get(b.id)!;
    const ra = Math.floor(ca.y / 120);
    const rb = Math.floor(cb.y / 120);
    return ra - rb || ca.x - cb.x;
  });
  const width = Math.max(box.w, MIN_ROW_WIDTH);
  const aspect = (n: BoardNode): number => (n.height > 0 ? n.width / n.height : 1) || 1;
  const placed = new Map<string, { x: number; y: number; width: number; height: number }>();
  let y = box.y;
  let row: BoardNode[] = [];
  let sum = 0;
  const flush = (h: number): void => {
    let x = box.x;
    for (const n of row) {
      const w = aspect(n) * h;
      placed.set(n.id, { x, y, width: w, height: h });
      x += w + ROW_GAP;
    }
    y += h + ROW_GAP;
    row = [];
    sum = 0;
  };
  for (const n of ordered) {
    row.push(n);
    sum += aspect(n);
    const natural = sum * ROW_HEIGHT + ROW_GAP * (row.length - 1);
    if (natural >= width) flush((width - ROW_GAP * (row.length - 1)) / sum);
  }
  if (row.length) flush(ROW_HEIGHT);
  let out = nodes.slice();
  for (const [id, p] of placed) out = applyBox(out, id, { ...p, rotation: 0 });
  return out;
}

export function autoGroup(nodes: readonly BoardNode[], targets: readonly string[]): { nodes: BoardNode[]; groups: number } | null {
  if (targets.length < 2) return null;
  const tree = new Tree(nodes);
  const items = targets.map((id) => tree.byId.get(id)).filter((n): n is BoardNode => !!n);
  if (items.length < 2) return null;
  const sizes = items.map((n) => Math.max(n.width, n.height)).sort((a, b) => a - b);
  const median = sizes[Math.floor(sizes.length / 2)];
  const eps = median * CLUSTER_FACTOR;
  const centres = items.map((n) => {
    const b = tree.bounds(n);
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  });
  const parent = items.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (Math.hypot(centres[i].x - centres[j].x, centres[i].y - centres[j].y) <= eps) parent[find(i)] = find(j);
    }
  }
  const clusters = new Map<number, string[]>();
  items.forEach((n, i) => {
    const r = find(i);
    const list = clusters.get(r);
    if (list) list.push(n.id);
    else clusters.set(r, [n.id]);
  });
  let out = nodes.slice();
  let groups = 0;
  for (const ids of clusters.values()) {
    if (ids.length < 2) continue;
    const g = groupNodes(out, ids);
    if (!g) continue;
    out = g.nodes;
    groups++;
  }
  return groups ? { nodes: out, groups } : null;
}
