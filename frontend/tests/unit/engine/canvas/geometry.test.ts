import { describe, expect, it } from 'vitest';
import {
  clampRectToCanvas,
  constrainSquare,
  cycleShape,
  fitView,
  hitNode,
  hitTest,
  insideCanvas,
  isSizedTool,
  nodeBounds,
  nodeCorners,
  normaliseRect,
  placeAt,
  placeFit,
  rectsIntersect,
  sizeRange,
  stepSize,
  toLocal,
  toWorld,
  unionBounds,
} from '@src/engine/canvas/geometry';
import type { CanvasNode } from '@src/engine/canvas/types';

function base(over: Record<string, unknown>): CanvasNode {
  return { id: 'n', x: 0, y: 0, rotation: 0, scaleX: 1, scaleY: 1, locked: false, ...over } as unknown as CanvasNode;
}

const rect = (over: Record<string, unknown> = {}) => base({ kind: 'shape', shape: 'rect', width: 100, height: 50, fill: '#fff', ...over });
const line = (points: number[], over: Record<string, unknown> = {}) => base({ kind: 'line', points, colour: '#000', size: 10, opacity: 1, erase: false, ...over });

describe('tools and shapes', () => {
  it('cycles rect, circle, triangle and back, starting from nothing', () => {
    expect(cycleShape(null)).toBe('rect');
    expect(cycleShape('rect')).toBe('circle');
    expect(cycleShape('circle')).toBe('triangle');
    expect(cycleShape('triangle')).toBe('rect');
  });

  it('knows which tools have a size', () => {
    expect(isSizedTool('brush')).toBe(true);
    expect(isSizedTool('eraser')).toBe(true);
    expect(isSizedTool('mask')).toBe(true);
    expect(isSizedTool('select')).toBe(false);
    expect(isSizedTool('shape')).toBe(false);
  });

  it('steps a tool size by two and clamps to the tool range', () => {
    expect(stepSize('brush', 10, 1)).toBe(12);
    expect(stepSize('brush', 10, -1)).toBe(8);
    expect(stepSize('brush', 5, -1, 5)).toBe(sizeRange('brush').min);
    expect(stepSize('brush', sizeRange('brush').max, 1)).toBe(sizeRange('brush').max);
    expect(stepSize('mask', sizeRange('mask').max - 1, 1)).toBe(sizeRange('mask').max);
  });

  it('rounds the current size before stepping and leaves unsized tools alone', () => {
    expect(stepSize('eraser', 5.4, 1)).toBe(7);
    expect(stepSize('select', 33, 1)).toBe(33);
    expect(stepSize('shape', 33, -1)).toBe(33);
  });
});

describe('local and world coordinates', () => {
  it('applies scale, rotation and translation', () => {
    const n = rect({ x: 10, y: 20, rotation: 90, scaleX: 2, scaleY: 3 });
    const p = toWorld(n, 5, 1);
    expect(p.x).toBeCloseTo(10 - 3, 9);
    expect(p.y).toBeCloseTo(20 + 10, 9);
  });

  it('round trips local to world and back for rotated, scaled nodes', () => {
    const n = rect({ x: -30, y: 44, rotation: 37, scaleX: 1.5, scaleY: 0.5 });
    for (const [lx, ly] of [[0, 0], [10, 20], [-5, 7.5], [100, 50]]) {
      const w = toWorld(n, lx, ly);
      const l = toLocal(n, w.x, w.y);
      expect(l.x).toBeCloseTo(lx, 9);
      expect(l.y).toBeCloseTo(ly, 9);
    }
  });

  it('gives the four corners of a rectangle in order', () => {
    expect(nodeCorners(rect({ x: 5, y: 5 }))).toEqual([
      { x: 5, y: 5 },
      { x: 105, y: 5 },
      { x: 105, y: 55 },
      { x: 5, y: 55 },
    ]);
  });

  it('gives line vertices instead of corners', () => {
    const pts = nodeCorners(line([0, 0, 10, 0, 10, 10, 99], { x: 1, y: 1 }));
    expect(pts).toEqual([{ x: 1, y: 1 }, { x: 11, y: 1 }, { x: 11, y: 11 }]);
  });
});

describe('bounds', () => {
  it('bounds an axis aligned node exactly', () => {
    expect(nodeBounds(rect({ x: 10, y: 20 }))).toEqual({ x: 10, y: 20, width: 100, height: 50 });
  });

  it('bounds a node rotated a quarter turn', () => {
    const b = nodeBounds(rect({ rotation: 90 }));
    expect(b.x).toBeCloseTo(-50, 9);
    expect(b.y).toBeCloseTo(0, 9);
    expect(b.width).toBeCloseTo(50, 9);
    expect(b.height).toBeCloseTo(100, 9);
  });

  it('bounds a flipped node with negative scale', () => {
    const b = nodeBounds(rect({ scaleX: -1 }));
    expect(b.x).toBeCloseTo(-100, 9);
    expect(b.width).toBeCloseTo(100, 9);
  });

  it('pads a line by half its stroke size', () => {
    expect(nodeBounds(line([0, 0, 100, 0]))).toEqual({ x: -5, y: -5, width: 110, height: 10 });
  });

  it('gives a zero size box at the origin for a line without points', () => {
    expect(nodeBounds(line([], { x: 7, y: 9 }))).toEqual({ x: 7, y: 9, width: 0, height: 0 });
  });

  it('unions several nodes and returns null for none', () => {
    expect(unionBounds([])).toBeNull();
    const u = unionBounds([rect({ x: 0, y: 0 }), rect({ x: 200, y: 100 })]);
    expect(u).toEqual({ x: 0, y: 0, width: 300, height: 150 });
  });

  it('tests rectangle overlap including touching edges', () => {
    const a = { x: 0, y: 0, width: 10, height: 10 };
    expect(rectsIntersect(a, { x: 5, y: 5, width: 10, height: 10 })).toBe(true);
    expect(rectsIntersect(a, { x: 10, y: 0, width: 5, height: 5 })).toBe(true);
    expect(rectsIntersect(a, { x: 11, y: 0, width: 5, height: 5 })).toBe(false);
    expect(rectsIntersect(a, { x: 0, y: -20, width: 5, height: 19 })).toBe(false);
  });
});

describe('hit testing', () => {
  it('hits inside a rectangle and misses outside', () => {
    const n = rect();
    expect(hitNode(n, 50, 25)).toBe(true);
    expect(hitNode(n, 0, 0)).toBe(true);
    expect(hitNode(n, 101, 25)).toBe(false);
    expect(hitNode(n, 50, -1)).toBe(false);
  });

  it('widens the target by the tolerance', () => {
    expect(hitNode(rect(), 105, 25)).toBe(false);
    expect(hitNode(rect(), 105, 25, 6)).toBe(true);
  });

  it('follows rotation and scale', () => {
    const n = rect({ scaleX: 2, x: 10 });
    expect(hitNode(n, 205, 25)).toBe(true);
    expect(hitNode(n, 215, 25)).toBe(false);
    const r = rect({ rotation: 90 });
    expect(hitNode(r, -25, 50)).toBe(true);
    expect(hitNode(r, 25, 50)).toBe(false);
  });

  it('uses the ellipse for circles so corners miss', () => {
    const c = rect({ shape: 'circle', width: 100, height: 100 });
    expect(hitNode(c, 50, 50)).toBe(true);
    expect(hitNode(c, 5, 5)).toBe(false);
    expect(hitNode(c, 5, 5, 20)).toBe(true);
  });

  it('refuses a degenerate circle', () => {
    expect(hitNode(rect({ shape: 'circle', width: 0, height: 0 }), 0, 0)).toBe(false);
  });

  it('uses the triangle outline with the apex on top', () => {
    const t = rect({ shape: 'triangle', width: 100, height: 100 });
    expect(hitNode(t, 50, 5)).toBe(true);
    expect(hitNode(t, 10, 10)).toBe(false);
    expect(hitNode(t, 10, 99)).toBe(true);
    expect(hitNode(t, 50, 101)).toBe(false);
  });

  it('hits a line near a segment by its stroke width', () => {
    const l = line([0, 0, 100, 0]);
    expect(hitNode(l, 50, 4)).toBe(true);
    expect(hitNode(l, 50, 6)).toBe(false);
    expect(hitNode(l, 50, 6, 2)).toBe(true);
    expect(hitNode(l, 104, 0)).toBe(true);
    expect(hitNode(l, 120, 0)).toBe(false);
  });

  it('never hits an eraser stroke', () => {
    expect(hitNode(line([0, 0, 100, 0], { erase: true }), 50, 0)).toBe(false);
  });

  it('does not hit a line with a single point', () => {
    expect(hitNode(line([5, 5]), 5, 5)).toBe(false);
  });

  it('returns the topmost node under the point', () => {
    const a = rect({ id: 'a' });
    const b = rect({ id: 'b' });
    const c = rect({ id: 'c', x: 500 });
    expect(hitTest([a, b, c], 10, 10)?.id).toBe('b');
    expect(hitTest([a, b, c], 510, 10)?.id).toBe('c');
    expect(hitTest([a, b, c], 300, 300)).toBeNull();
    expect(hitTest([], 0, 0)).toBeNull();
  });
});

describe('rectangle helpers', () => {
  it('normalises any drag direction', () => {
    expect(normaliseRect({ x: 10, y: 40 }, { x: 4, y: 5 })).toEqual({ x: 4, y: 5, width: 6, height: 35 });
    expect(normaliseRect({ x: 1, y: 1 }, { x: 1, y: 1 })).toEqual({ x: 1, y: 1, width: 0, height: 0 });
  });

  it('clamps a rectangle to the canvas', () => {
    expect(clampRectToCanvas({ x: -10, y: -10, width: 50, height: 50 }, 100, 100)).toEqual({ x: 0, y: 0, width: 40, height: 40 });
    expect(clampRectToCanvas({ x: 80, y: 90, width: 50, height: 50 }, 100, 100)).toEqual({ x: 80, y: 90, width: 20, height: 10 });
  });

  it('gives an empty rectangle when fully outside the canvas', () => {
    const r = clampRectToCanvas({ x: 200, y: 200, width: 10, height: 10 }, 100, 100);
    expect(r.width).toBe(0);
    expect(r.height).toBe(0);
  });

  it('constrains a drag to a square in every quadrant', () => {
    expect(constrainSquare({ x: 0, y: 0 }, { x: 10, y: 30 })).toEqual({ x: 30, y: 30 });
    expect(constrainSquare({ x: 0, y: 0 }, { x: -40, y: 10 })).toEqual({ x: -40, y: 40 });
    expect(constrainSquare({ x: 5, y: 5 }, { x: 1, y: -20 })).toEqual({ x: -20, y: -20 });
  });

  it('tests whether a point is inside the canvas, edges included', () => {
    expect(insideCanvas({ x: 0, y: 0 }, 10, 10)).toBe(true);
    expect(insideCanvas({ x: 10, y: 10 }, 10, 10)).toBe(true);
    expect(insideCanvas({ x: -0.1, y: 5 }, 10, 10)).toBe(false);
    expect(insideCanvas({ x: 5, y: 10.1 }, 10, 10)).toBe(false);
  });
});

describe('placement and view fitting', () => {
  it('shrinks a large image to 85 percent of the canvas and centres it', () => {
    const r = placeFit(2000, 1000, 1000, 1000);
    expect(r).toEqual({ x: 75, y: 287.5, width: 850, height: 425 });
  });

  it('never enlarges a small image', () => {
    expect(placeFit(100, 50, 1000, 1000)).toEqual({ x: 450, y: 475, width: 100, height: 50 });
  });

  it('treats zero or negative natural sizes as one pixel', () => {
    const r = placeFit(0, -5, 100, 100);
    expect(r.width).toBe(1);
    expect(r.height).toBe(1);
  });

  it('places an image centred on a point and caps its width', () => {
    expect(placeAt(1024, 512, { x: 0, y: 0 })).toEqual({ x: -256, y: -128, width: 512, height: 256 });
    expect(placeAt(100, 100, { x: 200, y: 200 })).toEqual({ x: 150, y: 150, width: 100, height: 100 });
    expect(placeAt(1000, 1000, { x: 0, y: 0 }, 100).width).toBe(100);
  });

  it('fits the canvas into the view with padding and centres it', () => {
    const v = fitView(1000, 500, 500, 500);
    expect(v.zoom).toBeCloseTo(0.42, 9);
    expect(v.x).toBeCloseTo(40, 9);
    expect(v.y).toBeCloseTo(145, 9);
  });

  it('does not zoom in past one hundred percent for small canvases', () => {
    const v = fitView(100, 100, 2000, 2000);
    expect(v.zoom).toBe(1);
    expect(v.x).toBe(950);
    expect(v.y).toBe(950);
  });

  it('clamps the zoom to the limits and survives a tiny view', () => {
    expect(fitView(10000, 10000, 20, 20).zoom).toBe(0.1);
    const v = fitView(100, 100, 0, 0);
    expect(Number.isFinite(v.zoom)).toBe(true);
    expect(v.zoom).toBe(0.1);
  });
});
