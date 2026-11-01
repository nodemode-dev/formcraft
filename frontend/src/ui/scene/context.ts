import type { commands } from '../../engine/commands';
import type { EditorState } from '../../engine/scene/editor-state';
import type { SceneStore } from '../../engine/scene/store';
import type { toast } from '../toasts';
import type { KitApi } from './contract';
import type { SceneView } from './view';

export const SLOT_NAMES = ['top-left', 'top-centre', 'top-right', 'left', 'bottom', 'bottom-right', 'frame', 'overlay', 'modal'] as const;

export type SlotName = (typeof SLOT_NAMES)[number];
export type Slots = Readonly<Record<SlotName, HTMLElement>>;

export interface SceneShell {
  readonly host: HTMLElement;
  readonly root: HTMLElement;
  readonly stage: HTMLElement;
  readonly top: HTMLElement;
  readonly slots: Slots;
}

export interface SceneContext {
  readonly store: SceneStore;
  readonly editor: EditorState;
  readonly view: SceneView;
  readonly kit: KitApi;
  readonly slots: Slots;
  readonly host: HTMLElement;
  readonly toast: typeof toast;
  readonly commands: typeof commands;
}
