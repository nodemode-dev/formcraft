import { markDropRow, rowAt } from '../timeline';

export function rowUnder(x: number, y: number): { objectId: string; time: number } | null {
  try {
    return rowAt(x, y);
  } catch {
    return null;
  }
}

export function markRow(objectId: string | null): void {
  try {
    markDropRow(objectId);
  } catch {
    return;
  }
}
