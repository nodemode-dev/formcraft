import { newId } from '../scene/ids';
import { effectDefaults, MASKABLE } from './elements';
import { normaliseFps, sameFps, snapToFrame } from './time';
import { currentScene, makeTrack, patchById, withScene } from './tracks';
import type {
  Background,
  Bookmark,
  CanvasSize,
  EditDoc,
  EditElement,
  EditScene,
  EffectInstance,
  GuideState,
  Mask,
  Rational,
  Tick,
  TimelineView,
} from './types';

export const BOOKMARK_COLOR = '#ff9f1a';

export function addEffectOp(doc: EditDoc, id: string, type: string): EditDoc {
  return withScene(
    doc,
    patchById(currentScene(doc), id, (el) =>
      el.kind === 'audio' ? el : { ...el, effects: [...el.effects, { id: newId(), type, enabled: true, params: effectDefaults(type) }] },
    ),
  );
}

export function patchEffectOp(doc: EditDoc, id: string, effectId: string, patch: Partial<EffectInstance>): EditDoc {
  return withScene(
    doc,
    patchById(currentScene(doc), id, (el) => {
      if (!el.effects.some((e) => e.id === effectId)) return el;
      return {
        ...el,
        effects: el.effects.map((e) => (e.id === effectId ? { ...e, ...patch, id: e.id, params: { ...e.params, ...(patch.params ?? {}) } } : e)),
      };
    }),
  );
}

export function removeEffectOp(doc: EditDoc, id: string, effectId: string): EditDoc {
  return withScene(
    doc,
    patchById(currentScene(doc), id, (el) => {
      if (!el.effects.some((e) => e.id === effectId)) return el;
      const prefix = `fx.${effectId}.`;
      const anim = Object.fromEntries(Object.entries(el.anim).filter(([k]) => !k.startsWith(prefix)));
      return { ...el, effects: el.effects.filter((e) => e.id !== effectId), anim };
    }),
  );
}

export function moveEffectOp(doc: EditDoc, id: string, from: number, to: number): EditDoc {
  return withScene(
    doc,
    patchById(currentScene(doc), id, (el) => {
      const n = el.effects.length;
      if (from === to || from < 0 || from >= n || to < 0 || to >= n) return el;
      const effects = el.effects.slice();
      const [moved] = effects.splice(from, 1);
      effects.splice(to, 0, moved);
      return { ...el, effects };
    }),
  );
}

export function setMaskOp(doc: EditDoc, id: string, mask: Mask | null): EditDoc {
  return withScene(doc, patchById(currentScene(doc), id, (el) => (MASKABLE.includes(el.kind) ? ({ ...el, mask } as EditElement) : el)));
}

function mapBookmarks(doc: EditDoc, fn: (list: Bookmark[]) => Bookmark[]): EditDoc {
  const scene = currentScene(doc);
  const next = fn(scene.bookmarks);
  return next === scene.bookmarks ? doc : withScene(doc, { ...scene, bookmarks: next.slice().sort((a, b) => a.t - b.t) });
}

export function addBookmarkOp(doc: EditDoc, t: Tick): EditDoc {
  const at = Math.max(0, snapToFrame(t, doc.fps));
  return mapBookmarks(doc, (list) =>
    list.some((b) => b.t === at) ? list : [...list, { id: newId(), t: at, note: '', color: BOOKMARK_COLOR, duration: 0 }],
  );
}

export function toggleBookmarkOp(doc: EditDoc, t: Tick): EditDoc {
  const at = Math.max(0, snapToFrame(t, doc.fps));
  if (currentScene(doc).bookmarks.some((b) => b.t === at)) return mapBookmarks(doc, (list) => list.filter((b) => b.t !== at));
  return addBookmarkOp(doc, at);
}

export function patchBookmarkOp(doc: EditDoc, id: string, patch: Partial<Bookmark>): EditDoc {
  return mapBookmarks(doc, (list) => {
    const hit = list.find((b) => b.id === id);
    if (!hit) return list;
    const duration = patch.duration === undefined ? hit.duration : Math.max(0, snapToFrame(patch.duration, doc.fps));
    const next = {
      ...hit,
      note: typeof patch.note === 'string' ? patch.note : hit.note,
      color: typeof patch.color === 'string' && patch.color ? patch.color : hit.color,
      duration,
    };
    return next.note === hit.note && next.color === hit.color && next.duration === hit.duration ? list : list.map((b) => (b === hit ? next : b));
  });
}

export function moveBookmarkOp(doc: EditDoc, id: string, t: Tick): EditDoc {
  const at = Math.max(0, snapToFrame(t, doc.fps));
  return mapBookmarks(doc, (list) => {
    const hit = list.find((b) => b.id === id);
    if (!hit || hit.t === at || list.some((b) => b.t === at)) return list;
    return list.map((b) => (b === hit ? { ...b, t: at } : b));
  });
}

export function removeBookmarkOp(doc: EditDoc, id: string): EditDoc {
  return mapBookmarks(doc, (list) => (list.some((b) => b.id === id) ? list.filter((b) => b.id !== id) : list));
}

export function addSceneOp(doc: EditDoc, name: string): { doc: EditDoc; id: string } {
  const scene: EditScene = {
    id: newId(),
    name: name.trim() || `Scene ${doc.scenes.length + 1}`,
    main: false,
    tracks: [makeTrack('main', 'video')],
    bookmarks: [],
  };
  return { doc: { ...doc, scenes: [...doc.scenes, scene] }, id: scene.id };
}

export function removeSceneOp(doc: EditDoc, id: string): EditDoc {
  const scene = doc.scenes.find((s) => s.id === id);
  if (!scene) return doc;
  if (scene.main) throw new Error('Cannot delete main scene');
  const scenes = doc.scenes.filter((s) => s.id !== id);
  const main = scenes.find((s) => s.main) ?? scenes[0];
  return { ...doc, scenes, currentScene: doc.currentScene === id ? main.id : doc.currentScene };
}

export function switchSceneOp(doc: EditDoc, id: string): EditDoc {
  return doc.currentScene === id || !doc.scenes.some((s) => s.id === id) ? doc : { ...doc, currentScene: id };
}

export function setFpsOp(doc: EditDoc, fps: Rational): EditDoc {
  const next = normaliseFps(fps);
  return sameFps(next, doc.fps) ? doc : { ...doc, fps: next };
}

const even = (n: number, fallback: number): number => {
  const v = Number.isFinite(n) ? Math.max(2, Math.min(8192, Math.round(n))) : fallback;
  return v - (v % 2);
};

export function setCanvasOp(doc: EditDoc, patch: Partial<CanvasSize>): EditDoc {
  const c = doc.canvas;
  let width = patch.width === undefined ? c.width : even(patch.width, c.width);
  let height = patch.height === undefined ? c.height : even(patch.height, c.height);
  if (patch.mode === 'original' && c.original && patch.width === undefined && patch.height === undefined) {
    width = c.original.width;
    height = c.original.height;
  }
  let mode = patch.mode ?? c.mode;
  if (patch.mode === undefined && (width !== c.width || height !== c.height)) mode = 'custom';
  const original = patch.original === undefined ? c.original : patch.original;
  const lastCustom = patch.lastCustom !== undefined ? patch.lastCustom : mode === 'custom' ? { width, height } : c.lastCustom;
  const next: CanvasSize = { width, height, mode, lastCustom, original };
  const same =
    next.width === c.width &&
    next.height === c.height &&
    next.mode === c.mode &&
    JSON.stringify(next.lastCustom) === JSON.stringify(c.lastCustom) &&
    JSON.stringify(next.original) === JSON.stringify(c.original);
  return same ? doc : { ...doc, canvas: next };
}

const BACKGROUNDS = new Set(['color', 'gradient', 'blur', 'transparent']);

export function setBackgroundOp(doc: EditDoc, patch: Partial<Background>): EditDoc {
  const b = doc.background;
  const next: Background = {
    kind: patch.kind && BACKGROUNDS.has(patch.kind) ? patch.kind : b.kind,
    color: typeof patch.color === 'string' ? patch.color : b.color,
    gradient: typeof patch.gradient === 'string' ? patch.gradient : b.gradient,
    blur: patch.blur === undefined || !Number.isFinite(patch.blur) ? b.blur : Math.min(1000, Math.max(0, patch.blur)),
  };
  return next.kind === b.kind && next.color === b.color && next.gradient === b.gradient && next.blur === b.blur ? doc : { ...doc, background: next };
}

export function setGuidesOp(doc: EditDoc, patch: Partial<GuideState>): EditDoc {
  const g = doc.guides;
  const clamp = (v: number | undefined, old: number): number => (v === undefined || !Number.isFinite(v) ? old : Math.min(24, Math.max(1, Math.round(v))));
  const next: GuideState = {
    kind: patch.kind === 'none' || patch.kind === 'grid' || patch.kind === 'safe' ? patch.kind : g.kind,
    cols: clamp(patch.cols, g.cols),
    rows: clamp(patch.rows, g.rows),
  };
  return next.kind === g.kind && next.cols === g.cols && next.rows === g.rows ? doc : { ...doc, guides: next };
}

export function setViewOp(doc: EditDoc, patch: Partial<TimelineView>): EditDoc {
  const v = doc.view;
  const num = (x: number | undefined, old: number, min: number): number => (x === undefined || !Number.isFinite(x) ? old : Math.max(min, x));
  const next: TimelineView = {
    zoom: patch.zoom !== undefined && Number.isFinite(patch.zoom) && patch.zoom > 0 ? patch.zoom : v.zoom,
    scrollX: num(patch.scrollX, v.scrollX, 0),
    scrollY: num(patch.scrollY, v.scrollY, 0),
    snapping: typeof patch.snapping === 'boolean' ? patch.snapping : v.snapping,
    ripple: typeof patch.ripple === 'boolean' ? patch.ripple : v.ripple,
    playhead: patch.playhead === undefined || !Number.isFinite(patch.playhead) ? v.playhead : Math.max(0, Math.round(patch.playhead)),
    markIn: patch.markIn === undefined || !Number.isFinite(patch.markIn) ? v.markIn : patch.markIn < 0 ? undefined : Math.round(patch.markIn),
    markOut: patch.markOut === undefined || !Number.isFinite(patch.markOut) ? v.markOut : patch.markOut < 0 ? undefined : Math.round(patch.markOut),
  };
  const same = (Object.keys(next) as (keyof TimelineView)[]).every((k) => next[k] === v[k]);
  return same ? doc : { ...doc, view: next };
}
