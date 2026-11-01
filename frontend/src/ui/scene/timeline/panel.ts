import { frameTime } from '../../../engine/scene/tl-core';
import { EASE, type Bezier } from '../../../engine/scene/types';
import { el, patchList, q, setAttr, setDisabled, setHidden, setStyleVar, setText, setTitle } from '../../dom';
import { icon } from '../../icons';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import type { DurationField } from './duration';
import { LANE_PAD, fraction, rulerMarks, timeAt, timecode } from './format';
import { startKeyDrag, startScrub, startStripDrag, startTrim, type GestureEnv } from './gestures';
import { createRow, updateRow, type LaneEnv, type RowSpec } from './lanes';
import { openMotion } from './motion';
import { addClip, deletePick, keyAtPlayhead } from './ops';
import { openClipPicker } from './picker';

export interface Panel {
  readonly node: HTMLElement;
  paint(): void;
  paintTime(): void;
  rowAt(clientX: number, clientY: number): { objectId: string; time: number } | null;
  markDrop(objectId: string | null): void;
  reveal(objectId: string): void;
  height(): number;
}

const HTML =
  `<section class="fc-tl-ed" hidden aria-label="${t('Timeline')}">` +
  '<header class="fc-tl-head">' +
  '<div class="fc-tl-group">' +
  `<button type="button" class="fc-tl-btn" data-act="start" title="${t('Go to the start')}" aria-label="${t('Go to the start')}">${icon('sbSkipStart', 16)}</button>` +
  '<button type="button" class="fc-tl-btn" data-act="play">' +
  `<span data-k="play">${icon('play', 16)}</span><span data-k="pause" hidden>${icon('pause', 16)}</span></button>` +
  `<button type="button" class="fc-tl-btn" data-act="end" title="${t('Go to the end')}" aria-label="${t('Go to the end')}">${icon('sbSkipEnd', 16)}</button>` +
  '</div>' +
  '<div class="fc-tl-clock"><span class="fc-tl-code">0:00:00</span><span class="fc-tl-of">/</span><span class="fc-tl-dur-slot"></span></div>' +
  '<div class="fc-tl-group">' +
  `<button type="button" class="fc-tl-btn" data-act="focus" aria-pressed="false" title="${t('Show only the selected object')}" aria-label="${t('Show only the selected object')}">${icon('tlCrosshair', 16)}</button>` +
  `<button type="button" class="fc-tl-btn" data-act="collapse" title="${t('Hide the timeline')}" aria-label="${t('Hide the timeline')}">${icon('chevronDown', 16)}</button>` +
  '</div>' +
  '</header>' +
  '<div class="fc-tl-grid">' +
  '<div class="fc-tl-rulerrow"><div class="fc-tl-corner"></div>' +
  `<div class="fc-tl-ruler" role="slider" aria-label="${t('Playhead')}"><div class="fc-tl-marks"></div></div>` +
  '<div class="fc-tl-act"></div></div>' +
  '<div class="fc-tl-rows"><div class="fc-tl-list"></div>' +
  `<p class="fc-tl-empty" hidden>${t('Add objects to the scene to start animating.')}</p></div>` +
  '<div class="fc-tl-overlay"><i class="fc-tl-ph"></i></div>' +
  '</div>' +
  '<footer class="fc-tl-foot">' +
  `<p class="fc-tl-tip">${t('Press I to key the selected object at the playhead. Drag a diamond to move it.')}</p>` +
  `<button type="button" class="fc-tl-text" data-act="delete" disabled>${t('Delete')}</button>` +
  `<button type="button" class="fc-tl-text" data-act="cancel" disabled>${t('Cancel')}</button>` +
  `<button type="button" class="fc-tl-text is-primary" data-act="save" disabled>${t('Save')}</button>` +
  '</footer>' +
  '</section>';

export function createPanel(ctx: SceneContext, duration: DurationField, collapse: () => void): Panel {
  const { store, editor, view } = ctx;
  const node = el<HTMLElement>(HTML);
  const grid = q(node, '.fc-tl-grid');
  const ruler = q(node, '.fc-tl-ruler');
  const marks = q(node, '.fc-tl-marks');
  const rows = q(node, '.fc-tl-rows');
  const list = q(node, '.fc-tl-list');
  const empty = q(node, '.fc-tl-empty');
  const overlay = q(node, '.fc-tl-overlay');
  const code = q(node, '.fc-tl-code');
  const playBtn = q<HTMLButtonElement>(node, '[data-act="play"]');
  const playIcon = q(playBtn, '[data-k="play"]');
  const pauseIcon = q(playBtn, '[data-k="pause"]');
  const focusBtn = q<HTMLButtonElement>(node, '[data-act="focus"]');
  const deleteBtn = q<HTMLButtonElement>(node, '[data-act="delete"]');
  const cancelBtn = q<HTMLButtonElement>(node, '[data-act="cancel"]');
  const saveBtn = q<HTMLButtonElement>(node, '[data-act="save"]');
  q(node, '.fc-tl-dur-slot').replaceWith(duration.node);

  let width = 0;
  let seen: string | null = null;
  let dropId: string | null = null;
  const env: LaneEnv = { ctx, width: () => width };

  const seek = (time: number): void => {
    editor.setPlaying(false);
    editor.setPlayhead(time);
  };
  const gestures: GestureEnv = { ctx, seek };

  const measure = (): boolean => {
    const next = ruler.getBoundingClientRect().width;
    if (next === width || next <= 0) return false;
    width = next;
    setStyleVar(grid, '--span', `${Math.max(1, width - 2 * LANE_PAD)}px`);
    return true;
  };

  const embedded = (id: string): number => view.builtFor(id)?.skinned?.clips.length ?? 0;

  const specs = (): RowSpec[] => {
    const out: RowSpec[] = [];
    const only = editor.timelineFocus ? store.selected : null;
    const walk = (parent: string | null, depth: number): void => {
      for (const o of store.children(parent)) {
        if (only === null || o.id === only) {
          out.push({ key: `k:${o.id}`, kind: 'keys', objectId: o.id, name: o.name, depth, index: out.length, plus: false });
          const clips = embedded(o.id);
          if (o.kind === 'model' && (o.role === 'character' || editor.isRigged(o.id) || clips > 0 || store.tl.strips(o.id).length > 0)) {
            out.push({ key: `c:${o.id}`, kind: 'clips', objectId: o.id, name: o.name, depth, index: out.length, plus: clips > 0 });
          }
        }
        if (o.kind === 'group') walk(o.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  };

  const rowNode = (objectId: string, kind: 'keys' | 'clips'): HTMLElement | null =>
    list.querySelector<HTMLElement>(`.fc-tl-row[data-kind="${kind}"][data-object="${CSS.escape(objectId)}"]`);

  const ensureVisible = (row: HTMLElement | null): void => {
    if (!row) return;
    const top = Number(row.style.getPropertyValue('--i')) * row.offsetHeight;
    const bottom = top + row.offsetHeight;
    if (top < rows.scrollTop) rows.scrollTop = top;
    else if (bottom > rows.scrollTop + rows.clientHeight) rows.scrollTop = bottom - rows.clientHeight;
  };

  const paintRuler = (): void => {
    const tl = store.doc.timeline;
    const key = String(tl.duration);
    if (marks.dataset.key === key) return;
    marks.dataset.key = key;
    const fragment = document.createDocumentFragment();
    for (const m of rulerMarks(tl.duration)) {
      const tick = document.createElement('i');
      tick.className = 'fc-tl-mark';
      tick.dataset.k = m.kind;
      tick.style.setProperty('--f', String(fraction(m.t, tl.duration)));
      if (m.label) {
        const label = document.createElement('b');
        label.textContent = m.label;
        tick.append(label);
      }
      fragment.append(tick);
    }
    marks.replaceChildren(fragment);
  };

  const validPick = (): boolean => {
    const pick = editor.timelinePick;
    if (!pick) return true;
    const tl = store.doc.timeline;
    return pick.kind === 'key'
      ? !!tl.tracks.find((tr) => tr.objectId === pick.objectId)?.keys.some((k) => k.id === pick.id)
      : tl.strips.some((s) => s.id === pick.id);
  };

  const paintTime = (): void => {
    const tl = store.doc.timeline;
    setText(code, timecode(tl, editor.playhead));
    setStyleVar(overlay, '--f', String(fraction(editor.playhead, tl.duration)));
  };

  const paint = (): void => {
    const tl = store.doc.timeline;
    measure();
    paintRuler();
    duration.paint();
    if (!validPick()) editor.setTimelinePick(null);
    const items = specs();
    const blank = !store.objects.some((o) => o.kind !== 'camera');
    setStyleVar(list, '--n', String(blank ? 0 : items.length));
    patchList<RowSpec>(list, blank ? [] : items, {
      key: (spec) => spec.key,
      create: (spec) => {
        const row = createRow(spec);
        updateRow(row, spec, env);
        return row;
      },
      update: (row, spec) => updateRow(row, spec, env),
    });
    setHidden(empty, !blank);
    setHidden(playIcon, editor.playing);
    setHidden(pauseIcon, !editor.playing);
    const playLabel = editor.playing ? t('Pause') : t('Play');
    setTitle(playBtn, playLabel);
    setAttr(playBtn, 'aria-label', playLabel);
    setAttr(focusBtn, 'aria-pressed', String(editor.timelineFocus));
    node.classList.toggle('is-focus', editor.timelineFocus);
    setDisabled(deleteBtn, editor.timelinePick === null);
    setDisabled(cancelBtn, !store.tl.modified);
    setDisabled(saveBtn, !store.tl.modified);
    setAttr(ruler, 'aria-valuemin', '0');
    setAttr(ruler, 'aria-valuemax', String(tl.duration));
    setAttr(ruler, 'aria-valuenow', String(editor.playhead));
    for (const row of Array.from(list.children) as HTMLElement[]) row.classList.toggle('is-drop', row.dataset.kind === 'clips' && row.dataset.object === dropId);
    paintTime();
    if (store.selected !== seen) {
      seen = store.selected;
      if (seen) ensureVisible(rowNode(seen, 'keys'));
    }
  };

  const openEase = (anchor: HTMLElement, objectId: string, keyId: string): void => {
    const keysOf = (): readonly { id: string; ease: Bezier }[] => store.doc.timeline.tracks.find((tr) => tr.objectId === objectId)?.keys ?? [];
    const key = keysOf().find((k) => k.id === keyId);
    if (!key) return;
    openMotion(ctx, anchor, {
      title: 'Motion',
      curve: key.ease,
      gesture: 'Change easing',
      apply: (curve) => store.tl.setEase(objectId, keyId, curve).ok,
      alive: () => {
        const keys = keysOf();
        const at = keys.findIndex((k) => k.id === keyId);
        return at >= 0 && at < keys.length - 1;
      },
    });
  };

  const openBlend = (anchor: HTMLElement, leadId: string): void => {
    const lead = store.doc.timeline.strips.find((s) => s.id === leadId);
    if (!lead) return;
    openMotion(ctx, anchor, {
      title: 'Transition',
      curve: lead.blend ?? ([...EASE.inOut] as Bezier),
      gesture: lead.blend ? 'Change blend curve' : 'Add blend',
      init: lead.blend
        ? undefined
        : () => {
            const result = store.tl.addTransition(leadId);
            if (!result.ok) ctx.toast(t(result.reason), 'warning', { key: 'tl-blend' });
            return result.ok;
          },
      apply: (curve) => store.tl.setTransitionEase(leadId, curve).ok,
      alive: () => !!store.doc.timeline.strips.find((s) => s.id === leadId)?.blend,
      remove: () => void store.tl.removeTransition(leadId),
    });
  };

  const laneOf = (row: HTMLElement): HTMLElement => q(row, '.fc-tl-lane');

  rows.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !(e.target instanceof Element)) return;
    const target = e.target;
    const row = target.closest<HTMLElement>('.fc-tl-row');
    if (!row || !list.contains(row)) return;
    const objectId = row.dataset.object ?? '';
    const lane = laneOf(row);
    const key = target.closest<HTMLElement>('.fc-tl-key');
    if (key) {
      e.preventDefault();
      startKeyDrag(gestures, e, objectId, key.dataset.id ?? '', lane);
      return;
    }
    const trim = target.closest<HTMLElement>('.fc-tl-trim');
    const strip = target.closest<HTMLElement>('.fc-tl-strip');
    if (trim && strip) {
      e.preventDefault();
      startTrim(gestures, e, strip.dataset.id ?? '', trim.dataset.edge === 'l' ? 'l' : 'r', lane);
      return;
    }
    if (strip && !target.closest('button')) {
      e.preventDefault();
      startStripDrag(gestures, e, strip.dataset.id ?? '', lane);
      return;
    }
    if (!target.closest('button') && lane.contains(target)) {
      editor.setTimelinePick(null);
      store.select(objectId);
    }
  });

  rows.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const button = e.target.closest<HTMLElement>('[data-act]');
    const row = e.target.closest<HTMLElement>('.fc-tl-row');
    if (!button || !row) return;
    const objectId = row.dataset.object ?? '';
    switch (button.dataset.act) {
      case 'name':
        store.select(objectId);
        break;
      case 'add-key':
        store.select(objectId);
        keyAtPlayhead(ctx, objectId);
        break;
      case 'pick-clip':
        store.select(objectId);
        openClipPicker(ctx, button, objectId, (index, name) => {
          void addClip(ctx, objectId, { embedded: index }, name, { start: editor.playhead });
        });
        break;
      case 'ease':
        openEase(button, objectId, button.dataset.id ?? '');
        break;
      case 'trans':
        openBlend(button, button.dataset.lead ?? '');
        break;
      case 'loop': {
        const id = button.closest<HTMLElement>('.fc-tl-strip')?.dataset.id ?? '';
        const strip = store.doc.timeline.strips.find((s) => s.id === id);
        if (strip) store.tl.setLoop(id, !strip.loop);
        break;
      }
      case 'remove-strip': {
        const id = button.closest<HTMLElement>('.fc-tl-strip')?.dataset.id ?? '';
        store.tl.removeStrip(id);
        break;
      }
      default:
        break;
    }
  });

  rows.addEventListener('click', (e) => {
    if (!(e.target instanceof Element) || e.detail !== 0) return;
    const key = e.target.closest<HTMLElement>('.fc-tl-key');
    const row = e.target.closest<HTMLElement>('.fc-tl-row');
    if (!key || !row) return;
    const objectId = row.dataset.object ?? '';
    store.select(objectId);
    editor.setTimelinePick({ kind: 'key', objectId, id: key.dataset.id ?? '' });
    const time = store.doc.timeline.tracks.find((tr) => tr.objectId === objectId)?.keys.find((k) => k.id === key.dataset.id)?.time;
    if (time !== undefined) seek(time);
  });

  ruler.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    startScrub(gestures, e, ruler);
  });
  ruler.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    seek(frameTime(store.doc.timeline, editor.playhead + (e.key === 'ArrowLeft' ? -1 : 1) / editor.fps));
  });

  node.addEventListener('click', (e) => {
    const button = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-tl-head [data-act], .fc-tl-foot [data-act]') : null;
    if (!button) return;
    switch (button.dataset.act) {
      case 'start':
        seek(0);
        break;
      case 'end':
        seek(store.doc.timeline.duration);
        break;
      case 'play':
        editor.togglePlay();
        break;
      case 'focus':
        editor.setTimelineFocus(!editor.timelineFocus);
        break;
      case 'collapse':
        collapse();
        break;
      case 'delete':
        deletePick(ctx);
        break;
      case 'cancel':
        store.tl.cancel();
        break;
      case 'save':
        store.tl.save();
        break;
      default:
        break;
    }
  });

  new ResizeObserver(() => {
    if (!node.hidden && measure()) paint();
  }).observe(ruler);

  return {
    node,
    paint,
    paintTime,
    rowAt(clientX, clientY) {
      if (node.hidden) return null;
      const area = rows.getBoundingClientRect();
      if (clientY < area.top || clientY > area.bottom || clientX < area.left || clientX > area.right) return null;
      for (const row of Array.from(list.querySelectorAll<HTMLElement>('.fc-tl-row[data-kind="clips"]'))) {
        const box = row.getBoundingClientRect();
        if (clientY < box.top || clientY >= box.bottom) continue;
        const lane = laneOf(row).getBoundingClientRect();
        if (clientX < lane.left || clientX > lane.right) return null;
        const tl = store.doc.timeline;
        return { objectId: row.dataset.object ?? '', time: frameTime(tl, timeAt(clientX, lane, tl.duration)) };
      }
      return null;
    },
    markDrop(objectId) {
      if (dropId === objectId) return;
      dropId = objectId;
      for (const row of Array.from(list.children) as HTMLElement[]) row.classList.toggle('is-drop', row.dataset.kind === 'clips' && row.dataset.object === dropId);
    },
    reveal(objectId) {
      ensureVisible(rowNode(objectId, 'clips'));
    },
    height: () => node.offsetHeight,
  };
}
