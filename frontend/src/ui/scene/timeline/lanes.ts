import type { Keyframe, Strip, Timeline } from '../../../engine/scene/types';
import { el, q, setAttr, setHidden, setStyleVar, setText } from '../../dom';
import { icon } from '../../icons';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { LANE_PAD, fraction } from './format';

export interface RowSpec {
  key: string;
  kind: 'keys' | 'clips';
  objectId: string;
  name: string;
  depth: number;
  index: number;
  plus: boolean;
}

export interface LaneEnv {
  ctx: SceneContext;
  width(): number;
}

type Item =
  | { key: string; type: 'link'; a: number; b: number }
  | { key: string; type: 'key'; k: Keyframe; picked: boolean }
  | { key: string; type: 'ease'; k: Keyframe; at: number; tight: boolean }
  | { key: string; type: 'strip'; s: Strip; picked: boolean; px: number }
  | { key: string; type: 'trans'; lead: Strip; at: number; tight: boolean };

const MIN_CHIP_GAP = 30;
const JOIN_CLEAR_PX = 28;
const NARROW_PX = 96;
const TINY_PX = 24;

const KEYS_ROW =
  '<div class="fc-tl-row" data-kind="keys">' +
  '<div class="fc-tl-label"><button type="button" class="fc-tl-name" data-act="name"></button></div>' +
  '<div class="fc-tl-lane"></div>' +
  `<div class="fc-tl-act"><button type="button" class="fc-tl-add" data-act="add-key" title="${t('Add keyframe at the playhead')}" aria-label="${t('Add keyframe at the playhead')}">${icon('tlKeyAdd', 16)}</button></div>` +
  '</div>';

const CLIPS_ROW =
  '<div class="fc-tl-row" data-kind="clips">' +
  '<div class="fc-tl-label"><span class="fc-tl-name is-sub"></span>' +
  `<button type="button" class="fc-tl-plus" data-act="pick-clip" hidden title="${t("Add one of this model's own animations")}" aria-label="${t("Add one of this model's own animations")}">${icon('plus', 14)}</button></div>` +
  `<div class="fc-tl-lane"><span class="fc-tl-hint">${t('Drop an animation here')}</span></div>` +
  '<div class="fc-tl-act"></div>' +
  '</div>';

export function createRow(spec: RowSpec): HTMLElement {
  const row = el<HTMLElement>(spec.kind === 'keys' ? KEYS_ROW : CLIPS_ROW);
  row.dataset.object = spec.objectId;
  return row;
}

function sync(container: HTMLElement, items: readonly Item[], update: (node: HTMLElement, item: Item) => void): void {
  const have = new Map<string, HTMLElement>();
  for (const child of Array.from(container.children) as HTMLElement[]) {
    const key = child.dataset.key;
    if (key !== undefined) have.set(key, child);
  }
  const wanted = new Set<string>();
  for (const item of items) {
    wanted.add(item.key);
    let node = have.get(item.key);
    if (!node) {
      node = make(item);
      node.dataset.key = item.key;
      container.append(node);
    }
    update(node, item);
  }
  for (const [key, node] of have) if (!wanted.has(key)) node.remove();
}

function make(item: Item): HTMLElement {
  switch (item.type) {
    case 'link':
      return el('<i class="fc-tl-link"></i>');
    case 'key':
      return el('<button type="button" class="fc-tl-key"><i></i></button>');
    case 'ease':
      return el(`<button type="button" class="fc-tl-ease" data-act="ease" title="${t('Edit easing')}" aria-label="${t('Edit easing')}"><i></i></button>`);
    case 'strip':
      return el(
        '<div class="fc-tl-strip"><span class="fc-tl-trim" data-edge="l"></span>' +
          `<button type="button" class="fc-tl-loop" data-act="loop">${icon('loop', 12)}</button>` +
          `<button type="button" class="fc-tl-x" data-act="remove-strip" title="${t('Remove clip')}" aria-label="${t('Remove clip')}">${icon('close', 12)}</button>` +
          '<span class="fc-tl-strip-name"></span><span class="fc-tl-trim" data-edge="r"></span></div>',
      );
    case 'trans':
      return el(`<button type="button" class="fc-tl-trans" data-act="trans">${icon('tlBlend', 14)}</button>`);
  }
}

function paint(node: HTMLElement, item: Item, duration: number): void {
  switch (item.type) {
    case 'link':
      setStyleVar(node, '--a', String(item.a));
      setStyleVar(node, '--b', String(item.b));
      return;
    case 'key': {
      node.dataset.id = item.k.id;
      setStyleVar(node, '--f', String(fraction(item.k.time, duration)));
      node.classList.toggle('is-picked', item.picked);
      setAttr(node, 'title', `${item.k.time.toFixed(2)} s`);
      setAttr(node, 'aria-label', `${t('Keyframe at')} ${item.k.time.toFixed(2)} s`);
      setAttr(node, 'aria-pressed', String(item.picked));
      return;
    }
    case 'ease':
      node.dataset.id = item.k.id;
      setStyleVar(node, '--f', String(item.at));
      node.classList.toggle('is-tight', item.tight);
      return;
    case 'strip': {
      const s = item.s;
      node.dataset.id = s.id;
      setStyleVar(node, '--f', String(fraction(s.start, duration)));
      setStyleVar(node, '--w', String(fraction(s.length, duration)));
      node.classList.toggle('is-picked', item.picked);
      node.classList.toggle('is-once', !s.loop);
      node.classList.toggle('is-narrow', item.px < NARROW_PX);
      node.classList.toggle('is-tiny', item.px < TINY_PX);
      setText(q(node, '.fc-tl-strip-name'), s.name);
      setAttr(node, 'title', `${s.name} · ${s.start.toFixed(2)} s, ${s.length.toFixed(2)} s`);
      const loop = q<HTMLButtonElement>(node, '.fc-tl-loop');
      setAttr(loop, 'aria-pressed', String(s.loop));
      const loopTitle = s.loop ? t('Looping: click to play once') : t('Plays once: click to loop');
      setAttr(loop, 'title', loopTitle);
      setAttr(loop, 'aria-label', loopTitle);
      return;
    }
    case 'trans': {
      const on = item.lead.blend !== null;
      node.dataset.lead = item.lead.id;
      setStyleVar(node, '--f', String(item.at));
      node.classList.toggle('is-on', on);
      node.classList.toggle('is-tight', item.tight);
      const title = on ? t('Edit transition') : t('Add transition');
      setAttr(node, 'title', title);
      setAttr(node, 'aria-label', title);
      setAttr(node, 'aria-pressed', String(on));
      return;
    }
  }
}

function keyItems(tl: Timeline, objectId: string, env: LaneEnv, pickId: string | null): Item[] {
  const keys = tl.tracks.find((tr) => tr.objectId === objectId)?.keys ?? [];
  const span = Math.max(1, env.width() - 2 * LANE_PAD);
  const items: Item[] = [];
  if (keys.length >= 2) items.push({ key: 'link', type: 'link', a: fraction(keys[0].time, tl.duration), b: fraction(keys[keys.length - 1].time, tl.duration) });
  for (const k of keys) items.push({ key: `k:${k.id}`, type: 'key', k, picked: k.id === pickId });
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i];
    const b = keys[i + 1];
    const px = ((b.time - a.time) / tl.duration) * span;
    items.push({ key: `e:${a.id}`, type: 'ease', k: a, at: fraction((a.time + b.time) / 2, tl.duration), tight: px < MIN_CHIP_GAP });
  }
  return items.sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
}

function stripItems(tl: Timeline, row: readonly Strip[], env: LaneEnv, pickId: string | null): Item[] {
  const span = Math.max(1, env.width() - 2 * LANE_PAD);
  const items: Item[] = [];
  for (const s of row) items.push({ key: `s:${s.id}`, type: 'strip', s, picked: s.id === pickId, px: (s.length / tl.duration) * span });
  for (let i = 0; i < row.length - 1; i++) {
    const lead = row[i];
    const next = row[i + 1];
    const edge = lead.start + lead.length;
    const tight = ((next.start - edge) / tl.duration) * span < JOIN_CLEAR_PX;
    items.push({ key: `x:${lead.id}`, type: 'trans', lead, at: fraction((edge + next.start) / 2, tl.duration), tight });
  }
  return items.sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
}

export function updateRow(node: HTMLElement, spec: RowSpec, env: LaneEnv): void {
  const { store, editor } = env.ctx;
  const tl = store.doc.timeline;
  const pick = editor.timelinePick;
  node.classList.toggle('is-selected', store.selected === spec.objectId);
  setStyleVar(node, '--depth', String(spec.depth));
  setStyleVar(node, '--i', String(spec.index));
  const lane = q(node, '.fc-tl-lane');
  if (spec.kind === 'keys') {
    const name = q(node, '.fc-tl-name');
    setText(name, spec.name);
    setAttr(name, 'title', spec.name);
    const pickId = pick && pick.kind === 'key' && pick.objectId === spec.objectId ? pick.id : null;
    sync(lane, keyItems(tl, spec.objectId, env, pickId), (n, item) => paint(n, item, tl.duration));
    return;
  }
  setText(q(node, '.fc-tl-name'), t('Animation'));
  setHidden(q(node, '.fc-tl-plus'), !spec.plus);
  const row = store.tl.strips(spec.objectId);
  const pickId = pick && pick.kind === 'strip' && pick.objectId === spec.objectId ? pick.id : null;
  setHidden(q(lane, '.fc-tl-hint'), row.length > 0);
  sync(lane, stripItems(tl, row, env, pickId), (n, item) => paint(n, item, tl.duration));
}
