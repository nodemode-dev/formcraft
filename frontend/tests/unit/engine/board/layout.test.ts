import { describe, expect, it } from 'vitest';
import {
  BUFFER,
  FOOT,
  HEADER_GAP,
  HEADER_H,
  LANE_GAP,
  MIN_CARD_H,
  PAD,
  columnsFor,
  layoutBoard,
  nearestCard,
  visibleCards,
  type CardBox,
  type LaneInput,
} from '@src/engine/board/layout';

function lane(ids: string[], aspect = 1, over: Partial<LaneInput> = {}): LaneInput {
  return { id: 'l', name: 'Lane', collapsed: false, total: ids.length, items: ids.map((id) => ({ id, aspect })), ...over };
}

function box(id: string, x: number, y: number, w = 100, h = 100): CardBox {
  return { id, x, y, w, h, col: 0, lane: 0, index: 0 };
}

describe('columnsFor', () => {
  it('fits as many columns as the width allows', () => {
    expect(columnsFor(652, 'cozy')).toBe(2);
    expect(columnsFor(1000, 'cozy')).toBe(4);
  });

  it('never goes below the density minimum', () => {
    expect(columnsFor(10, 'cozy')).toBe(1);
    expect(columnsFor(10, 'compact')).toBe(2);
  });

  it('never goes above the density maximum', () => {
    expect(columnsFor(100000, 'compact')).toBe(14);
    expect(columnsFor(100000, 'comfortable')).toBe(8);
  });

  it('uses more columns for a denser setting at the same width', () => {
    const w = 1200;
    expect(columnsFor(w, 'compact')).toBeGreaterThan(columnsFor(w, 'cozy'));
    expect(columnsFor(w, 'cozy')).toBeGreaterThan(columnsFor(w, 'comfortable'));
  });
});

describe('layoutBoard', () => {
  it('lays cards out in columns with equal widths that fill the inner width', () => {
    const l = layoutBoard(700, 'cozy', [lane(['a', 'b'])], false);
    expect(l.columns).toBe(2);
    expect(l.colWidth).toBe(319);
    expect(l.cards.map((c) => [c.id, c.x, c.y, c.w, c.h, c.col])).toEqual([
      ['a', PAD, PAD, 319, 319, 0],
      ['b', PAD + 319 + 14, PAD, 319, 319, 1],
    ]);
    const right = l.cards[1].x + l.cards[1].w;
    expect(right).toBe(700 - PAD);
  });

  it('puts each new card in the shortest column', () => {
    const l = layoutBoard(700, 'cozy', [lane(['a', 'b', 'c'])], false);
    const c = l.cards[2];
    expect(c.col).toBe(0);
    expect(c.y).toBe(PAD + 319 + 14);
  });

  it('breaks height ties toward the leftmost column', () => {
    const l = layoutBoard(1000, 'cozy', [lane(['a', 'b', 'c', 'd', 'e'])], false);
    expect(l.columns).toBeGreaterThanOrEqual(3);
    expect(l.cards.slice(0, l.columns).map((c) => c.col)).toEqual([...Array(l.columns).keys()]);
    expect(l.cards[l.columns].col).toBe(0);
  });

  it('balances columns for mixed aspect ratios', () => {
    const items = [
      { id: 'tall', aspect: 2 },
      { id: 's1', aspect: 0.5 },
      { id: 's2', aspect: 0.5 },
    ];
    const l = layoutBoard(700, 'cozy', [{ id: 'l', name: 'L', collapsed: false, total: 3, items }], false);
    expect(l.cards[0].col).toBe(0);
    expect(l.cards[1].col).toBe(1);
    expect(l.cards[2].col).toBe(1);
  });

  it('keeps a minimum card height for very flat items', () => {
    const l = layoutBoard(700, 'cozy', [lane(['a'], 0.01)], false);
    expect(l.cards[0].h).toBe(MIN_CARD_H);
  });

  it('computes the total height from the tallest column plus the footer', () => {
    const l = layoutBoard(700, 'cozy', [lane(['a', 'b', 'c'])], false);
    expect(l.height).toBe(PAD + (319 + 14 + 319) + FOOT);
  });

  it('is just padding and footer for an empty board', () => {
    const l = layoutBoard(700, 'cozy', [], false);
    expect(l.cards).toEqual([]);
    expect(l.headers).toEqual([]);
    expect(l.height).toBe(PAD + FOOT);
    const e = layoutBoard(700, 'cozy', [lane([])], false);
    expect(e.height).toBe(PAD + FOOT);
  });

  it('survives a window narrower than a card', () => {
    const l = layoutBoard(0, 'cozy', [lane(['a'])], false);
    expect(l.columns).toBe(1);
    expect(l.colWidth).toBe(80);
    expect(l.width).toBe(0);
    const t = layoutBoard(-500, 'compact', [lane(['a', 'b'])], false);
    expect(t.cards.every((c) => Number.isFinite(c.x) && c.w >= 40)).toBe(true);
  });

  it('adds a header per lane when sectioned and pushes cards below it', () => {
    const l = layoutBoard(700, 'cozy', [lane(['a'], 1, { name: 'One', total: 9 })], true);
    expect(l.headers).toEqual([{ lane: 0, id: 'l', name: 'One', collapsed: false, count: 1, total: 9, y: PAD }]);
    expect(l.cards[0].y).toBe(PAD + HEADER_H + HEADER_GAP);
  });

  it('spaces sectioned lanes by the lane gap and none when not sectioned', () => {
    const lanes = [lane(['a']), lane(['b'], 1, { id: 'm' })];
    const sec = layoutBoard(700, 'cozy', lanes, true);
    const flat = layoutBoard(700, 'cozy', lanes, false);
    expect(sec.cards[1].y).toBe(PAD + HEADER_H + HEADER_GAP + 319 + LANE_GAP + HEADER_H + HEADER_GAP);
    expect(flat.cards[1].y).toBe(PAD + 319);
    expect(flat.headers).toEqual([]);
  });

  it('collapsed lanes keep their header but drop their cards', () => {
    const lanes = [lane(['a', 'b'], 1, { collapsed: true }), lane(['c'], 1, { id: 'm' })];
    const l = layoutBoard(700, 'cozy', lanes, true);
    expect(l.headers).toHaveLength(2);
    expect(l.headers[0].collapsed).toBe(true);
    expect(l.headers[0].count).toBe(2);
    expect(l.cards.map((c) => c.id)).toEqual(['c']);
    expect(l.headers[1].y).toBe(PAD + HEADER_H + LANE_GAP);
  });

  it('numbers cards across lanes in order and records their lane', () => {
    const lanes = [lane(['a', 'b']), lane(['c'], 1, { id: 'm' })];
    const l = layoutBoard(700, 'cozy', lanes, true);
    expect(l.cards.map((c) => [c.id, c.index, c.lane])).toEqual([['a', 0, 0], ['b', 1, 0], ['c', 2, 1]]);
  });

  it('never overlaps cards in one column', () => {
    const items = Array.from({ length: 40 }, (_, i) => ({ id: `i${i}`, aspect: 0.3 + (i % 7) * 0.4 }));
    const l = layoutBoard(900, 'compact', [{ id: 'l', name: 'L', collapsed: false, total: 40, items }], false);
    const byCol = new Map<number, CardBox[]>();
    for (const c of l.cards) byCol.set(c.col, [...(byCol.get(c.col) ?? []), c]);
    for (const list of byCol.values()) {
      for (let i = 1; i < list.length; i++) expect(list[i].y).toBeGreaterThanOrEqual(list[i - 1].y + list[i - 1].h);
    }
    const maxBottom = Math.max(...l.cards.map((c) => c.y + c.h));
    expect(l.height).toBeGreaterThanOrEqual(maxBottom + FOOT);
  });
});

describe('visibleCards', () => {
  const cards = [box('a', 0, 0, 100, 100), box('b', 0, 1000, 100, 100), box('c', 0, 5000, 100, 100)];
  const layout = { width: 0, height: 0, columns: 1, colWidth: 100, gap: 0, cards, headers: [] };

  it('keeps cards in the viewport and within the buffer around it', () => {
    expect(visibleCards(layout, 0, 500).map((c) => c.id)).toEqual(['a', 'b']);
  });

  it('drops cards beyond the buffer', () => {
    expect(visibleCards(layout, 4800, 5200).map((c) => c.id)).toEqual(['c']);
    expect(visibleCards(layout, 0, 100).map((c) => c.id)).toEqual(['a']);
  });

  it('includes a card whose edge sits exactly on the buffer line', () => {
    expect(visibleCards(layout, 1100 + BUFFER, 1100 + BUFFER + 10).map((c) => c.id)).toContain('b');
    expect(visibleCards(layout, 1101 + BUFFER, 1101 + BUFFER + 10).map((c) => c.id)).not.toContain('b');
  });
});

describe('nearestCard', () => {
  const from = box('from', 0, 0);
  const right = box('right', 200, 0);
  const diag = box('diag', 120, 300);
  const below = box('below', 0, 220);
  const cards = [from, right, diag, below];

  it('moves right to the card on the same row', () => {
    expect(nearestCard(cards, from, 1, 0)?.id).toBe('right');
  });

  it('moves down to the card straight below rather than the diagonal one', () => {
    expect(nearestCard(cards, from, 0, 1)?.id).toBe('below');
  });

  it('ignores cards behind the direction of travel', () => {
    expect(nearestCard(cards, right, 1, 0)).toBeNull();
    expect(nearestCard(cards, from, -1, 0)).toBeNull();
    expect(nearestCard(cards, from, 0, -1)).toBeNull();
  });

  it('penalises sideways offset so a farther aligned card beats a nearer misaligned one', () => {
    const misaligned = box('mis', 150, 200);
    const aligned = box('al', 0, 400);
    expect(nearestCard([from, misaligned, aligned], from, 0, 1)?.id).toBe('al');
  });

  it('never returns the card itself and handles an empty list', () => {
    expect(nearestCard([from], from, 1, 0)).toBeNull();
    expect(nearestCard([], from, 1, 0)).toBeNull();
  });
});
