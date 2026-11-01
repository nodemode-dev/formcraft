import { SHAPE_COLOUR, type ImageNode, type LineNode, type MaskStroke, type ModelNode, type ModelView, type ShapeKind, type ShapeNode } from './types';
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
