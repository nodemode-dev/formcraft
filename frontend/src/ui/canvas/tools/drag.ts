import type { Point } from '../../../engine/canvas/geometry';

export interface Drag {
  move(e: PointerEvent): void;
  up(e: PointerEvent): void;
  cancel(): void;
}

export interface DragEnv {
  at(e: { clientX: number; clientY: number }): Point;
}
