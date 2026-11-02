import { applyMat, invertMat, type Mat, type Pt } from '../../../engine/edit/masks';
import { activeAt, drawOrder, placeElement, type Placement } from '../../../engine/edit/render/frame';
import { textBox } from '../../../engine/edit/render/text';
import { currentScene, patchById, sortedElements, withScene } from '../../../engine/edit/tracks';
import { setParamOp } from '../../../engine/edit/ops-key';
import type { EditDoc, EditElement, EditScene, Mask, RenderSurface, Tick } from '../../../engine/edit/types';

export interface Geo {
  el: EditElement;
  place: Placement;
}

export type HandleId = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export const HANDLES: ReadonlyArray<{ id: HandleId; dir: [number, number] }> = [
  { id: 'nw', dir: [-1, -1] },
  { id: 'n', dir: [0, -1] },
  { id: 'ne', dir: [1, -1] },
  { id: 'e', dir: [1, 0] },
  { id: 'se', dir: [1, 1] },
  { id: 's', dir: [0, 1] },
  { id: 'sw', dir: [-1, 1] },
  { id: 'w', dir: [-1, 0] },
];

export const CURSORS: Record<HandleId, string> = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
};

const HITTABLE = new Set(['video', 'image', 'text', 'sticker', 'graphic']);

export const isHittable = (el: EditElement): boolean => HITTABLE.has(el.kind);

export function geoOf(doc: EditDoc, el: EditElement, t: Tick, host: RenderSurface | null): Geo | null {
  if (!isHittable(el) || el.hidden || !activeAt(el, t)) return null;
  const cw = doc.canvas.width;
  const ch = doc.canvas.height;
  let natural: { w: number; h: number } | null = null;
  if (el.kind === 'video' || el.kind === 'image') natural = { w: el.width > 0 ? el.width : cw, h: el.height > 0 ? el.height : ch };
  else if (el.kind === 'text') {
    if (!host || !el.text.content.trim()) return null;
    const b = textBox(host, el.text, cw, ch);
    natural = { w: b.width, h: b.height };
  }
  const place = placeElement(doc, el, t, cw, ch, natural);
  return place ? { el, place } : null;
}

export function geoList(doc: EditDoc, scene: EditScene, t: Tick, host: RenderSurface | null): Geo[] {
  const out: Geo[] = [];
  for (const track of drawOrder(scene)) {
    if (track.hidden) continue;
    for (const el of sortedElements(track.elements)) {
      const g = geoOf(doc, el, t, host);
      if (g) out.push(g);
    }
  }
  return out;
}

export function inverse(m: Mat): Mat {
  return invertMat(m) ?? [1, 0, 0, 1, 0, 0];
}

export function localPoint(g: Geo, p: Pt): Pt {
  return applyMat(inverse(g.place.m), p);
}

export function pick(list: readonly Geo[], p: Pt): Geo | null {
  for (let i = list.length - 1; i >= 0; i -= 1) {
    const g = list[i];
    const l = localPoint(g, p);
    if (Math.abs(l.x) <= g.place.bw / 2 && Math.abs(l.y) <= g.place.bh / 2) return g;
  }
  return null;
}

export function corners(m: Mat, hw: number, hh: number): Pt[] {
  return [
    applyMat(m, { x: -hw, y: -hh }),
    applyMat(m, { x: hw, y: -hh }),
    applyMat(m, { x: hw, y: hh }),
    applyMat(m, { x: -hw, y: hh }),
  ];
}

export interface Box {
  l: number;
  t: number;
  r: number;
  b: number;
}

export function boundsOf(points: readonly Pt[]): Box {
  let l = Infinity;
  let t = Infinity;
  let r = -Infinity;
  let b = -Infinity;
  for (const p of points) {
    l = Math.min(l, p.x);
    r = Math.max(r, p.x);
    t = Math.min(t, p.y);
    b = Math.max(b, p.y);
  }
  return { l, t, r, b };
}

export function unitScale(m: Mat): number {
  return Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])) || 1;
}

export function patchEl(doc: EditDoc, id: string, fn: (el: EditElement) => EditElement): EditDoc {
  return withScene(doc, patchById(currentScene(doc), id, fn));
}

export function setProps(doc: EditDoc, id: string, props: Record<string, number>, at: Tick): EditDoc {
  let out = doc;
  for (const [k, v] of Object.entries(props)) out = setParamOp(out, id, k, v, at);
  return out;
}

export function withMask(doc: EditDoc, id: string, mask: Mask): EditDoc {
  return patchEl(doc, id, (e) => ({ ...e, mask }));
}

export function distToSegment(p: Pt, a: Pt, b: Pt): { d: number; k: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const k = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return { d: Math.hypot(p.x - (a.x + dx * k), p.y - (a.y + dy * k)), k };
}
