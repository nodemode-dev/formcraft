import { Lru, rasterOrScratch, type Ctx2D } from '../raster';
import type { RenderSurface, TextStyle } from '../types';

export interface TextRasterOut {
  source: CanvasImageSource;
  width: number;
  height: number;
}

const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong']);

export function cssFamily(family: string): string {
  return family
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean)
    .map((f) => (GENERIC.has(f) || /^["']/.test(f) || /^[A-Za-z][\w-]*$/.test(f) ? f : `"${f.replace(/"/g, '')}"`))
    .join(', ');
}

export function cssFont(family: string, px: number, weight: number, italic: boolean): string {
  return `${italic ? 'italic ' : ''}${Math.round(weight) || 400} ${px}px ${cssFamily(family || 'sans-serif')}, sans-serif`;
}

export function textPixelSize(fontSize: number, canvasHeight: number): number {
  return (Math.max(1, fontSize) * canvasHeight) / 90;
}

interface Layout {
  lines: string[];
  widths: number[];
  fontPx: number;
  spacing: number;
  lineH: number;
  blockW: number;
  blockH: number;
}

function lineWidth(ctx: Ctx2D, text: string, spacing: number): number {
  const w = ctx.measureText(text).width;
  return spacing === 0 ? w : w + spacing * [...text].length;
}

function layout(ctx: Ctx2D, s: TextStyle, canvasW: number, canvasH: number, padX: number): Layout {
  const fontPx = textPixelSize(s.fontSize, canvasH);
  ctx.font = cssFont(s.fontFamily, fontPx, s.fontWeight, s.italic);
  const spacing = (s.letterSpacing / 100) * fontPx;
  const maxW = Math.max(fontPx, canvasW * 0.92 - padX * 2);
  const lines: string[] = [];
  for (const para of (s.content ?? '').split('\n')) {
    const words = para.split(' ');
    let cur = '';
    for (const word of words) {
      const trial = cur ? `${cur} ${word}` : word;
      if (cur && lineWidth(ctx, trial, spacing) > maxW) {
        lines.push(cur);
        cur = word;
      } else cur = trial;
    }
    lines.push(cur);
  }
  const widths = lines.map((l) => lineWidth(ctx, l, spacing));
  const lineH = fontPx * Math.max(0.1, s.lineHeight);
  return { lines, widths, fontPx, spacing, lineH, blockW: Math.max(1, ...widths), blockH: lineH * lines.length };
}

function roundRectPath(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number): void {
  const k = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + k, y);
  ctx.arcTo(x + w, y, x + w, y + h, k);
  ctx.arcTo(x + w, y + h, x, y + h, k);
  ctx.arcTo(x, y + h, x, y, k);
  ctx.arcTo(x, y, x + w, y, k);
  ctx.closePath();
}

function drawLine(ctx: Ctx2D, text: string, x: number, y: number, spacing: number, stroke: boolean): void {
  if (spacing === 0) {
    if (stroke) ctx.strokeText(text, x, y);
    else ctx.fillText(text, x, y);
    return;
  }
  let cx = x;
  for (const ch of text) {
    if (stroke) ctx.strokeText(ch, cx, y);
    else ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + spacing;
  }
}

const cache = new Lru<TextRasterOut>(64);

export function textBox(host: RenderSurface, s: TextStyle, canvasW: number, canvasH: number): { width: number; height: number } {
  const ctx = host.ctx;
  ctx.save();
  const u = canvasH / 1080;
  const padX = s.plate ? 42 * u : 0;
  const padY = s.plate ? 30 * u : 0;
  const l = layout(ctx, s, canvasW, canvasH, padX);
  ctx.restore();
  const m = textMargin(s, l.fontPx, u);
  return { width: l.blockW + 2 * (padX + m), height: l.blockH + 2 * (padY + m) };
}

function textMargin(s: TextStyle, fontPx: number, u: number): number {
  const outline = Math.max(0, s.strokeWidth) * u;
  const shadow = s.shadow ? fontPx * 0.2 : 0;
  return Math.ceil(outline + shadow + 2);
}

export function textRaster(host: RenderSurface, s: TextStyle, canvasW: number, canvasH: number, quality = 1): TextRasterOut | null {
  if (!s.content || !s.content.trim()) return null;
  const q = Math.min(4, Math.max(1, quality));
  const key = JSON.stringify([s, canvasW, canvasH, q]);
  const hit = cache.get(key);
  if (hit) return hit;
  const u = canvasH / 1080;
  const padX = s.plate ? 42 * u : 0;
  const padY = s.plate ? 30 * u : 0;
  const mctx = host.ctx;
  mctx.save();
  const l = layout(mctx, s, canvasW, canvasH, padX);
  mctx.restore();
  const margin = textMargin(s, l.fontPx, u);
  const w = l.blockW + 2 * (padX + margin);
  const h = l.blockH + 2 * (padY + margin);
  const scale = Math.min(q, 4096 / Math.max(w, h));
  const { raster, cacheable } = rasterOrScratch(Math.ceil(w * scale), Math.ceil(h * scale), host);
  const ctx = raster.ctx;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  if (s.plate) {
    ctx.fillStyle = s.plateColor;
    roundRectPath(ctx, margin, margin, l.blockW + 2 * padX, l.blockH + 2 * padY, Math.max(0, s.plateRadius) * u);
    ctx.fill();
  }
  ctx.font = cssFont(s.fontFamily, l.fontPx, s.fontWeight, s.italic);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.lineJoin = 'round';
  const left = margin + padX;
  const top = margin + padY;
  const outline = Math.max(0, s.strokeWidth) * u;
  if (s.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = l.fontPx * 0.1 * scale;
    ctx.shadowOffsetY = l.fontPx * 0.05 * scale;
  }
  l.lines.forEach((text, i) => {
    const lw = l.widths[i];
    const x = left + (l.blockW - lw) * (s.align === 'center' ? 0.5 : s.align === 'right' ? 1 : 0);
    const y = top + l.lineH * (i + 0.5);
    if (outline > 0) {
      ctx.strokeStyle = s.strokeColor;
      ctx.lineWidth = outline * 2;
      drawLine(ctx, text, x, y, l.spacing, true);
    }
    ctx.fillStyle = s.color;
    drawLine(ctx, text, x, y, l.spacing, false);
  });
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetY = 0;
  const thick = Math.max(1, l.fontPx * 0.06);
  ctx.fillStyle = s.color;
  l.lines.forEach((_, i) => {
    const lw = l.widths[i];
    const x = left + (l.blockW - lw) * (s.align === 'center' ? 0.5 : s.align === 'right' ? 1 : 0);
    const y = top + l.lineH * (i + 0.5);
    if (s.underline) ctx.fillRect(x, y + l.fontPx * 0.42, lw, thick);
    if (s.strike) ctx.fillRect(x, y - thick / 2, lw, thick);
  });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const out: TextRasterOut = { source: raster.canvas, width: raster.width / scale, height: raster.height / scale };
  if (cacheable) cache.set(key, out);
  return out;
}
