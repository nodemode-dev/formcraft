import { clearSurface, Lru, newRaster, type Ctx2D, type Raster } from './raster';

export interface StickerShape {
  name: string;
  label: string;
  keywords: string[];
}

export const STICKER_SHAPES: readonly StickerShape[] = [
  { name: 'square', label: 'Square', keywords: ['box', 'rectangle', 'block'] },
  { name: 'circle', label: 'Circle', keywords: ['round', 'dot', 'disc'] },
  { name: 'triangle', label: 'Triangle', keywords: ['pointed', 'warning'] },
  { name: 'hexagon', label: 'Hexagon', keywords: ['six', 'honeycomb'] },
  { name: 'diamond', label: 'Diamond', keywords: ['rhombus', 'gem'] },
  { name: 'star', label: 'Star', keywords: ['favourite', 'rating', 'five'] },
  { name: 'heart', label: 'Heart', keywords: ['love', 'like'] },
  { name: 'arrow', label: 'Arrow', keywords: ['direction', 'right', 'pointer'] },
  { name: 'pentagon', label: 'Pentagon', keywords: ['five', 'badge'] },
  { name: 'octagon', label: 'Octagon', keywords: ['stop', 'eight'] },
  { name: 'cross', label: 'Cross', keywords: ['plus', 'add', 'medical'] },
  { name: 'ring', label: 'Ring', keywords: ['donut', 'hoop', 'circle'] },
  { name: 'bolt', label: 'Bolt', keywords: ['lightning', 'energy', 'flash'] },
  { name: 'drop', label: 'Drop', keywords: ['water', 'tear', 'liquid'] },
  { name: 'moon', label: 'Crescent', keywords: ['moon', 'night', 'crescent'] },
  { name: 'chevron', label: 'Chevron', keywords: ['arrowhead', 'next', 'forward'] },
  { name: 'burst', label: 'Burst', keywords: ['explosion', 'sale', 'sparkle'] },
  { name: 'bubble', label: 'Bubble', keywords: ['speech', 'chat', 'comment'] },
];

const LEGACY = ['square', 'circle', 'triangle', 'hexagon', 'diamond', 'star'];

export const STICKER_PREFIX = 'shapes:';

export function stickerKey(name: string): string {
  return `${STICKER_PREFIX}${name}`;
}

export function normaliseStickerKey(key: string): string | null {
  const k = key.trim().toLowerCase();
  const bare = k.startsWith(STICKER_PREFIX) ? k.slice(STICKER_PREFIX.length) : k;
  if (!k.startsWith(STICKER_PREFIX) && !LEGACY.includes(bare)) return null;
  return STICKER_SHAPES.some((s) => s.name === bare) ? stickerKey(bare) : null;
}

export function listStickerKeys(): string[] {
  return STICKER_SHAPES.map((s) => stickerKey(s.name));
}

export function searchStickers(query: string): StickerShape[] {
  const q = query.trim().toLowerCase();
  if (!q) return [...STICKER_SHAPES];
  return STICKER_SHAPES.filter((s) => s.name.includes(q) || s.label.toLowerCase().includes(q) || s.keywords.some((k) => k.includes(q)));
}

function poly(ctx: Ctx2D, pts: [number, number][], s: number): void {
  ctx.moveTo(pts[0][0] * s, pts[0][1] * s);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0] * s, pts[i][1] * s);
  ctx.closePath();
}

function regularPoly(n: number, rotation: number, r = 0.46): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = rotation + (i / n) * Math.PI * 2;
    out.push([0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r]);
  }
  return out;
}

function starPts(n: number, outer: number, inner: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const r = i % 2 ? inner : outer;
    out.push([0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r]);
  }
  return out;
}

export function traceSticker(ctx: Ctx2D, name: string, s: number): boolean {
  ctx.beginPath();
  switch (name) {
    case 'square':
      ctx.rect(0.06 * s, 0.06 * s, 0.88 * s, 0.88 * s);
      break;
    case 'circle':
      ctx.arc(0.5 * s, 0.5 * s, 0.46 * s, 0, Math.PI * 2);
      break;
    case 'triangle':
      poly(ctx, [[0.5, 0.06], [0.95, 0.9], [0.05, 0.9]], s);
      break;
    case 'hexagon':
      poly(ctx, regularPoly(6, 0), s);
      break;
    case 'diamond':
      poly(ctx, [[0.5, 0.03], [0.97, 0.5], [0.5, 0.97], [0.03, 0.5]], s);
      break;
    case 'star':
      poly(ctx, starPts(5, 0.49, 0.2), s);
      break;
    case 'heart':
      ctx.moveTo(0.5 * s, 0.9 * s);
      ctx.bezierCurveTo(0.08 * s, 0.6 * s, 0.02 * s, 0.34 * s, 0.14 * s, 0.2 * s);
      ctx.bezierCurveTo(0.26 * s, 0.07 * s, 0.44 * s, 0.1 * s, 0.5 * s, 0.26 * s);
      ctx.bezierCurveTo(0.56 * s, 0.1 * s, 0.74 * s, 0.07 * s, 0.86 * s, 0.2 * s);
      ctx.bezierCurveTo(0.98 * s, 0.34 * s, 0.92 * s, 0.6 * s, 0.5 * s, 0.9 * s);
      ctx.closePath();
      break;
    case 'arrow':
      poly(ctx, [[0.04, 0.38], [0.52, 0.38], [0.52, 0.12], [0.96, 0.5], [0.52, 0.88], [0.52, 0.62], [0.04, 0.62]], s);
      break;
    case 'pentagon':
      poly(ctx, regularPoly(5, -Math.PI / 2), s);
      break;
    case 'octagon':
      poly(ctx, regularPoly(8, Math.PI / 8), s);
      break;
    case 'cross':
      poly(ctx, [[0.36, 0.04], [0.64, 0.04], [0.64, 0.36], [0.96, 0.36], [0.96, 0.64], [0.64, 0.64], [0.64, 0.96], [0.36, 0.96], [0.36, 0.64], [0.04, 0.64], [0.04, 0.36], [0.36, 0.36]], s);
      break;
    case 'ring':
      ctx.arc(0.5 * s, 0.5 * s, 0.46 * s, 0, Math.PI * 2);
      ctx.moveTo(0.5 * s + 0.26 * s, 0.5 * s);
      ctx.arc(0.5 * s, 0.5 * s, 0.26 * s, 0, Math.PI * 2, true);
      break;
    case 'bolt':
      poly(ctx, [[0.58, 0.02], [0.2, 0.56], [0.46, 0.56], [0.38, 0.98], [0.8, 0.4], [0.54, 0.4]], s);
      break;
    case 'drop':
      ctx.moveTo(0.5 * s, 0.04 * s);
      ctx.bezierCurveTo(0.62 * s, 0.26 * s, 0.86 * s, 0.46 * s, 0.86 * s, 0.64 * s);
      ctx.arc(0.5 * s, 0.64 * s, 0.36 * s, 0, Math.PI, false);
      ctx.bezierCurveTo(0.14 * s, 0.46 * s, 0.38 * s, 0.26 * s, 0.5 * s, 0.04 * s);
      ctx.closePath();
      break;
    case 'moon':
      ctx.arc(0.5 * s, 0.5 * s, 0.46 * s, -Math.PI * 0.62, Math.PI * 0.62, false);
      ctx.arc(0.64 * s, 0.5 * s, 0.38 * s, Math.PI * 0.62 - 0.35, -Math.PI * 0.62 + 0.35, true);
      ctx.closePath();
      break;
    case 'chevron':
      poly(ctx, [[0.2, 0.06], [0.52, 0.06], [0.88, 0.5], [0.52, 0.94], [0.2, 0.94], [0.56, 0.5]], s);
      break;
    case 'burst':
      poly(ctx, starPts(12, 0.49, 0.36), s);
      break;
    case 'bubble':
      ctx.moveTo(0.18 * s, 0.1 * s);
      ctx.lineTo(0.82 * s, 0.1 * s);
      ctx.quadraticCurveTo(0.96 * s, 0.1 * s, 0.96 * s, 0.24 * s);
      ctx.lineTo(0.96 * s, 0.56 * s);
      ctx.quadraticCurveTo(0.96 * s, 0.7 * s, 0.82 * s, 0.7 * s);
      ctx.lineTo(0.42 * s, 0.7 * s);
      ctx.lineTo(0.22 * s, 0.92 * s);
      ctx.lineTo(0.24 * s, 0.7 * s);
      ctx.lineTo(0.18 * s, 0.7 * s);
      ctx.quadraticCurveTo(0.04 * s, 0.7 * s, 0.04 * s, 0.56 * s);
      ctx.lineTo(0.04 * s, 0.24 * s);
      ctx.quadraticCurveTo(0.04 * s, 0.1 * s, 0.18 * s, 0.1 * s);
      ctx.closePath();
      break;
    default:
      return false;
  }
  return true;
}

export function drawSticker(ctx: Ctx2D, key: string, size: number, color = '#ffffff'): boolean {
  const norm = normaliseStickerKey(key);
  if (!norm) return false;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = color;
  if (!traceSticker(ctx, norm.slice(STICKER_PREFIX.length), size)) {
    ctx.restore();
    return false;
  }
  ctx.fill('evenodd');
  ctx.restore();
  return true;
}

const cache = new Lru<Raster>(48);

export function stickerRaster(key: string, size = 256): Raster | null {
  const norm = normaliseStickerKey(key);
  if (!norm) return null;
  const id = `${norm}@${size}`;
  const hit = cache.get(id);
  if (hit) return hit;
  const r = newRaster(size, size);
  if (!r) return null;
  clearSurface(r);
  drawSticker(r.ctx, norm, size);
  cache.set(id, r);
  return r;
}
