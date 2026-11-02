import { allElements } from './tracks';
import type { EditScene, Selection } from './types';

export type SelectMode = 'replace' | 'toggle' | 'add';

export type KeySel = Selection['keyframes'][number];

export const emptySelection = (): Selection => ({ clips: [], keyframes: [], maskPoints: [] });

export const isEmptySelection = (s: Selection): boolean => !s.clips.length && !s.keyframes.length && !s.maskPoints.length;

export function activeSlot(s: Selection): 'maskPoints' | 'keyframes' | 'clips' | null {
  if (s.maskPoints.length) return 'maskPoints';
  if (s.keyframes.length) return 'keyframes';
  if (s.clips.length) return 'clips';
  return null;
}

function combine<T>(old: readonly T[], next: readonly T[], mode: SelectMode, same: (a: T, b: T) => boolean): T[] {
  const uniq: T[] = [];
  for (const n of next) if (!uniq.some((u) => same(u, n))) uniq.push(n);
  if (mode === 'replace') return uniq;
  if (mode === 'add') return [...old, ...uniq.filter((n) => !old.some((o) => same(o, n)))];
  const kept = old.filter((o) => !uniq.some((n) => same(o, n)));
  return [...kept, ...uniq.filter((n) => !old.some((o) => same(o, n)))];
}

const sameKey = (a: KeySel, b: KeySel): boolean => a.element === b.element && a.prop === b.prop && a.key === b.key;

const sameList = <T>(a: readonly T[], b: readonly T[]): boolean => a.length === b.length && a.every((v, i) => v === b[i]);

export function selectClips(sel: Selection, ids: readonly string[], mode: SelectMode = 'replace'): Selection {
  const clips = combine(sel.clips, ids, mode, (a, b) => a === b);
  if (sameList(clips, sel.clips)) return sel;
  const changedSet = mode === 'replace';
  return { clips, keyframes: changedSet ? [] : sel.keyframes, maskPoints: changedSet ? [] : sel.maskPoints };
}

export function selectKeyframes(sel: Selection, keys: readonly KeySel[], mode: SelectMode = 'replace'): Selection {
  const keyframes = combine(sel.keyframes, keys, mode, sameKey);
  if (keyframes.length === sel.keyframes.length && keyframes.every((k, i) => sameKey(k, sel.keyframes[i]))) return sel;
  return { ...sel, keyframes };
}

export function selectMaskPoints(sel: Selection, points: readonly number[], mode: SelectMode = 'replace'): Selection {
  const maskPoints = combine(sel.maskPoints, points, mode, (a, b) => a === b);
  return sameList(maskPoints, sel.maskPoints) ? sel : { ...sel, maskPoints };
}

export function clearMostSpecific(sel: Selection): { sel: Selection; cleared: boolean } {
  const slot = activeSlot(sel);
  if (!slot) return { sel, cleared: false };
  return { sel: { ...sel, [slot]: [] }, cleared: true };
}

export function sanitiseSelection(sel: Selection, scene: EditScene): Selection {
  if (isEmptySelection(sel)) return sel;
  const els = new Map(allElements(scene).map((e) => [e.id, e]));
  const clips = sel.clips.filter((id) => els.has(id));
  const keyframes = sel.keyframes.filter((k) => els.get(k.element)?.anim[k.prop]?.keys.some((x) => x.id === k.key));
  const maskPoints = clips.length === 1 && sel.maskPoints.length ? sel.maskPoints : [];
  if (clips.length === sel.clips.length && keyframes.length === sel.keyframes.length && maskPoints.length === sel.maskPoints.length) return sel;
  return { clips, keyframes, maskPoints };
}
