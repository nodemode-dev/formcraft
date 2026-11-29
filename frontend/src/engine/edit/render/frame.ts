import { applyEffects, surfaceScale } from '../effects';
import { paintGradient } from '../gradient';
import { evalProp, fadeFactor, readBase, resolveColour, resolveTransform, type LinearRgba } from '../keyframes';
import { applyMask, composeMat, maskActive, type Mat } from '../masks';
import { clearSurface, type Ctx2D } from '../raster';
import { stickerRaster } from '../stickers';
import { sortedElements } from '../tracks';
import { dissolveIn, shownAt } from '../transitions';
import type {
  EditDoc,
  EditElement,
  EditScene,
  EditTrack,
  EffectInstance,
  GraphicStyle,
  MediaResolver,
  RenderSurface,
  TextStyle,
  Tick,
} from '../types';
import { setBlend } from './blend';
import { graphicRaster } from './graphic';
import { textRaster } from './text';

export interface Placement {
  bw: number;
  bh: number;
  m: Mat;
  opacity: number;
}

export function drawOrder(scene: EditScene): EditTrack[] {
  const main = scene.tracks.filter((t) => t.group === 'main');
  const overlays = scene.tracks.filter((t) => t.group === 'overlay').reverse();
  return [...main, ...overlays];
}

export function activeAt(el: EditElement, t: Tick): boolean {
  return el.start <= t && t < el.start + el.duration;
}

export function sourceTickOf(el: EditElement, t: Tick): Tick {
  if (el.kind !== 'video') return 0;
  if (el.freeze) return el.trimStart;
  const span = Math.round((t - el.start) * el.speed);
  const raw = el.reverse ? el.trimStart + Math.max(0, Math.round(el.duration * el.speed) - 1) - span : el.trimStart + span;
  return Math.min(Math.max(0, el.sourceDuration - 1), Math.max(0, raw));
}

export function sourceSize(src: CanvasImageSource): { w: number; h: number } | null {
  const s = src as unknown as Record<string, unknown>;
  const pick = (...keys: string[]): number => {
    for (const k of keys) {
      const v = s[k];
      if (typeof v === 'number' && v > 0) return v;
    }
    return 0;
  };
  const w = pick('displayWidth', 'videoWidth', 'naturalWidth', 'width');
  const h = pick('displayHeight', 'videoHeight', 'naturalHeight', 'height');
  return w && h ? { w, h } : null;
}

export function placeElement(doc: EditDoc, el: EditElement, t: Tick, surfaceW: number, surfaceH: number, natural: { w: number; h: number } | null): Placement | null {
  const k = surfaceW / doc.canvas.width;
  const local = t - el.start;
  const tr = resolveTransform(el, local);
  let bw: number;
  let bh: number;
  if (el.kind === 'sticker' || el.kind === 'graphic') {
    bw = el.width * k;
    bh = el.height * k;
  } else if (el.kind === 'text') {
    if (!natural) return null;
    bw = natural.w;
    bh = natural.h;
  } else {
    if (!natural) return null;
    const fit = Math.min(doc.canvas.width / natural.w, doc.canvas.height / natural.h);
    bw = natural.w * fit * k;
    bh = natural.h * fit * k;
  }
  if (!(bw > 0 && bh > 0)) return null;
  const m = composeMat(surfaceW / 2 + tr.x * k, surfaceH / 2 + tr.y * k, tr.rotation, tr.scale * tr.scaleX, tr.scale * tr.scaleY);
  return { bw, bh, m, opacity: tr.opacity * fadeFactor(el, local) };
}

function animatedText(el: EditElement & { kind: 'text' }, local: Tick): TextStyle {
  const s = el.text;
  if (!Object.keys(el.anim).length) return s;
  const num = (prop: string, base: number): number => {
    const v = readBase(el, prop);
    return typeof v === 'number' ? evalProp(el, prop, local, v) : base;
  };
  return {
    ...s,
    fontSize: Math.max(1, num('text.fontSize', s.fontSize)),
    letterSpacing: Math.max(-100, num('text.letterSpacing', s.letterSpacing)),
    lineHeight: Math.max(0.1, num('text.lineHeight', s.lineHeight)),
    plateRadius: Math.max(0, num('text.plateRadius', s.plateRadius)),
    strokeWidth: Math.max(0, num('text.strokeWidth', s.strokeWidth)),
    color: resolveColour(el, 'text.color', local, s.color),
    plateColor: resolveColour(el, 'text.plateColor', local, s.plateColor),
    strokeColor: resolveColour(el, 'text.strokeColor', local, s.strokeColor),
  };
}

function animatedGraphic(el: EditElement & { kind: 'graphic' }, local: Tick): GraphicStyle {
  const g = el.graphic;
  if (!Object.keys(el.anim).length) return g;
  const num = (prop: string, base: number): number => {
    const v = readBase(el, prop);
    return typeof v === 'number' ? evalProp(el, prop, local, v) : base;
  };
  return {
    ...g,
    stroke: Math.min(64, Math.max(0, num('graphic.stroke', g.stroke))),
    sides: Math.round(Math.min(12, Math.max(3, num('graphic.sides', g.sides)))),
    points: Math.round(Math.min(12, Math.max(3, num('graphic.points', g.points)))),
    depth: Math.min(99, Math.max(1, num('graphic.depth', g.depth))),
    radius: Math.max(0, num('graphic.radius', g.radius)),
    fill: resolveColour(el, 'graphic.fill', local, g.fill),
    strokeColor: resolveColour(el, 'graphic.strokeColor', local, g.strokeColor),
  };
}

function animatedEffects(el: EditElement, local: Tick): readonly EffectInstance[] {
  if (!el.effects.length) return el.effects;
  const animated = Object.keys(el.anim).some((k) => k.startsWith('fx.'));
  if (!animated) return el.effects;
  return el.effects.map((fx) => {
    const params: Record<string, number> = { ...fx.params };
    for (const key of Object.keys(fx.params)) {
      const prop = `fx.${fx.id}.${key}`;
      if (el.anim[prop]) params[key] = evalProp(el, prop, local, fx.params[key]);
    }
    return { ...fx, params };
  });
}

interface Drawable {
  src: CanvasImageSource;
  place: Placement;
}

function drawableFor(doc: EditDoc, el: EditElement, t: Tick, surface: RenderSurface, media: MediaResolver, srcT: Tick): Drawable | null {
  const local = t - el.start;
  const sw = surface.width;
  const sh = surface.height;
  switch (el.kind) {
    case 'video':
    case 'image': {
      const src = el.kind === 'video' ? media.videoFrame(el.media.$media, sourceTickOf(el, srcT)) : media.image(el.media.$media);
      if (!src) return null;
      const natural = sourceSize(src) ?? (el.width > 0 && el.height > 0 ? { w: el.width, h: el.height } : null);
      const place = placeElement(doc, el, t, sw, sh, natural);
      return place ? { src, place } : null;
    }
    case 'sticker': {
      let src: CanvasImageSource | null = media.sticker(el.sticker);
      if (!src) src = stickerRaster(el.sticker, 512)?.canvas ?? null;
      if (!src) return null;
      const place = placeElement(doc, el, t, sw, sh, null);
      return place ? { src, place } : null;
    }
    case 'graphic': {
      const place = placeElement(doc, el, t, sw, sh, null);
      if (!place) return null;
      const tr = resolveTransform(el, local);
      const drawn = Math.max(place.bw * tr.scale * tr.scaleX, place.bh * tr.scale * tr.scaleY);
      const q = Math.min(4, Math.max(1, Math.ceil(drawn / 512)));
      const r = graphicRaster(surface, animatedGraphic(el, local), place.bw, place.bh, q);
      return r ? { src: r.source, place } : null;
    }
    case 'text': {
      const tr = resolveTransform(el, local);
      const q = Math.min(4, Math.max(1, Math.ceil(Math.max(tr.scale * tr.scaleX, tr.scale * tr.scaleY))));
      const r = textRaster(surface, animatedText(el, local), sw, sh, q);
      if (!r) return null;
      const place = placeElement(doc, el, t, sw, sh, { w: r.width, h: r.height });
      return place ? { src: r.source, place } : null;
    }
    default:
      return null;
  }
}

function stamp(ctx: Ctx2D, d: Drawable): void {
  const { m, bw, bh } = d.place;
  ctx.setTransform(m[0], m[1], m[2], m[3], m[4], m[5]);
  ctx.drawImage(d.src, -bw / 2, -bh / 2, bw, bh);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

function resetState(ctx: Ctx2D): void {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.filter = 'none';
}

function drawElement(doc: EditDoc, el: EditElement, at: Tick, surface: RenderSurface, media: MediaResolver, mix = 1): void {
  const ctx = surface.ctx;
  const t = Math.min(el.start + el.duration - 1, Math.max(el.start, at));
  const local = t - el.start;
  const scale = surfaceScale(surface.width, surface.height);
  if (el.kind === 'effect') {
    const fx = animatedEffects(el, local);
    if (!fx.some((f) => f.enabled)) return;
    const opacity = resolveTransform(el, local).opacity * fadeFactor(el, local) * mix;
    if (opacity <= 0) return;
    const layer = surface.scratch(surface.width, surface.height);
    clearSurface(layer);
    layer.ctx.drawImage(ctx.canvas as CanvasImageSource, 0, 0);
    applyEffects(layer, fx, scale);
    resetState(ctx);
    ctx.globalAlpha = opacity;
    ctx.drawImage(layer.ctx.canvas as CanvasImageSource, 0, 0);
    resetState(ctx);
    return;
  }
  if (el.kind === 'audio') return;
  const d = drawableFor(doc, el, t, surface, media, at);
  if (!d) return;
  if (mix !== 1) d.place.opacity *= mix;
  const fx = animatedEffects(el, local).filter((f) => f.enabled);
  const maskable = el.kind === 'video' || el.kind === 'image' || el.kind === 'graphic';
  const mask = maskable && maskActive(el.mask) ? el.mask : null;
  if (!fx.length && !mask) {
    resetState(ctx);
    setBlend(ctx, el.blend);
    ctx.globalAlpha = d.place.opacity;
    stamp(ctx, d);
    resetState(ctx);
    return;
  }
  const layer = surface.scratch(surface.width, surface.height);
  clearSurface(layer);
  stamp(layer.ctx, d);
  if (fx.length) applyEffects(layer, fx, scale);
  if (mask) applyMask(layer, mask, d.place.bw, d.place.bh, d.place.m, surface.height / 1080);
  resetState(ctx);
  setBlend(ctx, el.blend);
  ctx.globalAlpha = d.place.opacity;
  ctx.drawImage(layer.ctx.canvas as CanvasImageSource, 0, 0);
  resetState(ctx);
}

function paintBackground(doc: EditDoc, order: EditTrack[], t: Tick, surface: RenderSurface, media: MediaResolver): void {
  const ctx = surface.ctx;
  const bg = doc.background;
  const w = surface.width;
  const h = surface.height;
  if (bg.kind === 'transparent') return;
  if (bg.kind === 'gradient') {
    if (!paintGradient(ctx, bg.gradient, 0, 0, w, h)) {
      ctx.fillStyle = bg.color || '#000000';
      ctx.fillRect(0, 0, w, h);
    }
    return;
  }
  ctx.fillStyle = bg.color || '#000000';
  ctx.fillRect(0, 0, w, h);
  if (bg.kind !== 'blur' || bg.blur <= 0) return;
  const layer = surface.scratch(w, h);
  clearSurface(layer);
  let drew = false;
  for (const track of order) {
    if (track.group !== 'main' || track.hidden) continue;
    for (const el of sortedElements(track.elements)) {
      if (el.hidden || !activeAt(el, t) || (el.kind !== 'video' && el.kind !== 'image')) continue;
      const src = el.kind === 'video' ? media.videoFrame(el.media.$media, sourceTickOf(el, t)) : media.image(el.media.$media);
      const size = src ? sourceSize(src) : null;
      if (!src || !size) continue;
      const cover = Math.max(w / size.w, h / size.h);
      layer.ctx.drawImage(src, (w - size.w * cover) / 2, (h - size.h * cover) / 2, size.w * cover, size.h * cover);
      drew = true;
    }
  }
  if (!drew) return;
  const s = surfaceScale(w, h);
  const sigma = bg.blur / 5;
  const blurred = { width: w, height: h, ctx: layer.ctx, scratch: (a: number, b: number) => surface.scratch(a, b) } as RenderSurface;
  applyEffects(blurred, [{ id: 'bg', type: 'blur', enabled: true, params: { intensity: Math.min(100, sigma) } }], s);
  resetState(ctx);
  ctx.drawImage(layer.ctx.canvas as CanvasImageSource, 0, 0);
}

export function renderFrame(doc: EditDoc, scene: EditScene, t: Tick, surface: RenderSurface, media: MediaResolver): void {
  const ctx = surface.ctx;
  clearSurface(surface);
  const order = drawOrder(scene);
  paintBackground(doc, order, t, surface, media);
  for (const track of order) {
    if (track.hidden) continue;
    for (const el of sortedElements(track.elements)) {
      if (el.hidden || !shownAt(track, el, t)) continue;
      drawElement(doc, el, t, surface, media, dissolveIn(track, el, t));
    }
  }
  resetState(ctx);
}

export type { LinearRgba };
