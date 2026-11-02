import { clearSurface, type Ctx2D } from './raster';
import type { EffectInstance, ParamSpec, RenderSurface } from './types';

export type ScaleFactor = number | { x: number; y: number };

export interface EffectDef {
  id: string;
  name: string;
  keywords: string[];
  params: ParamSpec[];
  apply(surface: RenderSurface, params: Record<string, number>, scaleFactor: ScaleFactor): void;
}

const filterSupport = new WeakMap<object, boolean>();

function hasFilter(ctx: Ctx2D): boolean {
  let known = filterSupport.get(ctx);
  if (known === undefined) {
    known = false;
    if ('filter' in ctx) {
      try {
        ctx.filter = 'blur(1px)';
        known = ctx.filter === 'blur(1px)';
        ctx.filter = 'none';
      } catch {
        known = false;
      }
    }
    filterSupport.set(ctx, known);
  }
  return known;
}

function boxSizes(sigma: number, passes: number): number[] {
  const ideal = Math.sqrt((12 * sigma * sigma) / passes + 1);
  let lower = Math.floor(ideal);
  if (lower % 2 === 0) lower--;
  lower = Math.max(1, lower);
  const upper = lower + 2;
  const m = Math.round((12 * sigma * sigma - passes * lower * lower - 4 * passes * lower - 3 * passes) / (-4 * lower - 4));
  const out: number[] = [];
  for (let i = 0; i < passes; i++) out.push(i < m ? lower : upper);
  return out;
}

function boxPass(src: Float32Array, dst: Float32Array, w: number, h: number, radius: number, horizontal: boolean): void {
  const len = horizontal ? w : h;
  const lines = horizontal ? h : w;
  const stride = horizontal ? 4 : w * 4;
  const lineStride = horizontal ? w * 4 : 4;
  const inv = 1 / (radius * 2 + 1);
  for (let line = 0; line < lines; line++) {
    const base = line * lineStride;
    for (let c = 0; c < 4; c++) {
      const at = (i: number): number => src[base + Math.min(len - 1, Math.max(0, i)) * stride + c];
      let acc = at(0) * radius;
      for (let i = 0; i <= radius; i++) acc += at(i);
      for (let i = 0; i < len; i++) {
        dst[base + i * stride + c] = acc * inv;
        acc += at(i + radius + 1) - at(i - radius);
      }
    }
  }
}

function boxBlur(ctx: Ctx2D, width: number, height: number, sx: number, sy: number): void {
  const img = ctx.getImageData(0, 0, width, height);
  const px = img.data;
  const n = width * height * 4;
  let a = new Float32Array(n);
  let b = new Float32Array(n);
  for (let i = 0; i < n; i += 4) {
    const al = px[i + 3] / 255;
    a[i] = px[i] * al;
    a[i + 1] = px[i + 1] * al;
    a[i + 2] = px[i + 2] * al;
    a[i + 3] = px[i + 3];
  }
  const run = (sigma: number, horizontal: boolean): void => {
    if (sigma < 0.3) return;
    for (const size of boxSizes(sigma, 3)) {
      boxPass(a, b, width, height, (size - 1) / 2, horizontal);
      const t = a;
      a = b;
      b = t;
    }
  };
  run(sx, true);
  run(sy, false);
  for (let i = 0; i < n; i += 4) {
    const al = a[i + 3] / 255;
    const k = al > 0.0001 ? 1 / al : 0;
    px[i] = a[i] * k;
    px[i + 1] = a[i + 1] * k;
    px[i + 2] = a[i + 2] * k;
    px[i + 3] = a[i + 3];
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.putImageData(img, 0, 0);
}

export function blurSurface(surface: RenderSurface, sigmaX: number, sigmaY: number): void {
  const big = Math.max(sigmaX, sigmaY);
  if (!(big >= 0.05)) return;
  const { ctx, width, height } = surface;
  if (hasFilter(ctx) && Math.abs(sigmaX - sigmaY) <= big * 0.1) {
    const tmp = surface.scratch(width, height);
    clearSurface(tmp);
    tmp.ctx.drawImage(ctx.canvas as CanvasImageSource, 0, 0);
    clearSurface(surface);
    ctx.filter = `blur(${((sigmaX + sigmaY) / 2).toFixed(3)}px)`;
    ctx.drawImage(tmp.ctx.canvas as CanvasImageSource, 0, 0);
    ctx.filter = 'none';
    return;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  boxBlur(ctx, width, height, sigmaX, sigmaY);
}

function axes(f: ScaleFactor): { x: number; y: number } {
  return typeof f === 'number' ? { x: f, y: f } : f;
}

export function surfaceScale(width: number, height: number): { x: number; y: number } {
  return { x: width / 1920, y: height / 1080 };
}

const BLUR: EffectDef = {
  id: 'blur',
  name: 'Blur',
  keywords: ['blur', 'soften', 'gaussian', 'defocus', 'frosted', 'haze'],
  params: [{ key: 'intensity', label: 'Intensity', min: 0, max: 100, step: 1, def: 15, animatable: true }],
  apply(surface, params, scaleFactor) {
    const raw = params.intensity;
    const intensity = Math.min(100, Math.max(0, Number.isFinite(raw) ? raw : 15));
    const f = axes(scaleFactor);
    blurSurface(surface, (intensity / 5) * f.x, (intensity / 5) * f.y);
  },
};

const registry = new Map<string, EffectDef>([[BLUR.id, BLUR]]);

export function registerEffect(def: EffectDef): void {
  registry.set(def.id, def);
}

export function getEffect(id: string): EffectDef | null {
  return registry.get(id) ?? null;
}

export function listEffects(): EffectDef[] {
  return [...registry.values()];
}

export function searchEffects(query: string): EffectDef[] {
  const q = query.trim().toLowerCase();
  if (!q) return listEffects();
  return listEffects().filter((e) => e.name.toLowerCase().includes(q) || e.keywords.some((k) => k.includes(q)));
}

export function effectDefaults(id: string): Record<string, number> {
  const def = getEffect(id);
  const out: Record<string, number> = {};
  if (def) for (const p of def.params) out[p.key] = p.def;
  return out;
}

export function applyEffects(surface: RenderSurface, effects: readonly EffectInstance[], scaleFactor: ScaleFactor): void {
  for (const fx of effects) {
    if (!fx.enabled) continue;
    const def = registry.get(fx.type);
    if (def) def.apply(surface, { ...effectDefaults(fx.type), ...fx.params }, scaleFactor);
  }
}
