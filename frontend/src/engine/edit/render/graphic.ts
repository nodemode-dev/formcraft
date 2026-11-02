import { fillPaint } from '../gradient';
import { Lru, rasterOrScratch, type Ctx2D } from '../raster';
import type { GraphicStyle, RenderSurface } from '../types';

export const GRAPHIC_SOURCE = 512;

export interface GraphicRasterOut {
  source: CanvasImageSource;
  width: number;
  height: number;
}

function polygonPath(ctx: Ctx2D, cx: number, cy: number, rx: number, ry: number, sides: number): void {
  ctx.beginPath();
  for (let i = 0; i < sides; i++) {
    const a = -Math.PI / 2 + (i / sides) * Math.PI * 2;
    const x = cx + Math.cos(a) * rx;
    const y = cy + Math.sin(a) * ry;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function starPath(ctx: Ctx2D, cx: number, cy: number, rx: number, ry: number, points: number, depth: number): void {
  const inner = Math.min(0.99, Math.max(0.01, 1 - depth / 100));
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / points;
    const k = i % 2 ? inner : 1;
    const x = cx + Math.cos(a) * rx * k;
    const y = cy + Math.sin(a) * ry * k;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

function roundedRect(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

const cache = new Lru<GraphicRasterOut>(48);

export function graphicRaster(host: RenderSurface, g: GraphicStyle, width: number, height: number, quality = 1): GraphicRasterOut | null {
  if (!(width > 0 && height > 0)) return null;
  const longest = Math.max(width, height);
  const sw = (GRAPHIC_SOURCE * width) / longest;
  const sh = (GRAPHIC_SOURCE * height) / longest;
  const res = Math.min(4, Math.max(1, quality));
  const key = JSON.stringify([g, Math.round(sw), Math.round(sh), res]);
  const hit = cache.get(key);
  if (hit) return hit;
  const { raster, cacheable } = rasterOrScratch(sw * res, sh * res, host);
  const ctx = raster.ctx;
  const sx = raster.width / sw;
  const sy = raster.height / sh;
  ctx.setTransform(sx, 0, 0, sy, 0, 0);
  const stroke = Math.min(64, Math.max(0, g.stroke));
  const inset = stroke / 2;
  const x = inset;
  const y = inset;
  const w = sw - stroke;
  const h = sh - stroke;
  const trace = (): void => {
    switch (g.shape) {
      case 'ellipse':
        ctx.beginPath();
        ctx.ellipse(sw / 2, sh / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
        break;
      case 'polygon':
        polygonPath(ctx, sw / 2, sh / 2, w / 2, h / 2, Math.round(Math.min(12, Math.max(3, g.sides))));
        break;
      case 'star':
        starPath(ctx, sw / 2, sh / 2, w / 2, h / 2, Math.round(Math.min(12, Math.max(3, g.points))), Math.min(99, Math.max(1, g.depth)));
        break;
      default:
        roundedRect(ctx, x, y, w, h, g.radius);
    }
  };
  trace();
  ctx.save();
  ctx.clip();
  fillPaint(ctx, g.fill, 0, 0, sw, sh);
  ctx.restore();
  if (stroke > 0) {
    trace();
    ctx.lineJoin = 'round';
    ctx.lineWidth = stroke;
    ctx.strokeStyle = g.strokeColor;
    ctx.stroke();
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const out: GraphicRasterOut = { source: raster.canvas, width: raster.width / res, height: raster.height / res };
  if (cacheable) cache.set(key, out);
  return out;
}
