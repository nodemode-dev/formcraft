import type { BoardStore } from '../../engine/board/store';
import type { commands } from '../../engine/commands';
import type { toast } from '../toasts';

export const SLOT_NAMES = ['top', 'view', 'bottom', 'modal'] as const;

export type SlotName = (typeof SLOT_NAMES)[number];
export type Slots = Readonly<Record<SlotName, HTMLElement>>;

export interface BoardContext {
  readonly store: BoardStore;
  readonly host: HTMLElement;
  readonly slots: Slots;
  readonly toast: typeof toast;
  readonly commands: typeof commands;
}
