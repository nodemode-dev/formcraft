import { newId } from '../scene/ids';
import { cloneElement } from './elements';
import { KEY_EPS, sortKeys } from './curves';
import { isAnimatable, readBase } from './paths';
import { placeElement } from './placement';
import { snapToFrame } from './time';
import { allElements, currentScene, patchById, withScene } from './tracks';
import type { EditDoc, EditElement, Keyframe, KeyValue, Selection, Tick } from './types';

interface ClipItem {
  el: EditElement;
  offset: Tick;
}

interface KeyItem {
  prop: string;
  t: Tick;
  v: KeyValue;
  seg: Keyframe['seg'];
  curve?: Keyframe['curve'];
  tangent: Keyframe['tangent'];
}

type Board = { kind: 'clips'; items: ClipItem[] } | { kind: 'keys'; source: string; items: KeyItem[] } | null;

let board: Board = null;

export const clipboardKind = (): 'clips' | 'keys' | null => (board ? board.kind : null);

export const clearClipboard = (): void => {
  board = null;
};

export function copyClips(elements: readonly EditElement[]): boolean {
  if (!elements.length) return false;
  const anchor = elements.reduce((m, e) => Math.min(m, e.start), Infinity);
  board = { kind: 'clips', items: elements.map((el) => ({ el, offset: el.start - anchor })) };
  return true;
}

export function copyKeys(doc: EditDoc, keys: Selection['keyframes']): boolean {
  const scene = currentScene(doc);
  const items: KeyItem[] = [];
  let source = '';
  for (const ref of keys) {
    const el = allElements(scene).find((e) => e.id === ref.element);
    const k = el?.anim[ref.prop]?.keys.find((x) => x.id === ref.key);
    if (!el || !k) continue;
    source = source || el.id;
    items.push({ prop: ref.prop, t: k.t, v: k.v, seg: k.seg, curve: k.curve, tangent: k.tangent });
  }
  if (!items.length) return false;
  const first = items.reduce((m, i) => Math.min(m, i.t), Infinity);
  board = { kind: 'keys', source, items: items.map((i) => ({ ...i, t: i.t - first })) };
  return true;
}

export function pasteClipsOp(doc: EditDoc, at: Tick): { doc: EditDoc; ids: string[] } {
  if (!board || board.kind !== 'clips') return { doc, ids: [] };
  const base = Math.max(0, snapToFrame(at, doc.fps));
  const items = board.items.slice().sort((a, b) => a.offset - b.offset);
  const map = new Map<string, string>();
  const clones = items.map((i) => {
    const c = cloneElement(i.el);
    map.set(i.el.id, c.id);
    return { c: { ...c, start: base + i.offset }, old: i.el };
  });
  const pairedAudio = new Set(items.map((i) => (i.el.kind === 'audio' ? i.el.extractedFrom : undefined)).filter(Boolean));
  let scene = currentScene(doc);
  const ids: string[] = [];
  for (const { c, old } of clones) {
    let el: EditElement = c;
    if (el.kind === 'audio') el = { ...el, extractedFrom: old.kind === 'audio' && old.extractedFrom ? map.get(old.extractedFrom) : undefined };
    if (el.kind === 'video' && el.audioExtracted && !pairedAudio.has(old.id)) el = { ...el, audioExtracted: false };
    scene = placeElement(scene, el, 'first-available').scene;
    ids.push(el.id);
  }
  return { doc: withScene(doc, scene), ids };
}

export function pasteKeysOp(doc: EditDoc, at: Tick, targets: readonly string[]): EditDoc {
  if (!board || board.kind !== 'keys') return doc;
  const ids = targets.length ? targets : [board.source];
  const items = board.items;
  let out = doc;
  for (const id of ids) {
    const el = allElements(currentScene(out)).find((e) => e.id === id);
    if (!el) continue;
    const rel = snapToFrame(at, out.fps) - el.start;
    out = withScene(
      out,
      patchById(currentScene(out), id, (e) => {
        let anim = e.anim;
        for (const item of items) {
          if (!isAnimatable(item.prop) || readBase(e, item.prop) === undefined) continue;
          const t = Math.min(e.duration, Math.max(0, rel + item.t));
          const curve = anim[item.prop] ?? { keys: [], pre: 'hold' as const, post: 'hold' as const };
          const key: Keyframe = { id: newId(), t, v: item.v, seg: item.seg, tangent: item.tangent, ...(item.curve ? { curve: item.curve } : {}) };
          const rest = curve.keys.filter((k) => Math.abs(k.t - t) > KEY_EPS);
          anim = { ...anim, [item.prop]: { ...curve, keys: sortKeys([...rest, key]) } };
        }
        return anim === e.anim ? e : { ...e, anim };
      }),
    );
  }
  return out;
}
