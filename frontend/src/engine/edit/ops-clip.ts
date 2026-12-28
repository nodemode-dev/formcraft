import { newId, validId } from '../scene/ids';
import { baseElement, cloneElement, DEFAULT_CLIP_TICKS } from './elements';
import { cropAnim, scaleAnim } from './curves';
import { placeElement } from './placement';
import {
  clampSpeed,
  frameDuration,
  hasSource,
  minDuration,
  sourceSpan,
  withTrimEnd,
  withTrimStart,
  type SourceElement,
} from './speed';
import { fpsValue, normaliseFps, secondsToTicks, snapToFrame } from './time';
import {
  allElements,
  currentScene,
  elementEnd,
  findElement,
  insertSorted,
  insertTrack,
  mapElements,
  newTrackFor,
  newTrackIndex,
  overlaps,
  patchById,
  trackAccepts,
  withScene,
} from './tracks';
import type {
  AudioElement,
  EditDoc,
  EditElement,
  EditScene,
  EditTrack,
  PlacementStrategy,
  Rational,
  Tick,
  VideoElement,
} from './types';

export interface MediaInfo {
  mediaId: string;
  kind: 'video' | 'image' | 'audio';
  durationSec: number | null;
  width: number;
  height: number;
  hasAudio: boolean;
  fps?: number;
  name: string;
}

export interface Added {
  doc: EditDoc;
  id: string;
}

const evenSize = (n: number): number => {
  const v = Math.max(2, Math.min(8192, Math.round(n)));
  return v - (v % 2);
};

const sceneEmpty = (scene: EditScene): boolean => scene.tracks.every((t) => t.elements.length === 0);

function idTaken(doc: EditDoc, id: string): boolean {
  return doc.scenes.some((s) => s.tracks.some((t) => t.elements.some((e) => e.id === id)));
}

export function applyFirstClip(doc: EditDoc, width: number, height: number, fps?: number): EditDoc {
  if (!(width > 0) || !(height > 0)) return doc;
  const w = evenSize(width);
  const h = evenSize(height);
  let next: EditDoc = { ...doc, canvas: { ...doc.canvas, width: w, height: h, mode: 'original', original: { width: w, height: h } } };
  if (fps && Number.isFinite(fps)) {
    const f = normaliseFps(fps);
    if (fpsValue(f) > fpsValue(doc.fps) && fpsValue(f) <= 120) next = { ...next, fps: f };
  }
  return next;
}

export function buildMediaElement(info: MediaInfo, fps: Rational): EditElement {
  const media = { $media: info.mediaId };
  const width = Math.max(1, Math.round(info.width) || 1);
  const height = Math.max(1, Math.round(info.height) || 1);
  if (info.kind === 'image') {
    return { ...baseElement('image', info.name), kind: 'image', media, width, height };
  }
  const source = info.durationSec && info.durationSec > 0 ? Math.max(1, secondsToTicks(info.durationSec)) : DEFAULT_CLIP_TICKS;
  const fields = {
    media,
    sourceDuration: source,
    trimStart: 0,
    trimEnd: 0,
    speed: 1,
    keepPitch: true,
    volumeDb: 0,
    width,
    height,
  };
  const duration = frameDuration(source, fps);
  if (info.kind === 'audio') {
    const el: AudioElement = { ...baseElement('audio', info.name, duration), kind: 'audio', ...fields, width: 0, height: 0 };
    return withTrimEnd(el, duration);
  }
  const el: VideoElement = {
    ...baseElement('video', info.name, duration),
    kind: 'video',
    ...fields,
    hasAudio: info.hasAudio,
    audioExtracted: false,
  };
  return withTrimEnd(el, duration);
}

export function addElementOp(
  doc: EditDoc,
  el: EditElement,
  at: Tick,
  strategy: PlacementStrategy = 'first-available',
  trackId?: string,
  srcFps?: number,
): Added {
  let d = doc;
  const dims = el as { width?: number; height?: number };
  if ((el.kind === 'video' || el.kind === 'image') && sceneEmpty(currentScene(d)) && dims.width && dims.height) {
    d = applyFirstClip(d, dims.width, dims.height, srcFps);
  }
  const id = validId(el.id) && !idTaken(d, el.id) ? el.id : newId();
  const placed: EditElement = {
    ...el,
    id,
    start: Math.max(0, snapToFrame(at, d.fps)),
    duration: Math.max(minDuration(d.fps), Math.round(el.duration)),
  };
  const res = placeElement(currentScene(d), placed, strategy, trackId);
  return { doc: withScene(d, res.scene), id };
}

export function addMediaClipOp(
  doc: EditDoc,
  info: MediaInfo,
  at: Tick,
  strategy: PlacementStrategy = 'first-available',
  trackId?: string,
): Added {
  let fps = doc.fps;
  if (info.kind !== 'audio' && sceneEmpty(currentScene(doc))) fps = applyFirstClip(doc, info.width, info.height, info.fps).fps;
  return addElementOp(doc, buildMediaElement(info, fps), at, strategy, trackId, info.fps);
}

function cut(el: EditElement, at: Tick, fps: Rational): { left: EditElement; right: EditElement } | null {
  const min = minDuration(fps);
  const leftDur = at - el.start;
  const rightDur = elementEnd(el) - at;
  if (leftDur < min || rightDur < min) return null;
  let left: EditElement = { ...el, duration: leftDur, anim: cropAnim(el.anim, 0, leftDur) };
  const clone = cloneElement(el);
  let right: EditElement = { ...clone, start: at, duration: rightDur, anim: cropAnim(clone.anim, leftDur, el.duration) };
  if (hasSource(left) && hasSource(right)) {
    left = left.reverse ? withTrimStart(left, leftDur) : withTrimEnd(left, leftDur);
    right = right.reverse ? withTrimEnd(right, rightDur) : withTrimStart(right, rightDur);
  }
  return { left, right };
}

export function splitOp(doc: EditDoc, ids: readonly string[] | null, at: Tick, side: 'both' | 'left' | 'right' = 'both'): EditDoc {
  const t = snapToFrame(at, doc.fps);
  const set = ids ? new Set(ids) : null;
  const scene = currentScene(doc);
  let changed = false;
  const tracks = scene.tracks.map((tr) => {
    let touched = false;
    const elements: EditElement[] = [];
    for (const e of tr.elements) {
      const cutPieces = !set || set.has(e.id) ? cut(e, t, doc.fps) : null;
      const pieces = cutPieces && { left: { ...cutPieces.left, fadeOut: undefined }, right: { ...cutPieces.right, fadeIn: undefined, dissolveIn: undefined } };
      if (!pieces) {
        elements.push(e);
        continue;
      }
      touched = true;
      if (side === 'left') elements.push({ ...pieces.right, id: e.id });
      else if (side === 'right') elements.push(pieces.left);
      else elements.push(pieces.left, pieces.right);
    }
    if (!touched) return tr;
    changed = true;
    return { ...tr, elements };
  });
  return changed ? withScene(doc, { ...scene, tracks }) : doc;
}

export function trimOp(doc: EditDoc, ids: readonly string[], edge: 'start' | 'end', dt: Tick): EditDoc {
  const scene = currentScene(doc);
  const set = new Set(ids);
  const min = minDuration(doc.fps);
  let lo = -Infinity;
  let hi = Infinity;
  const ripple = doc.view.ripple;
  const targets: { el: EditElement; trackId: string }[] = [];
  for (const tr of scene.tracks) {
    for (const e of tr.elements) {
      if (!set.has(e.id)) continue;
      targets.push({ el: e, trackId: tr.id });
      const others = tr.elements.filter((o) => o !== e);
      const rev = hasSource(e) && !!e.reverse;
      if (edge === 'start') {
        const prevEnd = others.filter((o) => elementEnd(o) <= e.start).reduce((m, o) => Math.max(m, elementEnd(o)), 0);
        let l = ripple ? -Infinity : -(e.start - prevEnd);
        if (hasSource(e)) l = Math.max(l, -Math.floor((rev ? e.trimEnd : e.trimStart) / e.speed));
        lo = Math.max(lo, l);
        hi = Math.min(hi, e.duration - min);
      } else {
        const nextStart = others.filter((o) => o.start >= elementEnd(e)).reduce((m, o) => Math.min(m, o.start), Infinity);
        let h = ripple ? Infinity : nextStart - elementEnd(e);
        if (hasSource(e)) h = Math.min(h, rev ? Math.floor(e.trimStart / e.speed) : Math.floor((e.sourceDuration - e.trimStart) / e.speed) - e.duration);
        lo = Math.max(lo, -(e.duration - min));
        hi = Math.min(hi, h);
      }
    }
  }
  if (!targets.length || lo > hi) return doc;
  const delta = Math.min(hi, Math.max(lo, snapToFrame(dt, doc.fps)));
  if (delta === 0) return doc;
  const replaced = new Map<string, EditElement>();
  for (const { el } of targets) {
    const shift = edge === 'start' ? delta : 0;
    const duration = edge === 'start' ? el.duration - delta : el.duration + delta;
    const anim = Object.keys(el.anim).length ? cropAnim(el.anim, shift, shift + duration) : el.anim;
    let next: EditElement = { ...el, start: edge === 'start' && !ripple ? el.start + delta : el.start, duration, anim };
    if (hasSource(next)) next = (edge === 'start') !== !!next.reverse ? withTrimStart(next, duration) : withTrimEnd(next, duration);
    replaced.set(el.id, next);
  }
  let tracks = scene.tracks.map((tr) => (tr.elements.some((e) => replaced.has(e.id)) ? { ...tr, elements: tr.elements.map((e) => replaced.get(e.id) ?? e) } : tr));
  if (ripple) {
    const move = edge === 'start' ? -delta : delta;
    const ends = new Map(targets.map((x) => [x.el.id, elementEnd(x.el)]));
    tracks = tracks.map((tr) => {
      const mine = tr.elements.filter((e) => ends.has(e.id)).sort((a, b) => (ends.get(b.id) ?? 0) - (ends.get(a.id) ?? 0));
      let elements = tr.elements;
      for (const m of mine) {
        const end = ends.get(m.id) ?? 0;
        elements = elements.map((e) => (e.id !== m.id && e.start >= end ? { ...e, start: e.start + move } : e));
      }
      return elements === tr.elements ? tr : { ...tr, elements };
    });
  }
  return withScene(doc, { ...scene, tracks });
}

function closeGaps(track: EditTrack, gone: readonly EditElement[]): EditTrack {
  let elements = track.elements;
  for (const g of gone.slice().sort((a, b) => b.start - a.start)) {
    const end = elementEnd(g);
    elements = elements.map((e) => (e.start >= end ? { ...e, start: e.start - g.duration } : e));
  }
  return { ...track, elements };
}

export function moveOp(doc: EditDoc, ids: readonly string[], dt: Tick, dTrack: number): EditDoc {
  const scene = currentScene(doc);
  const set = new Set(ids);
  const units: { idx: number; els: EditElement[] }[] = [];
  scene.tracks.forEach((t, idx) => {
    const els = t.elements.filter((e) => set.has(e.id));
    if (els.length) units.push({ idx, els });
  });
  if (!units.length) return doc;
  const all = units.flatMap((u) => u.els);
  const minStart = all.reduce((m, e) => Math.min(m, e.start), Infinity);
  let delta = snapToFrame(dt, doc.fps);
  if (minStart + delta < 0) delta = -minStart;
  const shift = Math.trunc(dTrack) || 0;
  if (delta === 0 && shift === 0) return doc;
  const mixed = all.some((e) => e.kind === 'audio') && all.some((e) => e.kind !== 'audio');
  const origIds = scene.tracks.map((t) => t.id);
  let stayed = 0;
  let work: EditTrack[] = scene.tracks.map((t) => {
    const stripped = { ...t, elements: t.elements.filter((e) => !set.has(e.id)) };
    return doc.view.ripple && shift !== 0 ? closeGaps(stripped, t.elements.filter((e) => set.has(e.id))) : stripped;
  });
  for (const u of units) {
    const moved = u.els.map((e) => ({ ...e, start: e.start + delta }));
    const raw = u.idx + shift;
    const target = raw >= 0 && raw < origIds.length ? work.find((t) => t.id === origIds[raw]) : undefined;
    const ok = target && !target.locked && moved.every((e) => trackAccepts(target, e) && !overlaps(target, e.start, elementEnd(e)));
    if (ok && target) {
      const lead = moved.reduce((m, e) => Math.min(m, e.start), Infinity);
      const pinned =
        target.group === 'main' && lead > 0 && !target.elements.some((o) => o.start < lead)
          ? moved.map((e) => ({ ...e, start: e.start - lead }))
          : moved;
      const fit = pinned === moved || pinned.every((e) => !overlaps(target, e.start, elementEnd(e)));
      const final = fit ? pinned : moved;
      if (shift === 0 && final.every((e, i) => e.start === u.els[i].start)) stayed++;
      work = work.map((t) => (t.id === target.id ? insertSorted(t, final) : t));
      continue;
    }
    if (mixed) return doc;
    const anchor = raw < 0 ? 0 : raw >= origIds.length ? work.length : work.findIndex((t) => t.id === origIds[raw]);
    const track: EditTrack = { ...newTrackFor(moved[0].kind), elements: moved };
    const index = newTrackIndex({ ...scene, tracks: work }, moved[0].kind, anchor);
    work = insertTrack({ ...scene, tracks: work }, track, index).tracks;
  }
  if (stayed === units.length) return doc;
  return withScene(doc, { ...scene, tracks: work });
}

export function removeOp(doc: EditDoc, ids: readonly string[]): EditDoc {
  const scene = currentScene(doc);
  const set = new Set(ids);
  let changed = false;
  const tracks = scene.tracks.map((t) => {
    const gone = t.elements.filter((e) => set.has(e.id));
    if (!gone.length) return t;
    changed = true;
    const kept = { ...t, elements: t.elements.filter((e) => !set.has(e.id)) };
    return doc.view.ripple ? closeGaps(kept, gone) : kept;
  });
  return changed ? withScene(doc, { ...scene, tracks }) : doc;
}

export function duplicateOp(doc: EditDoc, ids: readonly string[]): { doc: EditDoc; ids: string[] } {
  let scene = currentScene(doc);
  const set = new Set(ids);
  const sources = scene.tracks.filter((t) => t.elements.some((e) => set.has(e.id)));
  const made: string[] = [];
  for (const src of sources.slice().reverse()) {
    const clones = src.elements.filter((e) => set.has(e.id)).map((e) => cloneElement(e));
    made.unshift(...clones.map((c) => c.id));
    const anchor = scene.tracks.findIndex((t) => t.id === src.id);
    const track: EditTrack = { ...newTrackFor(clones[0].kind), elements: clones };
    scene = insertTrack(scene, track, newTrackIndex(scene, clones[0].kind, anchor));
  }
  return made.length ? { doc: withScene(doc, scene), ids: made } : { doc, ids: [] };
}

export function patchElementOp(doc: EditDoc, id: string, patch: Partial<EditElement>): EditDoc {
  const nested = new Set(['transform', 'text', 'graphic']);
  return withScene(
    doc,
    patchById(currentScene(doc), id, (el) => {
      const next = { ...el } as Record<string, unknown>;
      for (const [k, v] of Object.entries(patch)) {
        if (k === 'id' || k === 'kind') continue;
        const old = (el as unknown as Record<string, unknown>)[k];
        next[k] = nested.has(k) && v && typeof v === 'object' && old && typeof old === 'object' ? { ...(old as object), ...(v as object) } : v;
      }
      return next as unknown as EditElement;
    }),
  );
}

export function extractAudioOp(doc: EditDoc, id: string): { doc: EditDoc; id: string | null } {
  const scene = currentScene(doc);
  const found = findElement(scene, id);
  const el = found?.el;
  if (!el || el.kind !== 'video' || !el.hasAudio || el.audioExtracted) return { doc, id: null };
  const volume = el.anim.volumeDb;
  const audio: AudioElement = {
    ...baseElement('audio', el.name, el.duration),
    kind: 'audio',
    start: el.start,
    media: el.media,
    sourceDuration: el.sourceDuration,
    trimStart: el.trimStart,
    trimEnd: el.trimEnd,
    speed: el.speed,
    keepPitch: el.keepPitch,
    volumeDb: el.volumeDb,
    ...(el.reverse ? { reverse: true } : {}),
    ...(el.fadeIn ? { fadeIn: el.fadeIn } : {}),
    ...(el.fadeOut ? { fadeOut: el.fadeOut } : {}),
    width: 0,
    height: 0,
    muted: el.muted,
    anim: volume ? { volumeDb: volume } : {},
    extractedFrom: el.id,
  };
  const placed = placeElement(scene, audio, 'first-available');
  const marked = patchById(placed.scene, el.id, (e) => {
    const anim = { ...e.anim };
    delete anim.volumeDb;
    return { ...e, audioExtracted: true, anim } as EditElement;
  });
  return { doc: withScene(doc, marked), id: audio.id };
}

export type RecoverState = 'none' | 'untouched' | 'touched';

function pair(scene: EditScene, id: string): { video: VideoElement; audio: AudioElement | null } | null {
  const found = findElement(scene, id)?.el;
  if (!found) return null;
  const everything = allElements(scene);
  let video: VideoElement | undefined;
  if (found.kind === 'video') video = found;
  else if (found.kind === 'audio' && found.extractedFrom) {
    const parent = everything.find((e) => e.id === found.extractedFrom);
    if (parent && parent.kind === 'video') video = parent;
  }
  if (!video || !video.audioExtracted) return null;
  const vid = video;
  const audio = everything.find((e): e is AudioElement => e.kind === 'audio' && e.extractedFrom === vid.id) ?? null;
  return { video: vid, audio };
}

export function recoverState(doc: EditDoc, id: string): RecoverState {
  const p = pair(currentScene(doc), id);
  if (!p) return 'none';
  const { video, audio } = p;
  if (!audio) return 'untouched';
  const same =
    audio.media.$media === video.media.$media &&
    audio.start === video.start &&
    audio.duration === video.duration &&
    audio.trimStart === video.trimStart &&
    audio.trimEnd === video.trimEnd &&
    audio.speed === video.speed &&
    !audio.reverse === !video.reverse &&
    audio.effects.length === 0 &&
    Object.keys(audio.anim).every((k) => k === 'volumeDb');
  return same ? 'untouched' : 'touched';
}

export function recoverAudioOp(doc: EditDoc, id: string, force = false): EditDoc {
  const state = recoverState(doc, id);
  if (state === 'none' || (state === 'touched' && !force)) return doc;
  const scene = currentScene(doc);
  const p = pair(scene, id);
  if (!p) return doc;
  const audioId = p.audio?.id;
  const audio = p.audio;
  const restored = patchById(scene, p.video.id, (e) => {
    if (!audio) return { ...e, audioExtracted: false } as EditElement;
    const curve = audio.anim.volumeDb;
    const anim = curve ? { ...e.anim, volumeDb: curve } : e.anim;
    return { ...e, audioExtracted: false, volumeDb: audio.volumeDb, muted: audio.muted, anim } as EditElement;
  });
  const tracks = restored.tracks.map((t) => (audioId && t.elements.some((e) => e.id === audioId) ? { ...t, elements: t.elements.filter((e) => e.id !== audioId) } : t));
  return withScene(doc, { ...restored, tracks });
}

export function speedOp(doc: EditDoc, id: string, speed: number, keepPitch?: boolean): EditDoc {
  const scene = currentScene(doc);
  const found = findElement(scene, id);
  if (!found || !hasSource(found.el) || (found.el.kind === 'video' && found.el.freeze)) return doc;
  const el: SourceElement = found.el;
  const s = clampSpeed(speed);
  const duration = frameDuration(Math.round(sourceSpan(el) / s), doc.fps);
  if (s === el.speed && duration === el.duration && (keepPitch === undefined || keepPitch === el.keepPitch)) return doc;
  let next: SourceElement = { ...el, speed: s, keepPitch: keepPitch ?? el.keepPitch, duration, anim: scaleAnim(el.anim, duration / el.duration, duration) };
  next = withTrimEnd(next, duration);
  const track = found.track;
  const end = next.start + duration;
  const blocked = track.elements.some((o) => o.id !== el.id && o.start >= el.start && o.start < end);
  const growth = duration - el.duration;
  if (!blocked) return withScene(doc, patchById(scene, id, () => next));
  if (doc.view.ripple && growth > 0) {
    const oldEnd = elementEnd(el);
    const tracks = scene.tracks.map((t) =>
      t.id === track.id
        ? { ...t, elements: t.elements.map((e) => (e.id === id ? next : e.id !== id && e.start >= oldEnd ? { ...e, start: e.start + growth } : e)) }
        : t,
    );
    return withScene(doc, { ...scene, tracks });
  }
  const without = { ...scene, tracks: scene.tracks.map((t) => (t.id === track.id ? { ...t, elements: t.elements.filter((e) => e.id !== id) } : t)) };
  return withScene(doc, placeElement(without, next, 'above-source', track.id).scene);
}

function toggleFlag(doc: EditDoc, ids: readonly string[], flag: 'muted' | 'hidden'): EditDoc {
  const scene = currentScene(doc);
  const set = new Set(ids);
  const elOk = (e: EditElement): boolean => (flag === 'muted' ? e.kind === 'video' || e.kind === 'audio' : e.kind !== 'audio');
  const trOk = (t: EditTrack): boolean => (flag === 'muted' ? t.type === 'video' || t.type === 'audio' : t.type !== 'audio');
  const els = allElements(scene).filter((e) => set.has(e.id) && elOk(e));
  const trs = scene.tracks.filter((t) => set.has(t.id) && trOk(t));
  if (!els.length && !trs.length) return doc;
  const value = [...els, ...trs].some((x) => !x[flag]);
  const marked = mapElements(scene, (e) => (set.has(e.id) && elOk(e) && e[flag] !== value ? ({ ...e, [flag]: value } as EditElement) : e));
  const tracks = marked.tracks.map((t) => (set.has(t.id) && trOk(t) && t[flag] !== value ? { ...t, [flag]: value } : t));
  return withScene(doc, { ...marked, tracks });
}

export const toggleMuteOp = (doc: EditDoc, ids: readonly string[]): EditDoc => toggleFlag(doc, ids, 'muted');

export const toggleHideOp = (doc: EditDoc, ids: readonly string[]): EditDoc => toggleFlag(doc, ids, 'hidden');

export function removeMediaOp(doc: EditDoc, mediaId: string): EditDoc {
  let changed = false;
  const scenes = doc.scenes.map((s) => {
    let touched = false;
    const tracks = s.tracks.map((t) => {
      const elements = t.elements.filter((e) => !('media' in e && e.media.$media === mediaId));
      if (elements.length === t.elements.length) return t;
      touched = true;
      return { ...t, elements };
    });
    if (!touched) return s;
    changed = true;
    return { ...s, tracks };
  });
  return changed ? { ...doc, scenes } : doc;
}
