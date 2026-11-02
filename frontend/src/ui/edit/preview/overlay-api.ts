import type { Pt } from '../../../engine/edit/masks';
import type { EditStore } from '../../../engine/edit/store';
import type { Tick } from '../../../engine/edit/types';
import type { Geo } from './geometry';
import type { Stage } from './stage';

export interface Seg {
  a: Pt;
  b: Pt;
}

export interface Colors {
  accent: string;
  handle: string;
  line: string;
  guide: string;
  snap: string;
}

export interface Screen {
  x: number;
  y: number;
}

export interface Gestured {
  preview(fn: (d: import('../../../engine/edit/types').EditDoc) => import('../../../engine/edit/types').EditDoc): void;
}

export interface OverlayApi {
  readonly store: EditStore;
  readonly stage: Stage;
  at(): Tick;
  geo(id: string): Geo | null;
  start(label: string, sp0: Screen, update: (p: Pt, sp: Screen, e: PointerEvent, g: Gestured) => void): void;
  segments(list: Seg[]): void;
  draw(): void;
}
