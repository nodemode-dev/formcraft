import { lerpRgba, parseColor, toCss, type Rgba } from './color';
import { Lru, type Ctx2D } from './raster';

type Unit = 'pct' | 'px' | null;

interface RawStop {
  color: Rgba;
  pos: number | null;
  unit: Unit;
}

export interface LinearLayer {
  kind: 'linear';
  repeating: boolean;
  angle: number | null;
  corner: [number, number] | null;
  stops: RawStop[];
}

export interface RadialLayer {
  kind: 'radial';
  repeating: boolean;
  circle: boolean;
  extent: 'closest-side' | 'farthest-side' | 'closest-corner' | 'farthest-corner' | null;
  size: { v: number; unit: 'pct' | 'px' }[];
  at: { x: { v: number; unit: 'pct' | 'px' }; y: { v: number; unit: 'pct' | 'px' } };
  stops: RawStop[];
}

export type GradientLayer = LinearLayer | RadialLayer;

function splitTop(text: string, sep: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of text) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (ch === sep && depth === 0) {
      out.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

function angleOf(token: string): number | null {
  const m = /^(-?[\d.]+(?:e-?\d+)?)(deg|rad|turn|grad)$/i.exec(token.trim());
  if (!m) return null;
  const v = parseFloat(m[1]);
  switch (m[2].toLowerCase()) {
    case 'deg':
      return v;
    case 'rad':
      return (v * 180) / Math.PI;
    case 'turn':
      return v * 360;
    default:
      return v * 0.9;
  }
}

function lengthOf(token: string): { v: number; unit: 'pct' | 'px' } | null {
  const m = /^(-?[\d.]+(?:e-?\d+)?)(%|px)?$/i.exec(token.trim());
  if (!m) return null;
  const v = parseFloat(m[1]);
  if (m[2] === '%') return { v, unit: 'pct' };
  if (m[2] === 'px' || v === 0) return { v, unit: 'px' };
  return null;
}

function tokens(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of text) {
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    if (/\s/.test(ch) && depth === 0) {
      if (cur) out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

function parseStop(text: string): RawStop[] | null {
  const parts = tokens(text);
  if (!parts.length) return null;
  const color = parseColor(parts[0]);
  if (!color) return null;
  const stops: RawStop[] = [];
  const positions = parts.slice(1).map(lengthOf);
  if (positions.some((p) => p === null) || positions.length > 2) return null;
  if (!positions.length) return [{ color, pos: null, unit: null }];
  for (const p of positions as { v: number; unit: 'pct' | 'px' }[]) stops.push({ color, pos: p.v, unit: p.unit });
  return stops;
}

function parseStops(args: string[]): RawStop[] | null {
  const stops: RawStop[] = [];
  for (const a of args) {
    if (lengthOf(a)) continue;
    const s = parseStop(a);
    if (!s) return null;
    stops.push(...s);
  }
  return stops.length >= 2 ? stops : null;
}

const SIDE: Record<string, [number, number]> = {
  top: [0, -1],
  bottom: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

function parseLinear(args: string[], repeating: boolean): LinearLayer | null {
  let rest = args;
  let angle: number | null = null;
  let corner: [number, number] | null = null;
  const first = args[0].trim().toLowerCase();
  const a = angleOf(first);
  if (a !== null) {
    angle = a;
    rest = args.slice(1);
  } else if (first.startsWith('to ')) {
    const sides = first.slice(3).split(/\s+/).filter(Boolean);
    let dx = 0;
    let dy = 0;
    for (const s of sides) {
      const d = SIDE[s];
      if (!d) return null;
      dx += d[0];
      dy += d[1];
    }
    if (!dx && !dy) return null;
    if (dx && dy) corner = [dx, dy];
    else angle = dx ? (dx > 0 ? 90 : 270) : dy < 0 ? 0 : 180;
    rest = args.slice(1);
  }
  const stops = parseStops(rest);
  return stops ? { kind: 'linear', repeating, angle, corner, stops } : null;
}

const POS_WORD: Record<string, { v: number; unit: 'pct' }> = {
  left: { v: 0, unit: 'pct' },
  top: { v: 0, unit: 'pct' },
  center: { v: 50, unit: 'pct' },
  right: { v: 100, unit: 'pct' },
  bottom: { v: 100, unit: 'pct' },
};

function parsePosition(parts: string[]): RadialLayer['at'] | null {
  const center = { v: 50, unit: 'pct' as const };
  let x: { v: number; unit: 'pct' | 'px' } = center;
  let y: { v: number; unit: 'pct' | 'px' } = center;
  if (parts.length === 1) {
    const p = parts[0];
    if (p === 'top' || p === 'bottom') y = POS_WORD[p];
    else if (POS_WORD[p]) x = POS_WORD[p];
    else {
      const l = lengthOf(p);
      if (!l) return null;
      x = l;
    }
    return { x, y };
  }
  if (parts.length === 2) {
    const [p, q] = parts;
    const vertical = (w: string): boolean => w === 'top' || w === 'bottom';
    const horizontal = (w: string): boolean => w === 'left' || w === 'right';
    if (vertical(p) || horizontal(q)) {
      const px = POS_WORD[q] ?? lengthOf(q);
      const py = POS_WORD[p] ?? lengthOf(p);
      if (!px || !py) return null;
      return { x: px, y: py };
    }
    const px = POS_WORD[p] ?? lengthOf(p);
    const py = POS_WORD[q] ?? lengthOf(q);
    if (!px || !py) return null;
    return { x: px, y: py };
  }
  return null;
}

function parseRadial(args: string[], repeating: boolean): RadialLayer | null {
  let circle = false;
  let extent: RadialLayer['extent'] = null;
  const size: RadialLayer['size'] = [];
  let at: RadialLayer['at'] = { x: { v: 50, unit: 'pct' }, y: { v: 50, unit: 'pct' } };
  let rest = args;
  const head = args[0].trim().toLowerCase();
  const isConfig = /(^|\s)(circle|ellipse|closest-|farthest-|at\s)/.test(head) || (lengthOf(head.split(/\s+/)[0]) !== null && !parseColor(head.split(/\s+/)[0]));
  if (isConfig) {
    const atIdx = head.indexOf('at ');
    const shapePart = atIdx >= 0 ? head.slice(0, atIdx).trim() : head;
    const posPart = atIdx >= 0 ? head.slice(atIdx + 3).trim() : '';
    for (const w of shapePart.split(/\s+/).filter(Boolean)) {
      if (w === 'circle') circle = true;
      else if (w === 'ellipse') circle = false;
      else if (w === 'closest-side' || w === 'farthest-side' || w === 'closest-corner' || w === 'farthest-corner') extent = w;
      else {
        const l = lengthOf(w);
        if (!l) return null;
        size.push(l);
      }
    }
    if (posPart) {
      const p = parsePosition(posPart.split(/\s+/));
      if (!p) return null;
      at = p;
    }
    if (size.length === 1 && !circle && size[0].unit === 'px') circle = true;
    rest = args.slice(1);
  }
  const stops = parseStops(rest);
  return stops ? { kind: 'radial', repeating, circle, extent, size, at, stops } : null;
}

const cache = new Lru<GradientLayer[] | null>(128);

export function parseGradient(css: string): GradientLayer[] | null {
  if (typeof css !== 'string') return null;
  const key = css.trim();
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const layers: GradientLayer[] = [];
  let ok = key.length > 0;
  for (const part of splitTop(key, ',')) {
    const m = /^(repeating-)?(linear|radial)-gradient\((.*)\)$/is.exec(part);
    if (!m) {
      ok = false;
      break;
    }
    const args = splitTop(m[3], ',');
    if (!args.length) {
      ok = false;
      break;
    }
    const layer = m[2].toLowerCase() === 'linear' ? parseLinear(args, !!m[1]) : parseRadial(args, !!m[1]);
    if (!layer) {
      ok = false;
      break;
    }
    layers.push(layer);
  }
  const out = ok && layers.length ? layers : null;
  cache.set(key, out);
  return out;
}

export function isGradient(css: string): boolean {
  return typeof css === 'string' && /gradient\(/i.test(css) && parseGradient(css) !== null;
}

interface Stop {
  pos: number;
  color: Rgba;
}

function resolveStops(raw: RawStop[], length: number): Stop[] {
  const out: { pos: number | null; color: Rgba }[] = raw.map((s) => ({
    pos: s.pos === null ? null : s.unit === 'px' ? (length > 0 ? s.pos / length : 0) : s.pos / 100,
    color: s.color,
  }));
  if (out[0].pos === null) out[0].pos = 0;
  if (out[out.length - 1].pos === null) out[out.length - 1].pos = 1;
  let top = out[0].pos as number;
  for (const s of out) {
    if (s.pos !== null) {
      if (s.pos < top) s.pos = top;
      top = s.pos;
    }
  }
  let i = 0;
  while (i < out.length) {
    if (out[i].pos !== null) {
      i++;
      continue;
    }
    let j = i;
    while (out[j].pos === null) j++;
    const a = out[i - 1].pos as number;
    const b = out[j].pos as number;
    for (let k = i; k < j; k++) out[k].pos = a + ((b - a) * (k - i + 1)) / (j - i + 1);
    i = j;
  }
  const stops = out as Stop[];
  for (let k = 0; k < stops.length; k++) {
    const c = stops[k].color;
    if (c[3] === 0) {
      const n = stops[k + 1] ?? stops[k - 1];
      if (n) stops[k] = { pos: stops[k].pos, color: [n.color[0], n.color[1], n.color[2], 0] };
    }
  }
  return stops;
}

function colorAt(stops: Stop[], p: number): Rgba {
  if (p <= stops[0].pos) return stops[0].color;
  for (let i = 1; i < stops.length; i++) {
    if (p <= stops[i].pos) {
      const a = stops[i - 1];
      const b = stops[i];
      const span = b.pos - a.pos;
      return span <= 1e-9 ? b.color : lerpRgba(a.color, b.color, (p - a.pos) / span);
    }
  }
  return stops[stops.length - 1].color;
}

function expandStops(stops: Stop[], repeating: boolean): Stop[] {
  const first = stops[0].pos;
  const last = stops[stops.length - 1].pos;
  const period = last - first;
  let all: Stop[] = stops;
  if (repeating && period > 1e-4) {
    const kMin = Math.floor((0 - last) / period);
    const kMax = Math.ceil((1 - first) / period);
    const count = Math.min(400, kMax - kMin + 1);
    all = [];
    for (let k = 0; k < count; k++) for (const s of stops) all.push({ pos: s.pos + (kMin + k) * period, color: s.color });
  } else if (repeating) {
    all = [{ pos: 0, color: stops[stops.length - 1].color }, { pos: 1, color: stops[stops.length - 1].color }];
  }
  const out: Stop[] = [{ pos: 0, color: colorAt(all, 0) }];
  for (const s of all) if (s.pos > 0 && s.pos < 1) out.push(s);
  out.push({ pos: 1, color: colorAt(all, 1) });
  return out;
}

function addStops(g: CanvasGradient, stops: Stop[]): void {
  for (const s of stops) g.addColorStop(Math.min(1, Math.max(0, s.pos)), toCss(s.color));
}

function paintLinear(ctx: Ctx2D, l: LinearLayer, x: number, y: number, w: number, h: number): void {
  let deg: number;
  if (l.corner) {
    const [cx, cy] = l.corner;
    const sx = cx > 0 ? 1 : -1;
    const sy = cy > 0 ? 1 : -1;
    deg = (Math.atan2(sx * h, -sy * w) * 180) / Math.PI;
  } else deg = l.angle ?? 180;
  const a = (deg * Math.PI) / 180;
  const dx = Math.sin(a);
  const dy = -Math.cos(a);
  const len = Math.abs(w * dx) + Math.abs(h * dy);
  const mx = x + w / 2;
  const my = y + h / 2;
  const g = ctx.createLinearGradient(mx - (dx * len) / 2, my - (dy * len) / 2, mx + (dx * len) / 2, my + (dy * len) / 2);
  addStops(g, expandStops(resolveStops(l.stops, len), l.repeating));
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}

function radiusOf(l: RadialLayer, cx: number, cy: number, x: number, y: number, w: number, h: number): [number, number] {
  const left = cx - x;
  const right = x + w - cx;
  const top = cy - y;
  const bottom = y + h - cy;
  if (l.size.length) {
    const rx = l.size[0].unit === 'pct' ? (l.size[0].v / 100) * w : l.size[0].v;
    const ry = l.size.length > 1 ? (l.size[1].unit === 'pct' ? (l.size[1].v / 100) * h : l.size[1].v) : rx;
    return [Math.max(rx, 1e-3), Math.max(l.circle ? rx : ry, 1e-3)];
  }
  const ext = l.extent ?? 'farthest-corner';
  const near = [Math.min(left, right), Math.min(top, bottom)];
  const far = [Math.max(left, right), Math.max(top, bottom)];
  if (ext === 'closest-side') return l.circle ? [Math.min(near[0], near[1]) || 1e-3, Math.min(near[0], near[1]) || 1e-3] : [near[0] || 1e-3, near[1] || 1e-3];
  if (ext === 'farthest-side') return l.circle ? [Math.max(far[0], far[1]), Math.max(far[0], far[1])] : [far[0] || 1e-3, far[1] || 1e-3];
  if (ext === 'closest-corner') {
    const r = Math.hypot(near[0], near[1]);
    return l.circle ? [r || 1e-3, r || 1e-3] : [(near[0] * Math.SQRT2) || 1e-3, (near[1] * Math.SQRT2) || 1e-3];
  }
  const r = Math.hypot(far[0], far[1]);
  return l.circle ? [r || 1e-3, r || 1e-3] : [(far[0] * Math.SQRT2) || 1e-3, (far[1] * Math.SQRT2) || 1e-3];
}

function paintRadial(ctx: Ctx2D, l: RadialLayer, x: number, y: number, w: number, h: number): void {
  const cx = x + (l.at.x.unit === 'pct' ? (l.at.x.v / 100) * w : l.at.x.v);
  const cy = y + (l.at.y.unit === 'pct' ? (l.at.y.v / 100) * h : l.at.y.v);
  const [rx, ry] = radiusOf(l, cx, cy, x, y, w, h);
  const stops = expandStops(resolveStops(l.stops, rx), l.repeating);
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(1, ry / rx);
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  addStops(g, stops);
  ctx.fillStyle = g;
  const k = rx / ry;
  ctx.fillRect(x - cx, (y - cy) * k, w, h * k);
  ctx.restore();
}

export function paintGradient(ctx: Ctx2D, css: string | GradientLayer[], x: number, y: number, w: number, h: number): boolean {
  const layers = typeof css === 'string' ? parseGradient(css) : css;
  if (!layers || w <= 0 || h <= 0) return false;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    if (l.kind === 'linear') paintLinear(ctx, l, x, y, w, h);
    else paintRadial(ctx, l, x, y, w, h);
  }
  ctx.restore();
  return true;
}

export function fillPaint(ctx: Ctx2D, paint: string, x: number, y: number, w: number, h: number): void {
  if (isGradient(paint)) {
    paintGradient(ctx, paint, x, y, w, h);
    return;
  }
  ctx.fillStyle = paint;
  ctx.fillRect(x, y, w, h);
}
