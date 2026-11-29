import type { commands } from '../../engine/commands';
import type { CanvasStore } from '../../engine/canvas/store';
import type { toast } from '../toasts';
import type { BakeOptions, BakeResult } from './stage/bake';
import type { CanvasStage } from './stage/stage';
import type { ToolState } from './tools/state';
import type { TextController } from './tools/text';
import type { RegionController } from './tools/region';
import type { CropController } from './tools/crop';

export const SLOT_NAMES = ['left', 'right', 'bottom', 'top', 'modal', 'overlay'] as const;

export type SlotName = (typeof SLOT_NAMES)[number];
export type Slots = Readonly<Record<SlotName, HTMLElement>>;

export type { BakeOptions, BakeResult };

export interface CanvasContext {
  readonly store: CanvasStore;
  readonly stage: CanvasStage;
  readonly tools: ToolState;
  readonly host: HTMLElement;
  readonly root: HTMLElement;
  readonly slots: Slots;
  readonly toast: typeof toast;
  readonly commands: typeof commands;
  bake(opts?: BakeOptions): Promise<BakeResult>;
  maskCapable: () => boolean;
  capabilityChanged(): void;
  edit3dOpen: () => boolean;
  busy: () => boolean;
  commit3d?: () => void;
  removeBackground?: (nodeId: string) => void | Promise<void>;
  uploadImages?: () => void;
  resetCanvas?: () => void;
  edit?: EditTools;
}

export interface EditTools {
  readonly text: TextController;
  readonly region: RegionController;
  readonly crop: CropController;
}
