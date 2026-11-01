import { SENSOR_HEIGHT_MM, type AspectId } from '../../../engine/scene/types';

export interface Insets { top: number; right: number; bottom: number; left: number }
export interface Rect { x: number; y: number; width: number; height: number }

export const MIN_EDGE = 120;
export const FALLBACK_MARGIN = 16;
export const SIDE_RESERVE = 24;

export const fovFromFocal = (focalMm: number): number => (2 * Math.atan(SENSOR_HEIGHT_MM / (2 * focalMm)) * 180) / Math.PI;

export function aspectValue(id: AspectId): number {
  const [w, h] = id.split(':').map(Number);
  return w > 0 && h > 0 ? w / h : 16 / 9;
}

export function defaultInsets(record: boolean): Insets {
  return record
    ? { top: 76, right: SIDE_RESERVE, bottom: 152, left: SIDE_RESERVE }
    : { top: 124, right: SIDE_RESERVE, bottom: 88, left: SIDE_RESERVE };
}

export function fitFrame(aspect: number, width: number, height: number, insets: Insets): Rect {
  let left = insets.left;
  let right = insets.right;
  let top = insets.top;
  let bottom = insets.bottom;
  let availW = width - left - right;
  let availH = height - top - bottom;
  if (availW < MIN_EDGE || availH < MIN_EDGE) {
    left = right = top = bottom = FALLBACK_MARGIN;
    availW = width - 2 * FALLBACK_MARGIN;
    availH = height - 2 * FALLBACK_MARGIN;
  }
  availW = Math.max(1, availW);
  availH = Math.max(1, availH);
  const w = Math.min(availW, availH * aspect);
  const h = w / aspect;
  return { x: left + (availW - w) / 2, y: top + (availH - h) / 2, width: w, height: h };
}

export function sameRect(a: Rect | null, b: Rect | null): boolean {
  if (!a || !b) return a === b;
  return Math.abs(a.x - b.x) < 0.01 && Math.abs(a.y - b.y) < 0.01 && Math.abs(a.width - b.width) < 0.01 && Math.abs(a.height - b.height) < 0.01;
}
