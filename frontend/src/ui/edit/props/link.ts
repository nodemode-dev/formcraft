import { setParamOp } from '../../../engine/edit/ops-key';
import { hexToLinear } from '../../../engine/edit/paths';
import { frameTicks } from '../../../engine/edit/time';
import type { EditDoc, EditElement, EditScene, KeyValue, Tick } from '../../../engine/edit/types';
import type { Keyframe } from '../../../engine/edit/types';

export function sceneOf(doc: EditDoc): EditScene | undefined {
  return doc.scenes.find((s) => s.id === doc.currentScene);
}

export function mapElement(doc: EditDoc, id: string, fn: (e: EditElement) => EditElement): EditDoc {
  let hit = false;
  const scenes = doc.scenes.map((scene) => {
    if (scene.id !== doc.currentScene) return scene;
    const tracks = scene.tracks.map((track) => {
      const at = track.elements.findIndex((e) => e.id === id);
      if (at < 0) return track;
      const next = fn(track.elements[at]);
      if (next === track.elements[at]) return track;
      hit = true;
      const elements = track.elements.slice();
      elements[at] = next;
      return { ...track, elements };
    });
    return hit ? { ...scene, tracks } : scene;
  });
  return hit ? { ...doc, scenes } : doc;
}

export function localTick(el: EditElement, playhead: Tick): Tick {
  return Math.min(el.duration, Math.max(0, playhead - el.start));
}

export function insideClip(el: EditElement, playhead: Tick): boolean {
  return playhead >= el.start && playhead <= el.start + el.duration;
}

export function keyAt(el: EditElement, prop: string, playhead: Tick, fps: EditDoc['fps']): Keyframe | null {
  const curve = el.anim[prop];
  if (!curve) return null;
  const local = playhead - el.start;
  const tol = Math.max(1, Math.floor(frameTicks(fps) / 2));
  return curve.keys.find((k) => Math.abs(k.t - local) <= tol) ?? null;
}

export function keyValueOf(value: number | string): KeyValue | null {
  if (typeof value === 'number') return value;
  return hexToLinear(value);
}

export function applyParam(doc: EditDoc, id: string, prop: string, value: number | string, playhead: Tick): EditDoc {
  const kv = keyValueOf(value);
  return kv === null ? doc : setParamOp(doc, id, prop, kv, playhead);
}
