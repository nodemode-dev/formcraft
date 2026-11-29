import { currentScene, sortedElements, withScene } from '../../../engine/edit/tracks';
import type { EditDoc, EditElement, EditTrack, Tick } from '../../../engine/edit/types';

export interface Place {
  start?: Tick;
  duration?: Tick;
  trimStart?: Tick;
  trimEnd?: Tick;
  trackId?: string;
}

function patched(el: EditElement, p: Place): EditElement {
  const next: Record<string, unknown> = { ...el };
  if (p.start !== undefined) next.start = p.start;
  if (p.duration !== undefined) next.duration = p.duration;
  if (p.trimStart !== undefined && 'trimStart' in el) next.trimStart = p.trimStart;
  if (p.trimEnd !== undefined && 'trimEnd' in el) next.trimEnd = p.trimEnd;
  return next as unknown as EditElement;
}

export function placeAbsolute(doc: EditDoc, items: ReadonlyMap<string, Place>): EditDoc {
  const scene = currentScene(doc);
  const found = new Map<string, { el: EditElement; home: string }>();
  for (const t of scene.tracks) for (const e of t.elements) if (items.has(e.id)) found.set(e.id, { el: e, home: t.id });
  const known = new Set(scene.tracks.map((t) => t.id));
  const dest = (f: { el: EditElement; home: string }): string => {
    const want = items.get(f.el.id)?.trackId;
    return want !== undefined && known.has(want) ? want : f.home;
  };
  const tracks = scene.tracks.map((tr): EditTrack => {
    const keep = tr.elements.filter((e) => !items.has(e.id));
    if (keep.length === tr.elements.length && ![...found.values()].some((f) => dest(f) === tr.id)) return tr;
    const add: EditElement[] = [];
    for (const [id, f] of found) {
      const p = items.get(id) as Place;
      if (dest(f) === tr.id) add.push(patched(f.el, p));
    }
    return { ...tr, elements: sortedElements([...keep, ...add]) };
  });
  return withScene(doc, { ...scene, tracks });
}

export function setTrack(doc: EditDoc, trackId: string, patch: Partial<Pick<EditTrack, 'muted' | 'hidden' | 'name' | 'locked' | 'solo' | 'height'>>): EditDoc {
  const scene = currentScene(doc);
  return withScene(doc, { ...scene, tracks: scene.tracks.map((t) => (t.id === trackId ? { ...t, ...patch } : t)) });
}

export function placeKeys(doc: EditDoc, elementId: string, times: ReadonlyMap<string, Tick>): EditDoc {
  const scene = currentScene(doc);
  const tracks = scene.tracks.map((tr) => {
    if (!tr.elements.some((e) => e.id === elementId)) return tr;
    return {
      ...tr,
      elements: tr.elements.map((e) => {
        if (e.id !== elementId) return e;
        const anim: typeof e.anim = {};
        for (const [prop, curve] of Object.entries(e.anim)) {
          const keys = curve.keys.map((k) => (times.has(k.id) ? { ...k, t: times.get(k.id) as Tick } : k));
          keys.sort((a, b) => a.t - b.t);
          anim[prop] = { ...curve, keys };
        }
        return { ...e, anim };
      }),
    };
  });
  return withScene(doc, { ...scene, tracks });
}

export function placeBookmark(doc: EditDoc, id: string, t: Tick): EditDoc {
  const scene = currentScene(doc);
  return withScene(doc, { ...scene, bookmarks: scene.bookmarks.map((b) => (b.id === id ? { ...b, t } : b)) });
}
