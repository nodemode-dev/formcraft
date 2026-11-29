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

export type CanvasTool = 'select' | 'shape' | 'brush' | 'mask' | 'eraser' | 'text' | 'eyedropper' | 'crop' | 'marquee' | 'lasso';
export type ShapeKind = 'rect' | 'circle' | 'triangle' | 'polygon';
export type CanvasAspect = '3:2' | '2:3' | '1:1';
export type BlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten';
export const BLEND_MODES: readonly BlendMode[] = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten'];
export type TextAlign = 'left' | 'center' | 'right';
export const TEXT_FONTS: readonly string[] = ['Inter', 'JetBrains Mono'];
export const TEXT_WEIGHTS: Readonly<Record<string, readonly number[]>> = { Inter: [400, 500, 600], 'JetBrains Mono': [400, 700] };
export const TEXT_SIZE = { min: 6, max: 512, initial: 48 } as const;
export const FEATHER_MAX = 200;

export interface CanvasRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CanvasFrame {
  width: number;
  height: number;
  content: CanvasRect;
}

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
  alpha?: number;
  blend?: BlendMode;
  group?: string;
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
  points?: number[];
  feather?: number;
  invert?: boolean;
  erase?: boolean;
}

export interface TextNode extends NodeCommon {
  kind: 'text';
  text: string;
  font: string;
  size: number;
  weight: number;
  colour: string;
  align: TextAlign;
  lineHeight: number;
  width: number;
  height: number;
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

export type CanvasNode = ImageNode | LineNode | ShapeNode | ModelNode | TextNode;

export interface MaskStroke {
  id: string;
  points: number[];
  size: number;
  mode: 'add' | 'erase';
  fill?: boolean;
  invert?: boolean;
  feather?: number;
}

export interface CanvasScene {
  nodes: CanvasNode[];
  mask: MaskStroke[];
  frame?: CanvasFrame;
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
