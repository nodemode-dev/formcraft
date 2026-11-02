import { blurSurface } from './effects';
import { clearSurface, Lru, newRaster, type Ctx2D, type Raster } from './raster';
import type { Mask, MaskKind, RenderSurface } from './types';

export type Mat = [number, number, number, number, number, number];
export type Pt = { x: number; y: number };

export const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

export function mulMat(m: Mat, n: Mat): Mat {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

export function applyMat(m: Mat, p: Pt): Pt {
  return { x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] };
}

export function composeMat(tx: number, ty: number, rotationDeg: number, sx: number, sy: number): Mat {
  const r = (rotationDeg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  return [c * sx, s * sx, -s * sy, c * sy, tx, ty];
}

export function invertMat(m: Mat): Mat | null {
  const det = m[0] * m[3] - m[1] * m[2];
  if (Math.abs(det) < 1e-12) return null;
  const a = m[3] / det;
  const b = -m[1] / det;
  const c = -m[2] / det;
  const d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + c * m[5]), -(b * m[4] + d * m[5])];
}

export const MASK_KINDS: readonly { kind: MaskKind; label: string }[] = [
  { kind: 'split', label: 'Split' },
  { kind: 'bars', label: 'Cinematic bars' },
  { kind: 'rectangle', label: 'Rectangle' },
  { kind: 'ellipse', label: 'Ellipse' },
  { kind: 'heart', label: 'Heart' },
  { kind: 'diamond', label: 'Diamond' },
  { kind: 'star', label: 'Star' },
  { kind: 'text', label: 'Text' },
  { kind: 'pen', label: 'Pen' },
];

export const STAR_INNER = 0.45;

export function defaultMask(kind: MaskKind): Mask {
  const box = kind === 'split' ? 100 : 60;
  return {
    kind,
    x: 0,
    y: 0,
    width: box,
    height: box,
    rotation: 0,
    scale: 100,
    feather: 0,
    invert: false,
    stroke: 0,
    strokeColor: '#ffffff',
    strokeAlign: 'center',
    ...(kind === 'star' ? { innerRatio: STAR_INNER } : {}),
    ...(kind === 'text' ? { text: 'Mask', fontFamily: 'Inter', fontSize: 100 } : {}),
    ...(kind === 'pen' ? { points: [], closed: false } : {}),
  };
}

export function maskActive(mask: Mask | null | undefined): mask is Mask {
  if (!mask) return false;
  if (mask.kind === 'pen') return !!mask.closed && (mask.points?.length ?? 0) >= 3;
  if (mask.kind === 'text') return !!mask.text && mask.text.trim().length > 0;
  return true;
}

function regular(n: number, rx: number, ry: number, offset: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = offset + (i / n) * Math.PI * 2;
    out.push({ x: Math.cos(a) * rx, y: Math.sin(a) * ry });
  }
  return out;
}

function heartPoints(w: number, h: number): Pt[] {
  const raw: Pt[] = [];
  const n = 200;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    raw.push({
      x: 16 * Math.pow(Math.sin(t), 3),
      y: -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)),
    });
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of raw) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  return raw.map((p) => ({
    x: ((p.x - (minX + maxX) / 2) / (maxX - minX)) * w,
    y: ((p.y - (minY + maxY) / 2) / (maxY - minY)) * h,
  }));
}

function starPoints(rx: number, ry: number, ratio: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const k = i % 2 ? ratio : 1;
    out.push({ x: Math.cos(a) * rx * k, y: Math.sin(a) * ry * k });
  }
  return out;
}

export function shapePoints(mask: Mask, boxW: number, boxH: number): Pt[] | null {
  const mw = (boxW * mask.width) / 100;
  const mh = (boxH * mask.height) / 100;
  const reach = ((boxW + boxH) * 4 * 100) / Math.max(1, mask.scale);
  switch (mask.kind) {
    case 'split':
      return [{ x: -reach, y: -reach }, { x: 0, y: -reach }, { x: 0, y: reach }, { x: -reach, y: reach }];
    case 'bars':
      return [{ x: -reach, y: -mh / 2 }, { x: reach, y: -mh / 2 }, { x: reach, y: mh / 2 }, { x: -reach, y: mh / 2 }];
    case 'rectangle':
      return [{ x: -mw / 2, y: -mh / 2 }, { x: mw / 2, y: -mh / 2 }, { x: mw / 2, y: mh / 2 }, { x: -mw / 2, y: mh / 2 }];
    case 'ellipse':
      return regular(180, mw / 2, mh / 2, 0);
    case 'diamond':
      return [{ x: 0, y: -mh / 2 }, { x: mw / 2, y: 0 }, { x: 0, y: mh / 2 }, { x: -mw / 2, y: 0 }];
    case 'heart':
      return heartPoints(mw, mh);
    case 'star':
      return starPoints(mw / 2, mh / 2, mask.innerRatio ?? STAR_INNER);
    case 'pen': {
      const pts = mask.points ?? [];
      if (!mask.closed || pts.length < 3) return null;
      return pts.map((p) => ({ x: (p.x - 0.5) * boxW, y: (p.y - 0.5) * boxH }));
    }
    default:
      return null;
  }
}

export function maskMatrix(mask: Mask, boxW: number, boxH: number, m: Mat): Mat {
  const s = (mask.kind === 'split' || mask.kind === 'bars' ? 1 : mask.scale / 100) || 0.01;
  return mulMat(m, composeMat((mask.x * boxW) / 100, (mask.y * boxH) / 100, mask.rotation, s, s));
}

function tracePoly(ctx: Ctx2D, pts: Pt[], m: Mat): void {
  ctx.beginPath();
  for (let i = 0; i < pts.length; i++) {
    const p = applyMat(m, pts[i]);
    if (i === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
}

function textFont(mask: Mask, unit: number): string {
  const size = Math.max(1, (mask.fontSize ?? 100) * unit);
  const family = mask.fontFamily ?? 'Inter';
  const quoted = /^[\w-]+$/.test(family) || /^["']/.test(family) ? family : `"${family}"`;
  return `700 ${size}px ${quoted}, sans-serif`;
}

function setTextState(ctx: Ctx2D, mask: Mask, unit: number, m: Mat): void {
  ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
  ctx.font = textFont(mask, unit);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
}

function featherSigma(mask: Mask, boxW: number, boxH: number, m: Mat): number {
  if (!mask.feather) return 0;
  const area = Math.abs(m[0] * m[3] - m[1] * m[2]);
  const s = Math.sqrt(area);
  const mw = (boxW * mask.width) / 100;
  const mh = (boxH * mask.height) / 100;
  const ref = mask.kind === 'split' || mask.kind === 'bars' ? Math.min(boxW, boxH) * 0.5 : Math.min(mw, mh);
  return (mask.feather / 100) * ref * s * 0.25;
}

function asSurface(r: Raster, host: RenderSurface): RenderSurface {
  return { width: r.width, height: r.height, ctx: r.ctx, scratch: (w, h) => host.scratch(w, h) };
}

function paintShape(ctx: Ctx2D, mask: Mask, pts: Pt[] | null, boxW: number, boxH: number, m: Mat, unit: number, mode: 'fill' | 'stroke'): void {
  if (mask.kind === 'text') {
    ctx.save();
    setTextState(ctx, mask, unit, m);
    if (mode === 'fill') ctx.fillText(mask.text ?? '', 0, 0);
    else ctx.strokeText(mask.text ?? '', 0, 0);
    ctx.restore();
    return;
  }
  if (!pts) return;
  tracePoly(ctx, pts, m);
  if (mode === 'fill') ctx.fill();
  else ctx.stroke();
}

interface Layers {
  alpha: Raster;
  ring: Raster | null;
}

const layerCache = new Lru<Layers>(6);

function buildLayers(host: RenderSurface, mask: Mask, boxW: number, boxH: number, m: Mat, unit: number): Layers | null {
  const w = host.width;
  const h = host.height;
  const alpha = newRaster(w, h);
  if (!alpha) return null;
  const pts = shapePoints(mask, boxW, boxH);
  const mm = maskMatrix(mask, boxW, boxH, m);
  const ctx = alpha.ctx;
  clearSurface(alpha);
  ctx.fillStyle = '#ffffff';
  paintShape(ctx, mask, pts, boxW, boxH, mm, unit, 'fill');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  const sigma = featherSigma(mask, boxW, boxH, mm);
  if (sigma >= 0.05) blurSurface(asSurface(alpha, host), sigma, sigma);
  if (mask.invert) {
    ctx.globalCompositeOperation = 'xor';
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
  }
  let ring: Raster | null = null;
  const width = mask.stroke * unit;
  if (width > 0) {
    ring = newRaster(w, h);
    if (ring) {
      const rc = ring.ctx;
      clearSurface(ring);
      rc.strokeStyle = mask.strokeColor;
      rc.lineJoin = 'round';
      const align = mask.kind === 'text' ? 'center' : mask.strokeAlign;
      if (align === 'center') {
        rc.lineWidth = width;
      } else {
        rc.lineWidth = width * 2;
        rc.save();
        tracePoly(rc, pts ?? [], mm);
        if (align === 'outside') {
          rc.rect(0, 0, w, h);
          rc.clip('evenodd');
        } else rc.clip();
      }
      if (mask.kind === 'text') rc.lineWidth = width;
      paintShape(rc, mask, pts, boxW, boxH, mm, unit, 'stroke');
      if (align !== 'center' && mask.kind !== 'text') rc.restore();
      rc.setTransform(1, 0, 0, 1, 0, 0);
    }
  }
  return { alpha, ring };
}

export function applyMask(target: RenderSurface, mask: Mask, boxW: number, boxH: number, m: Mat, unit: number): void {
  if (!maskActive(mask)) return;
  const key = JSON.stringify([mask, Math.round(boxW), Math.round(boxH), m.map((v) => Math.round(v * 1000) / 1000), target.width, target.height, Math.round(unit * 1000)]);
  let layers = layerCache.get(key);
  if (!layers) {
    layers = buildLayers(target, mask, boxW, boxH, m, unit) ?? undefined;
    if (layers) layerCache.set(key, layers);
  }
  const ctx = target.ctx;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  if (layers) {
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(layers.alpha.canvas, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    if (layers.ring) ctx.drawImage(layers.ring.canvas, 0, 0);
    return;
  }
  const scratch = target.scratch(target.width, target.height);
  clearSurface(scratch);
  const pts = shapePoints(mask, boxW, boxH);
  const mm = maskMatrix(mask, boxW, boxH, m);
  scratch.ctx.fillStyle = '#ffffff';
  paintShape(scratch.ctx, mask, pts, boxW, boxH, mm, unit, 'fill');
  scratch.ctx.setTransform(1, 0, 0, 1, 0, 0);
  const sigma = featherSigma(mask, boxW, boxH, mm);
  if (sigma >= 0.05) blurSurface(scratch, sigma, sigma);
  if (mask.invert) {
    scratch.ctx.globalCompositeOperation = 'xor';
    scratch.ctx.fillRect(0, 0, scratch.width, scratch.height);
    scratch.ctx.globalCompositeOperation = 'source-over';
  }
  ctx.globalCompositeOperation = 'destination-in';
  ctx.drawImage(scratch.ctx.canvas, 0, 0);
  ctx.globalCompositeOperation = 'source-over';
}

export function pointInMask(mask: Mask, boxW: number, boxH: number, m: Mat, p: Pt): boolean {
  const pts = shapePoints(mask, boxW, boxH);
  if (!pts) return false;
  const inv = invertMat(maskMatrix(mask, boxW, boxH, m));
  if (!inv) return false;
  const q = applyMat(inv, p);
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a.y > q.y !== b.y > q.y && q.x < ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return mask.invert ? !inside : inside;
}
