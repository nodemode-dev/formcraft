import { studios } from '../../../engine/studios';
import { setMaskOp } from '../../../engine/edit/ops-misc';
import { allElements, currentScene } from '../../../engine/edit/tracks';
import type { EditElement, Selection } from '../../../engine/edit/types';
import { t } from '../../i18n';
import type { Core } from './core';
import { setTrack } from './ops';

export function selectedElements(core: Core): EditElement[] {
  const ids = new Set(core.store.selection.clips);
  return allElements(currentScene(core.store.doc)).filter((e) => ids.has(e.id));
}

export function splitTargets(core: Core): EditElement[] {
  const at = core.playhead();
  const pool = core.store.selection.clips.length ? selectedElements(core) : allElements(currentScene(core.store.doc));
  return pool.filter((e) => e.start < at && at < e.start + e.duration);
}

export function keysValidity(core: Core): { ok: boolean; reason: string } {
  const keys: Selection['keyframes'] = core.store.selection.keyframes;
  if (!keys.length) return { ok: false, reason: t('Select a keyframe to edit its curve.') };
  const owner = keys[0].element;
  if (keys.some((k) => k.element !== owner)) return { ok: false, reason: t('Select keyframes from one clip.') };
  const found = core.store.elementById(owner);
  if (!found) return { ok: false, reason: t('Select a keyframe to edit its curve.') };
  for (const k of keys) {
    const list = found.el.anim[k.prop]?.keys ?? [];
    const i = list.findIndex((x) => x.id === k.key);
    if (i < 0 || i >= list.length - 1) return { ok: false, reason: t('The last keyframe of a property has no curve after it.') };
  }
  return { ok: true, reason: t('Edit the curve between keyframes') };
}

export interface Actions {
  split(side?: 'both' | 'left' | 'right'): void;
  remove(): void;
  duplicate(): void;
  snapping(): void;
  ripple(): void;
  bookmark(): void;
  selectAll(): void;
  deselect(): void;
  mute(): void;
  hide(): void;
  extract(): void;
  recover(): void;
  copy(): void;
  cut(): void;
  paste(): void;
  trackFlag(trackId: string, flag: 'muted' | 'hidden'): void;
  reveal(): void;
}

export function createActions(core: Core): Actions {
  const { store } = core;
  const ids = (): string[] => store.selection.clips.slice();
  return {
    split(side = 'both') {
      const picked = store.selection.clips.length ? ids() : null;
      store.split(picked, core.playhead(), side);
    },
    remove() {
      const picked = store.selection.maskPoints;
      if (picked.length) {
        const id = store.selection.clips.length === 1 ? store.selection.clips[0] : null;
        const mask = id ? (store.elementById(id)?.el.mask ?? null) : null;
        if (id && mask && mask.kind === 'pen') {
          const points = (mask.points ?? []).filter((_, i) => !picked.includes(i));
          store.transact('Delete mask point', (d) => setMaskOp(d, id, { ...mask, points, closed: !!mask.closed && points.length >= 3 }));
        }
        store.selectMaskPoints([]);
        return;
      }
      if (store.selection.clips.length) store.remove(ids());
    },
    duplicate() {
      if (!store.selection.clips.length) return;
      const made = store.duplicate(ids());
      if (made.length) store.select(made, 'replace');
    },
    snapping() {
      store.setView({ snapping: !store.doc.view.snapping });
    },
    ripple() {
      store.setView({ ripple: !store.doc.view.ripple });
    },
    bookmark() {
      store.toggleBookmark(core.playhead());
    },
    selectAll() {
      store.select(allElements(currentScene(store.doc)).map((e) => e.id), 'replace');
    },
    deselect() {
      store.clearSelection();
    },
    mute() {
      if (store.selection.clips.length) store.toggleMute(ids());
    },
    hide() {
      if (store.selection.clips.length) store.toggleHide(ids());
    },
    extract() {
      for (const el of selectedElements(core)) if (el.kind === 'video' && el.hasAudio && !el.audioExtracted) store.extractAudio(el.id);
    },
    recover() {
      for (const el of selectedElements(core)) {
        if (el.kind !== 'video' || !el.audioExtracted) continue;
        if (store.recoverState(el.id) === 'touched' && !window.confirm(t('The extracted audio was edited. Remove it and restore the clip sound?'))) continue;
        store.recoverAudio(el.id, true);
      }
    },
    copy() {
      store.copy();
    },
    cut() {
      if (!store.selection.clips.length) return;
      store.copy();
      store.remove(ids());
    },
    paste() {
      store.paste(core.playhead());
    },
    trackFlag(trackId, flag) {
      const tr = currentScene(store.doc).tracks.find((x) => x.id === trackId);
      if (!tr) return;
      store.transact(flag === 'muted' ? (tr.muted ? 'Unmute track' : 'Mute track') : tr.hidden ? 'Show track' : 'Hide track', (d) => setTrack(d, trackId, { [flag]: !tr[flag] }));
    },
    reveal() {
      void studios.activate('library');
    },
  };
}
