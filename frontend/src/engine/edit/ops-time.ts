import { cloneElement } from './elements';
import { cropAnim } from './curves';
import { sourceTickOf } from './render/frame';
import { hasSource, minDuration, SPEED_MIN, withTrimEnd, withTrimStart } from './speed';
import { snapToFrame } from './time';
import { currentScene, elementEnd, findElement, sortedElements, withScene } from './tracks';
import type { EditDoc, EditElement, Tick, VideoElement } from './types';

export function slipRange(el: EditElement): { lo: Tick; hi: Tick } | null {
  if (!hasSource(el) || (el.kind === 'video' && el.freeze)) return null;
  const sign = el.reverse ? -1 : 1;
  const a = -el.trimStart * sign;
  const b = el.trimEnd * sign;
  return { lo: Math.min(a, b), hi: Math.max(a, b) };
}

export function slipOp(doc: EditDoc, id: string, dSource: Tick): EditDoc {
  const scene = currentScene(doc);
  const found = findElement(scene, id);
  if (!found || found.track.locked) return doc;
  const el = found.el;
  const range = slipRange(el);
  if (!range || !hasSource(el)) return doc;
  const d = Math.round(Math.min(range.hi, Math.max(range.lo, dSource)));
  if (d === 0) return doc;
  const move = el.reverse ? -d : d;
  const next = { ...el, trimStart: el.trimStart + move, trimEnd: el.trimEnd - move } as EditElement;
  const tracks = scene.tracks.map((t) => (t === found.track ? { ...t, elements: t.elements.map((e) => (e.id === id ? next : e)) } : t));
  return withScene(doc, { ...scene, tracks });
}

function resizeEnd(el: EditElement, duration: Tick): EditElement {
  const anim = Object.keys(el.anim).length ? cropAnim(el.anim, 0, duration) : el.anim;
  let next: EditElement = { ...el, duration, anim };
  if (hasSource(next)) next = next.reverse ? withTrimStart(next, duration) : withTrimEnd(next, duration);
  return next;
}

function resizeStart(el: EditElement, delta: Tick): EditElement {
  const duration = el.duration - delta;
  const anim = Object.keys(el.anim).length ? cropAnim(el.anim, delta, delta + duration) : el.anim;
  let next: EditElement = { ...el, start: el.start + delta, duration, anim };
  if (hasSource(next)) next = next.reverse ? withTrimEnd(next, duration) : withTrimStart(next, duration);
  return next;
}

const growLimit = (el: EditElement, atEnd: boolean): Tick => {
  if (!hasSource(el)) return Infinity;
  const room = atEnd !== !!el.reverse ? el.trimEnd : el.trimStart;
  return Math.floor(room / el.speed);
};

export function slideRange(doc: EditDoc, id: string): { lo: Tick; hi: Tick } | null {
  const scene = currentScene(doc);
  const found = findElement(scene, id);
  if (!found || found.track.locked) return null;
  const { el, track } = found;
  const min = minDuration(doc.fps);
  const others = track.elements.filter((o) => o.id !== id);
  const prev = others.find((o) => elementEnd(o) === el.start);
  const next = others.find((o) => o.start === elementEnd(el));
  const prevEnd = others.filter((o) => elementEnd(o) <= el.start).reduce((m, o) => Math.max(m, elementEnd(o)), 0);
  const nextStart = others.filter((o) => o.start >= elementEnd(el)).reduce((m, o) => Math.min(m, o.start), Infinity);
  let lo = -el.start;
  let hi = Infinity;
  if (prev) {
    lo = Math.max(lo, -(prev.duration - min));
    hi = Math.min(hi, growLimit(prev, true));
  } else lo = Math.max(lo, prevEnd - el.start);
  if (next) {
    hi = Math.min(hi, next.duration - min);
    lo = Math.max(lo, -growLimit(next, false));
  } else hi = Math.min(hi, nextStart - elementEnd(el));
  if (track.group === 'main' && el.start === 0) return null;
  return lo <= hi ? { lo, hi } : null;
}

export function slideOp(doc: EditDoc, id: string, dt: Tick): EditDoc {
  const range = slideRange(doc, id);
  if (!range) return doc;
  const delta = Math.min(range.hi, Math.max(range.lo, snapToFrame(dt, doc.fps)));
  if (delta === 0) return doc;
  const scene = currentScene(doc);
  const found = findElement(scene, id);
  if (!found) return doc;
  const { el, track } = found;
  const end = elementEnd(el);
  const elements = track.elements.map((o) => {
    if (o.id === id) return { ...o, start: o.start + delta };
    if (elementEnd(o) === el.start) return resizeEnd(o, o.duration + delta);
    if (o.start === end) return resizeStart(o, delta);
    return o;
  });
  const tracks = scene.tracks.map((t) => (t === track ? { ...t, elements: sortedElements(elements) } : t));
  return withScene(doc, { ...scene, tracks });
}

export function freezeFrameOp(doc: EditDoc, id: string, at: Tick, hold: Tick): { doc: EditDoc; id: string | null } {
  const scene = currentScene(doc);
  const found = findElement(scene, id);
  if (!found || found.track.locked || found.el.kind !== 'video' || found.el.freeze) return { doc, id: null };
  const el = found.el;
  const t = Math.min(elementEnd(el) - minDuration(doc.fps), Math.max(el.start, snapToFrame(at, doc.fps)));
  if (t < el.start) return { doc, id: null };
  const len = Math.max(minDuration(doc.fps), snapToFrame(hold, doc.fps));
  const frame = sourceTickOf(el, t);
  const still = cloneElement(el) as VideoElement;
  let freeze: VideoElement = {
    ...still,
    name: `${el.name} (freeze)`,
    start: t,
    duration: len,
    trimStart: frame,
    speed: SPEED_MIN,
    reverse: undefined,
    freeze: true,
    hasAudio: false,
    anim: {},
    fadeIn: undefined,
    fadeOut: undefined,
    dissolveIn: undefined,
  };
  freeze = withTrimEnd(freeze, len) as VideoElement;
  const elements: EditElement[] = [];
  for (const o of found.track.elements) {
    if (o.id !== id) {
      elements.push(o.start >= t ? { ...o, start: o.start + len } : o);
      continue;
    }
    if (t === el.start) {
      elements.push({ ...o, start: o.start + len, dissolveIn: undefined });
      continue;
    }
    const left = resizeEnd({ ...o, fadeOut: undefined }, t - o.start);
    const rightRaw = cloneElement(o);
    const right = resizeStart({ ...rightRaw, fadeIn: undefined, dissolveIn: undefined }, t - o.start);
    elements.push(left, { ...right, start: right.start + len });
  }
  elements.push(freeze);
  const tracks = scene.tracks.map((tr) => (tr === found.track ? { ...tr, elements: sortedElements(elements) } : tr));
  return { doc: withScene(doc, { ...scene, tracks }), id: freeze.id };
}

export function reverseOp(doc: EditDoc, ids: readonly string[]): EditDoc {
  const scene = currentScene(doc);
  const set = new Set(ids);
  const pool = scene.tracks.filter((t) => !t.locked).flatMap((t) => t.elements.filter((e) => set.has(e.id) && hasSource(e) && !(e.kind === 'video' && e.freeze)));
  if (!pool.length) return doc;
  const value = pool.some((e) => hasSource(e) && !e.reverse);
  const tracks = scene.tracks.map((t) => {
    if (t.locked || !t.elements.some((e) => pool.includes(e))) return t;
    return { ...t, elements: t.elements.map((e) => (pool.includes(e) ? ({ ...e, reverse: value || undefined } as EditElement) : e)) };
  });
  return withScene(doc, { ...scene, tracks });
}
