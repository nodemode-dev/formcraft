import { formFactor } from './android';

const REACH = 22;

let finger = false;
const note = (e: PointerEvent): void => { finger = e.pointerType === 'touch'; };
window.addEventListener('pointerdown', note, true);
window.addEventListener('pointermove', note, true);

export const byFinger = (): boolean => finger;

export const reach = (mouse: number): number => (finger ? Math.max(REACH, mouse) : mouse);

export const coarse = (): boolean => formFactor() !== 'desktop' || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches);

/** A mouse takes the first item in reach, as before. A finger takes the nearest, and none when it is nearer to `centre`. */
export function pickNear<T>(items: Iterable<T>, far: (item: T) => number, mouse: number, centre = Infinity): T | null {
  let best: T | null = null;
  let at = finger ? centre : Infinity;
  for (const item of items) {
    const d = far(item);
    if (!(d <= reach(mouse)) || d >= at) continue;
    if (!finger) return item;
    best = item;
    at = d;
  }
  return best;
}

/** How many frames of 1/60 s have gone by since the last call, so motion written per frame runs alike on every screen. */
export function pace(): () => number {
  let last = 0;
  return () => {
    const now = performance.now();
    const gone = last ? Math.min(now - last, 100) * 0.06 : 1;
    last = now;
    return gone;
  };
}

const RINGS = [REACH / 3, (REACH * 2) / 3, REACH];
const TURNS = 12;

export function around(px: number, py: number, hit: (x: number, y: number) => boolean): boolean {
  if (hit(px, py)) return true;
  if (!finger) return false;
  for (const r of RINGS) {
    for (let i = 0; i < TURNS; i++) {
      const a = (i / TURNS) * Math.PI * 2;
      if (hit(px + Math.cos(a) * r, py + Math.sin(a) * r)) return true;
    }
  }
  return false;
}
