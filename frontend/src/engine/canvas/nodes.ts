import { SHAPE_COLOUR, type ImageNode, type LineNode, type MaskStroke, type ModelNode, type ModelView, type ShapeKind, type ShapeNode, type TextNode } from './types';
import { DEFAULT_MODEL_VIEW } from './doc';
import { newId } from '../scene/ids';
import type { Rect } from './geometry';

const common = (r: Pick<Rect, 'x' | 'y'>) => ({ id: newId(), x: r.x, y: r.y, rotation: 0, scaleX: 1, scaleY: 1, locked: false });

export function newImageNode(media: string, rect: Rect): ImageNode {
  return { ...common(rect), kind: 'image', asset: { $media: media }, width: rect.width, height: rect.height };
}

export function newShapeNode(shape: ShapeKind, rect: Rect, fill: string = SHAPE_COLOUR): ShapeNode {
  return { ...common(rect), kind: 'shape', shape, width: rect.width, height: rect.height, fill };
}

export function newLineNode(points: number[], style: { colour: string; size: number; opacity?: number; erase?: boolean }): LineNode {
  return { ...common({ x: 0, y: 0 }), kind: 'line', points: [...points], colour: style.colour, size: style.size, opacity: style.opacity ?? 1, erase: style.erase === true };
}

export function newModelNode(model: string, render: string, rect: Rect, view: ModelView = DEFAULT_MODEL_VIEW): ModelNode {
  return { ...common(rect), kind: 'model', model: { $media: model }, render: { $media: render }, view: { ...view }, width: rect.width, height: rect.height };
}

export function newMaskStroke(points: number[], size: number, mode: 'add' | 'erase'): MaskStroke {
  return { id: newId(), points: [...points], size, mode };
}

export function newTextNode(at: Pick<Rect, 'x' | 'y'>, style: Pick<TextNode, 'font' | 'size' | 'weight' | 'colour' | 'align' | 'lineHeight'>): TextNode {
  return { ...common(at), kind: 'text', text: '', ...style, width: 1, height: style.size * style.lineHeight };
}

export function newRegionNode(points: readonly number[], style: { fill: string; feather?: number; invert?: boolean; erase?: boolean }): ShapeNode | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i + 1 < points.length; i += 2) {
    x0 = Math.min(x0, points[i]);
    x1 = Math.max(x1, points[i]);
    y0 = Math.min(y0, points[i + 1]);
    y1 = Math.max(y1, points[i + 1]);
  }
  if (points.length < 6 || !Number.isFinite(x0)) return null;
  const local = points.map((v, i) => (i % 2 ? v - y0 : v - x0));
  const node: ShapeNode = { ...common({ x: x0, y: y0 }), kind: 'shape', shape: 'polygon', width: x1 - x0, height: y1 - y0, fill: style.fill, points: local };
  if (style.feather && style.feather > 0) node.feather = style.feather;
  if (style.invert) node.invert = true;
  if (style.erase) node.erase = true;
  return node;
}
