export const SAMPLE = 40;
export const MERGE_DISTANCE = 48;
export const PALETTE_DEFAULT = 5;
export const PALETTE_MAX = 6;

interface Bucket {
  n: number;
  r: number;
  g: number;
  b: number;
}

const hex2 = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');

export const toHex = (r: number, g: number, b: number): string => `#${hex2(r)}${hex2(g)}${hex2(b)}`.toUpperCase();

export function extractPalette(rgba: ArrayLike<number>, count: number = PALETTE_MAX): string[] {
  const buckets = new Map<number, Bucket>();
  for (let i = 0; i + 3 < rgba.length; i += 4) {
    if (rgba[i + 3] < 128) continue;
    const r = rgba[i];
    const g = rgba[i + 1];
    const b = rgba[i + 2];
    const key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
    const hit = buckets.get(key);
    if (hit) {
      hit.n++;
      hit.r += r;
      hit.g += g;
      hit.b += b;
    } else {
      buckets.set(key, { n: 1, r, g, b });
    }
  }
  const ranked = Array.from(buckets.values()).sort((a, b) => b.n - a.n);
  const kept: Bucket[] = [];
  for (const c of ranked) {
    const cr = c.r / c.n;
    const cg = c.g / c.n;
    const cb = c.b / c.n;
    const near = kept.find((k) => Math.abs(k.r / k.n - cr) + Math.abs(k.g / k.n - cg) + Math.abs(k.b / k.n - cb) < MERGE_DISTANCE);
    if (near) {
      near.r += c.r;
      near.g += c.g;
      near.b += c.b;
      near.n += c.n;
    } else {
      kept.push({ ...c });
    }
  }
  return kept
    .sort((a, b) => b.n - a.n)
    .slice(0, Math.max(1, Math.min(PALETTE_MAX, count)))
    .map((k) => toHex(k.r / k.n, k.g / k.n, k.b / k.n));
}
