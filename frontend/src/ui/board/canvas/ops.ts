import type { BoardNode } from '../../../engine/board/types';
import { GRID_STEP } from '../../../engine/board/types';
import { Tree, boundsOf, localMat, apply, unionRects, type Pt, type Rect } from './geom';
import { newId } from './ids';
import { TEXT_BASE_H, TEXT_BASE_W, TEXT_DEFAULT } from './text';

export const IMAGE_CAP = 480;
export const MIN_SIZE = 8;

export function capLongSide(w: number, h: number, cap = IMAGE_CAP): { w: number; h: number } {
  const longest = Math.max(w, h);
  if (!(longest > 0)) return { w: cap, h: cap };
  const k = longest > cap ? cap / longest : 1;
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

export function mediaNode(kind: 'image' | 'video', mediaId: string, natW: number | null, natH: number | null, centre: Pt): BoardNode {
  const { w, h } = capLongSide(natW && natW > 0 ? natW : 320, natH && natH > 0 ? natH : 240);
  return {
    id: newId(),
    kind,
    asset: { $media: mediaId },
    text: '',
    x: Math.round(centre.x - w / 2),
    y: Math.round(centre.y - h / 2),
    width: w,
    height: h,
    rotation: 0,
    parent: null,
  };
}

export function textNode(at: Pt, text = TEXT_DEFAULT): BoardNode {
  return { id: newId(), kind: 'text', asset: null, text, x: Math.round(at.x), y: Math.round(at.y), width: TEXT_BASE_W, height: TEXT_BASE_H, rotation: 0, parent: null };
}

export function removeWithDescendants(nodes: readonly BoardNode[], ids: ReadonlySet<string>): BoardNode[] {
  const tree = new Tree(nodes);
  const gone = new Set<string>();
  for (const id of ids) {
    const n = tree.byId.get(id);
    if (!n) continue;
    gone.add(id);
    for (const d of tree.descendants(id)) gone.add(d.id);
  }
  return nodes.filter((n) => !gone.has(n.id) && !(n.kind === 'arrow' && (gone.has(n.from ?? '') || gone.has(n.to ?? ''))));
}

export function applyBox(nodes: readonly BoardNode[], id: string, box: Partial<Pick<BoardNode, 'x' | 'y' | 'width' | 'height' | 'rotation'>>): BoardNode[] {
  const tree = new Tree(nodes);
  const cur = tree.byId.get(id);
  if (!cur) return nodes.slice();
  const width = box.width ?? cur.width;
  const height = box.height ?? cur.height;
  const sx = cur.width ? width / cur.width : 1;
  const sy = cur.height ? height / cur.height : 1;
  const scaled = new Set<string>();
  if (cur.kind === 'group' && (Math.abs(sx - 1) > 1e-9 || Math.abs(sy - 1) > 1e-9)) for (const d of tree.descendants(id)) scaled.add(d.id);
  return nodes.map((n) => {
    if (n.id === id) return { ...n, ...box, width, height };
    if (scaled.has(n.id)) return { ...n, x: n.x * sx, y: n.y * sy, width: n.width * sx, height: n.height * sy };
    return n;
  });
}

export function worldBox(tree: Tree, ids: Iterable<string>): Rect | null {
  const rects: Rect[] = [];
  for (const id of ids) {
    const n = tree.byId.get(id);
    if (n) rects.push(tree.bounds(n));
  }
  return unionRects(rects);
}

export function topLevelIds(nodes: readonly BoardNode[], ids: Iterable<string>): string[] {
  const tree = new Tree(nodes);
  const want = new Set(ids);
  return tree.top.filter((n) => want.has(n.id)).map((n) => n.id);
}

export function groupNodes(nodes: readonly BoardNode[], ids: Iterable<string>): { nodes: BoardNode[]; id: string } | null {
  const tree = new Tree(nodes);
  const want = new Set(ids);
  const members = tree.top.filter((n) => want.has(n.id));
  if (members.length < 2) return null;
  const box = unionRects(members.map((n) => tree.bounds(n)));
  if (!box) return null;
  const gid = newId();
  const memberIds = new Set(members.map((n) => n.id));
  let last = -1;
  const out: BoardNode[] = nodes.map((n, i) => {
    if (!memberIds.has(n.id)) return n;
    last = i;
    return { ...n, parent: gid, x: n.x - box.x, y: n.y - box.y };
  });
  const group: BoardNode = { id: gid, kind: 'group', asset: null, text: '', x: box.x, y: box.y, width: Math.max(1, box.w), height: Math.max(1, box.h), rotation: 0, parent: null };
  out.splice(last + 1, 0, group);
  return { nodes: out, id: gid };
}

export function ungroupNodes(nodes: readonly BoardNode[], ids: Iterable<string>): { nodes: BoardNode[]; ids: string[] } | null {
  const want = new Set(ids);
  const tree = new Tree(nodes);
  const groups = tree.top.filter((n) => n.kind === 'group' && want.has(n.id));
  if (!groups.length) return null;
  const released = new Map<string, BoardNode[]>();
  const freed: string[] = [];
  for (const g of groups) {
    const gm = localMat(g);
    const list: BoardNode[] = [];
    for (const c of tree.children(g.id)) {
      const centre = apply(gm, { x: c.x + c.width / 2, y: c.y + c.height / 2 });
      list.push({ ...c, parent: null, x: centre.x - c.width / 2, y: centre.y - c.height / 2, rotation: normaliseAngle(c.rotation + g.rotation) });
      freed.push(c.id);
    }
    released.set(g.id, list);
  }
  const moved = new Set(freed);
  const out: BoardNode[] = [];
  for (const n of nodes) {
    const rel = released.get(n.id);
    if (rel) out.push(...rel);
    else if (!moved.has(n.id)) out.push(n);
  }
  return { nodes: out, ids: freed };
}

export function normaliseAngle(deg: number): number {
  let a = deg % 360;
  if (a > 180) a -= 360;
  if (a <= -180) a += 360;
  return Math.round(a * 1000) / 1000;
}

export function fitToGrid(nodes: readonly BoardNode[], ids: ReadonlySet<string>): BoardNode[] {
  const tree = new Tree(nodes);
  const all = ids.size === 0;
  const topIds = new Set(tree.top.map((n) => n.id));
  return nodes.map((n) => {
    if (!topIds.has(n.id) || n.locked || (!all && !ids.has(n.id))) return n;
    return { ...n, x: Math.round(n.x / GRID_STEP) * GRID_STEP, y: Math.round(n.y / GRID_STEP) * GRID_STEP };
  });
}

export function nodeCentre(tree: Tree, n: BoardNode): Pt {
  const b = boundsOf(tree.corners(n));
  return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
}
