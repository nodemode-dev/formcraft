import { newId } from '../scene/ids';
import type { EditDoc, EditElement, EditScene, EditTrack, ElementKind, Tick, TrackGroup, TrackType } from './types';

export const elementEnd = (el: EditElement): Tick => el.start + el.duration;

export const TRACK_H_MIN = 25;
export const TRACK_H_MAX = 200;

export const soundTrack = (t: EditTrack): boolean => t.type === 'audio' || t.type === 'video';

export function trackAudible(scene: EditScene, track: EditTrack): boolean {
  if (track.muted) return false;
  const solo = scene.tracks.some((t) => t.solo && soundTrack(t));
  return !solo || !!track.solo;
}

export function trackTypeOf(kind: ElementKind): TrackType {
  switch (kind) {
    case 'video':
    case 'image':
      return 'video';
    case 'audio':
      return 'audio';
    case 'text':
      return 'text';
    case 'sticker':
    case 'graphic':
      return 'graphic';
    case 'effect':
      return 'effect';
  }
}

export const trackAccepts = (track: EditTrack, el: EditElement): boolean => track.type === trackTypeOf(el.kind);

const LABELS: Record<TrackType, string> = {
  video: 'Video',
  audio: 'Audio',
  text: 'Text',
  graphic: 'Graphics',
  effect: 'Effects',
};

export function makeTrack(group: TrackGroup, type: TrackType, elements: EditElement[] = []): EditTrack {
  return { id: newId(), group, type, name: group === 'main' ? 'Main' : LABELS[type], muted: false, hidden: false, elements };
}

export const compareElements = (a: EditElement, b: EditElement): number => a.start - b.start || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function sortedElements(list: EditElement[]): EditElement[] {
  for (let i = 1; i < list.length; i++) if (compareElements(list[i - 1], list[i]) > 0) return [...list].sort(compareElements);
  return list;
}

export function mainIndex(scene: EditScene): number {
  return scene.tracks.findIndex((t) => t.group === 'main');
}

export function currentScene(doc: EditDoc): EditScene {
  return doc.scenes.find((s) => s.id === doc.currentScene) ?? doc.scenes[0];
}

export function withScene(doc: EditDoc, scene: EditScene): EditDoc {
  const current = currentScene(doc);
  if (current === scene) return doc;
  return { ...doc, scenes: doc.scenes.map((s) => (s === current ? scene : s)) };
}

export function withTracks(scene: EditScene, tracks: EditTrack[]): EditScene {
  return { ...scene, tracks };
}

export function overlaps(track: EditTrack, start: Tick, end: Tick, ignore?: ReadonlySet<string>): boolean {
  for (const e of track.elements) {
    if (ignore && ignore.has(e.id)) continue;
    if (e.start < end && start < e.start + e.duration) return true;
  }
  return false;
}

export function insertSorted(track: EditTrack, els: EditElement[]): EditTrack {
  return { ...track, elements: sortedElements([...track.elements, ...els]) };
}

export function insertTrack(scene: EditScene, track: EditTrack, index: number): EditScene {
  const at = Math.max(0, Math.min(scene.tracks.length, index));
  const tracks = scene.tracks.slice();
  tracks.splice(at, 0, track);
  return { ...scene, tracks };
}

export function newTrackIndex(scene: EditScene, kind: ElementKind, anchor: number | null): number {
  const main = mainIndex(scene);
  if (kind === 'audio') return anchor === null ? main + 1 : Math.max(anchor, main + 1);
  if (kind === 'effect' && anchor === null) return 0;
  return anchor === null ? main : Math.min(anchor, main);
}

export function newTrackFor(kind: ElementKind): EditTrack {
  return makeTrack(kind === 'audio' ? 'audio' : 'overlay', trackTypeOf(kind));
}

export function mapElements(scene: EditScene, fn: (el: EditElement, track: EditTrack) => EditElement): EditScene {
  let changed = false;
  const tracks = scene.tracks.map((t) => {
    let touched = false;
    const elements = t.elements.map((e) => {
      const n = fn(e, t);
      if (n !== e) touched = true;
      return n;
    });
    if (!touched) return t;
    changed = true;
    return { ...t, elements };
  });
  return changed ? { ...scene, tracks } : scene;
}

export function patchById(scene: EditScene, id: string, fn: (el: EditElement) => EditElement): EditScene {
  return mapElements(scene, (e) => (e.id === id ? fn(e) : e));
}

export function allElements(scene: EditScene): EditElement[] {
  const out: EditElement[] = [];
  for (const t of scene.tracks) for (const e of t.elements) out.push(e);
  return out;
}

export function findElement(scene: EditScene, id: string): { el: EditElement; track: EditTrack; trackIndex: number } | null {
  for (let i = 0; i < scene.tracks.length; i++) {
    const el = scene.tracks[i].elements.find((e) => e.id === id);
    if (el) return { el, track: scene.tracks[i], trackIndex: i };
  }
  return null;
}

export function sceneEnd(scene: EditScene): Tick {
  let end = 0;
  for (const t of scene.tracks) for (const e of t.elements) end = Math.max(end, e.start + e.duration);
  return end;
}

export function settleScene(scene: EditScene): EditScene {
  let changed = false;
  let tracks = scene.tracks.map((t) => {
    let elements = sortedElements(t.elements);
    if (t.group === 'main' && elements.length && elements[0].start !== 0) {
      elements = [{ ...elements[0], start: 0 }, ...elements.slice(1)];
    }
    if (elements === t.elements) return t;
    changed = true;
    return { ...t, elements };
  });
  const kept = tracks.filter((t) => t.group === 'main' || t.elements.length > 0);
  if (kept.length !== tracks.length) {
    tracks = kept;
    changed = true;
  }
  return changed ? { ...scene, tracks } : scene;
}

export function settleDoc(doc: EditDoc): EditDoc {
  let changed = false;
  const scenes = doc.scenes.map((s) => {
    const n = settleScene(s);
    if (n !== s) changed = true;
    return n;
  });
  return changed ? { ...doc, scenes } : doc;
}
