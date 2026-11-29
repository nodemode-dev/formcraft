export const CANVAS_FORMAT = 1;
export const CANVAS_HISTORY_LIMIT = 64;
export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 10;
export const BRUSH_SIZE = { min: 1, max: 64, initial: 5 } as const;
export const ERASER_SIZE = { min: 1, max: 64, initial: 16 } as const;
export const MASK_SIZE = { min: 1, max: 100, initial: 30 } as const;
export const SHAPE_COLOUR = '#4d79b3';
export const PASTE_OFFSET_PX = 20;

export const BLANK_SIZES: ReadonlyArray<readonly [number, number]> = [
  [512, 512], [768, 768], [1024, 1024], [1536, 1536],
  [1280, 720], [1920, 1080], [2560, 1440],
  [720, 1280], [1080, 1920],
];

export type CanvasTool = 'select' | 'shape' | 'brush' | 'mask' | 'eraser';
export type ShapeKind = 'rect' | 'circle' | 'triangle';
export type CanvasAspect = '3:2' | '2:3' | '1:1';

export type CanvasBase =
  | { kind: 'media'; $media: string; width: number; height: number }
  | { kind: 'blank'; key: string; width: number; height: number };

interface NodeCommon {
  id: string;
  x: number;
  y: number;
  rotation: number;
  scaleX: number;
  scaleY: number;
  locked: boolean;
  hidden?: boolean;
  name?: string;
}

export interface ImageNode extends NodeCommon {
  kind: 'image';
  asset: { $media: string };
  width: number;
  height: number;
}

export interface LineNode extends NodeCommon {
  kind: 'line';
  points: number[];
  colour: string;
  size: number;
  opacity: number;
  erase: boolean;
}

export interface ShapeNode extends NodeCommon {
  kind: 'shape';
  shape: ShapeKind;
  width: number;
  height: number;
  fill: string;
}

export interface ModelView {
  scale: number;
  yaw: number;
  pitch: number;
  fov: number;
}

export interface ModelNode extends NodeCommon {
  kind: 'model';
  model: { $media: string };
  render: { $media: string };
  view: ModelView;
  width: number;
  height: number;
}

export type CanvasNode = ImageNode | LineNode | ShapeNode | ModelNode;

export interface MaskStroke {
  id: string;
  points: number[];
  size: number;
  mode: 'add' | 'erase';
}

export interface CanvasScene {
  nodes: CanvasNode[];
  mask: MaskStroke[];
}

export interface ResultBundle {
  id: string;
  jobId: string;
  status: 'pending' | 'done' | 'failed';
  count: number;
  media: string[];
  prompt: string;
  error: string | null;
  createdAt: string;
}

export interface CanvasDoc {
  format: typeof CANVAS_FORMAT;
  base: CanvasBase | null;
  scenes: Record<string, CanvasScene>;
  background: string;
  aspect: CanvasAspect;
  results: ResultBundle[];
}

export type CanvasEvents = {
  reset: [];
  base: [];
  scene: [];
  selection: [ids: readonly string[]];
  results: [];
  history: [];
  dirty: [dirty: boolean];
};
