import { DENSITY, type Density } from './types';

export const PAD = 24;
export const HEADER_H = 48;
export const HEADER_GAP = 20;
export const LANE_GAP = 28;
export const MIN_CARD_H = 48;
export const FOOT = 96;
export const BUFFER = 600;

export interface LaneInput {
  id: string | null;
  name: string;
  collapsed: boolean;
  total: number;
  items: ReadonlyArray<{ id: string; aspect: number }>;
}

export interface CardBox {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  col: number;
  lane: number;
  index: number;
}

export interface HeaderBox {
  lane: number;
  id: string | null;
  name: string;
  collapsed: boolean;
  count: number;
  total: number;
  y: number;
}

export interface Layout {
  width: number;
  height: number;
  columns: number;
  colWidth: number;
  gap: number;
  cards: CardBox[];
  headers: HeaderBox[];
}

export function columnsFor(inner: number, density: Density): number {
  const d = DENSITY[density];
  const raw = Math.floor((inner + d.gap) / (d.width + d.gap));
  return Math.min(d.max, Math.max(d.min, raw));
}

export function layoutBoard(width: number, density: Density, lanes: readonly LaneInput[], sectioned: boolean): Layout {
  const d = DENSITY[density];
  const inner = Math.max(80, width - PAD * 2);
  const columns = columnsFor(inner, density);
  const colWidth = Math.max(40, (inner - d.gap * (columns - 1)) / columns);
  const cards: CardBox[] = [];
  const headers: HeaderBox[] = [];
  let y = PAD;
  let index = 0;
  lanes.forEach((lane, li) => {
    if (sectioned) {
      headers.push({ lane: li, id: lane.id, name: lane.name, collapsed: lane.collapsed, count: lane.items.length, total: lane.total, y });
      y += HEADER_H + (lane.collapsed ? 0 : HEADER_GAP);
    }
    if (!lane.collapsed) {
      const heights = new Array<number>(columns).fill(0);
      for (const it of lane.items) {
        let c = 0;
        for (let k = 1; k < columns; k++) if (heights[k] < heights[c]) c = k;
        const h = Math.max(MIN_CARD_H, Math.round(colWidth * it.aspect));
        cards.push({ id: it.id, x: PAD + c * (colWidth + d.gap), y: y + heights[c], w: colWidth, h, col: c, lane: li, index: index++ });
        heights[c] += h + d.gap;
      }
      const tall = lane.items.length ? Math.max(...heights) - d.gap : 0;
      y += tall;
    }
    if (li < lanes.length - 1) y += sectioned ? LANE_GAP : 0;
  });
  return { width, height: y + FOOT, columns, colWidth, gap: d.gap, cards, headers };
}

export function visibleCards(layout: Layout, top: number, bottom: number): CardBox[] {
  const lo = top - BUFFER;
  const hi = bottom + BUFFER;
  return layout.cards.filter((c) => c.y + c.h >= lo && c.y <= hi);
}

export function nearestCard(cards: readonly CardBox[], from: CardBox, dx: number, dy: number): CardBox | null {
  const fx = from.x + from.w / 2;
  const fy = from.y + from.h / 2;
  let best: CardBox | null = null;
  let score = Infinity;
  for (const c of cards) {
    if (c.id === from.id) continue;
    const ox = c.x + c.w / 2 - fx;
    const oy = c.y + c.h / 2 - fy;
    const along = dx !== 0 ? ox * dx : oy * dy;
    if (along <= 1) continue;
    const across = Math.abs(dx !== 0 ? oy : ox);
    const s = along + across * 2;
    if (s < score) {
      score = s;
      best = c;
    }
  }
  return best;
}
