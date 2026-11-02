import { KEY_EPS, clampCurve, sampleCurve, sortKeys, upsertKey } from './curves';
import { isAnimatable, readBase, writeBase } from './paths';
import { frameStart, frameTicks, snapToFrame } from './time';
import { currentScene, patchById, withScene } from './tracks';
import type { AnimCurve, Bezier4, EditDoc, EditElement, Keyframe, KeyValue, Selection, Tick } from './types';

export type KeyRef = Selection['keyframes'][number];

function relative(el: EditElement, at: Tick, doc: EditDoc): Tick {
  return Math.min(el.duration, Math.max(0, snapToFrame(at, doc.fps) - el.start));
}

function patch(doc: EditDoc, id: string, fn: (el: EditElement) => EditElement): EditDoc {
  return withScene(doc, patchById(currentScene(doc), id, fn));
}

function lookup(doc: EditDoc, id: string): EditElement | undefined {
  for (const t of currentScene(doc).tracks) for (const e of t.elements) if (e.id === id) return e;
  return undefined;
}

export function valueAt(el: EditElement, prop: string, rel: Tick): KeyValue | undefined {
  const curve = el.anim[prop];
  if (curve && curve.keys.length) return sampleCurve(curve, rel);
  return readBase(el, prop);
}

export function toggleKeyOp(doc: EditDoc, id: string, prop: string, at: Tick): EditDoc {
  const el = lookup(doc, id);
  if (!el || !isAnimatable(prop)) return doc;
  const unsnapped = at - el.start;
  if (unsnapped < -KEY_EPS || unsnapped > el.duration + KEY_EPS) return doc;
  const rel = relative(el, at, doc);
  const curve = el.anim[prop];
  const hit = curve?.keys.find((k) => Math.abs(k.t - rel) <= KEY_EPS);
  if (hit && curve) {
    const keys = curve.keys.filter((k) => k !== hit);
    return patch(doc, id, (e) => {
      const anim = { ...e.anim };
      if (keys.length) anim[prop] = { ...curve, keys };
      else delete anim[prop];
      const next = { ...e, anim };
      return keys.length ? next : writeBase(next, prop, hit.v);
    });
  }
  const v = valueAt(el, prop, rel);
  if (v === undefined) return doc;
  return patch(doc, id, (e) => {
    const base: AnimCurve = e.anim[prop] ?? { keys: [], pre: 'hold', post: 'hold' };
    return { ...e, anim: { ...e.anim, [prop]: upsertKey(base, rel, v) } };
  });
}

export function setParamOp(doc: EditDoc, id: string, prop: string, value: KeyValue, at?: Tick): EditDoc {
  const el = lookup(doc, id);
  if (!el) return doc;
  const curve = el.anim[prop];
  if (curve && curve.keys.length && isAnimatable(prop)) {
    const rel = relative(el, at ?? doc.view.playhead, doc);
    return patch(doc, id, (e) => ({ ...e, anim: { ...e.anim, [prop]: upsertKey(curve, rel, value) } }));
  }
  const next = writeBase(el, prop, value);
  return next === el ? doc : patch(doc, id, () => next);
}

function groupKeys(keys: readonly KeyRef[]): Map<string, Map<string, Set<string>>> {
  const out = new Map<string, Map<string, Set<string>>>();
  for (const k of keys) {
    let props = out.get(k.element);
    if (!props) out.set(k.element, (props = new Map()));
    let ids = props.get(k.prop);
    if (!ids) props.set(k.prop, (ids = new Set()));
    ids.add(k.key);
  }
  return out;
}

function mapCurves(doc: EditDoc, keys: readonly KeyRef[], fn: (el: EditElement, prop: string, curve: AnimCurve, ids: Set<string>) => EditElement): EditDoc {
  let out = doc;
  for (const [elId, props] of groupKeys(keys)) {
    for (const [prop, ids] of props) {
      const el = lookup(out, elId);
      const curve = el?.anim[prop];
      if (!el || !curve) continue;
      out = patch(out, elId, (e) => fn(e, prop, e.anim[prop], ids));
    }
  }
  return out;
}

export function moveKeysOp(doc: EditDoc, keys: readonly KeyRef[], dt: Tick): EditDoc {
  const step = frameTicks(doc.fps);
  let delta = frameStart(Math.round(dt / step), doc.fps);
  let lo = -Infinity;
  let hi = Infinity;
  for (const [elId, props] of groupKeys(keys)) {
    const el = lookup(doc, elId);
    if (!el) continue;
    for (const [prop, ids] of props) {
      for (const k of el.anim[prop]?.keys ?? []) {
        if (!ids.has(k.id)) continue;
        lo = Math.max(lo, -k.t);
        hi = Math.min(hi, el.duration - k.t);
      }
    }
  }
  if (lo > hi) return doc;
  delta = Math.min(hi, Math.max(lo, delta));
  if (delta === 0) return doc;
  return mapCurves(doc, keys, (e, prop, curve, ids) => {
    const moved = curve.keys.filter((k) => ids.has(k.id)).map((k) => ({ ...k, t: k.t + delta }));
    const rest = curve.keys.filter((k) => !ids.has(k.id) && !moved.some((m) => Math.abs(m.t - k.t) <= KEY_EPS));
    return { ...e, anim: { ...e.anim, [prop]: { ...curve, keys: sortKeys([...rest, ...moved]) } } };
  });
}

export function removeKeysOp(doc: EditDoc, keys: readonly KeyRef[]): EditDoc {
  return mapCurves(doc, keys, (e, prop, curve, ids) => {
    const removed = curve.keys.filter((k) => ids.has(k.id));
    const left = curve.keys.filter((k) => !ids.has(k.id));
    if (!removed.length) return e;
    const anim = { ...e.anim };
    if (left.length) {
      anim[prop] = { ...curve, keys: left };
      return { ...e, anim };
    }
    delete anim[prop];
    return writeBase({ ...e, anim }, prop, removed[0].v);
  });
}

export function setKeyCurveOp(doc: EditDoc, keys: readonly KeyRef[], curve: Bezier4 | 'linear' | 'step'): EditDoc {
  const bez = Array.isArray(curve) ? clampCurve(curve) : null;
  const mode = bez ? (bez[0] === bez[1] && bez[2] === bez[3] ? 'linear' : 'bezier') : curve;
  return mapCurves(doc, keys, (e, prop, existing, ids) => {
    const list = existing.keys.map((k): Keyframe => {
      if (!ids.has(k.id)) return k;
      if (mode === 'bezier' && bez) return { ...k, seg: 'bezier', curve: bez };
      const { curve: dropped, ...rest } = k;
      void dropped;
      return { ...rest, seg: mode === 'step' ? 'step' : 'linear' };
    });
    return { ...e, anim: { ...e.anim, [prop]: { ...existing, keys: list } } };
  });
}
