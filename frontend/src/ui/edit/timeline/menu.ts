import { patchElementOp } from '../../../engine/edit/ops-clip';
import { DISSOLVE_DEFAULT, nextAt, setDissolveOp } from '../../../engine/edit/transitions';
import { TICKS_PER_SECOND } from '../../../engine/edit/types';
import { shortcuts } from '../../../engine/shortcuts';
import { el as html, q, setText } from '../../dom';
import { t } from '../../i18n';
import { MENU_MORE, barFloor, menuCap, showMore } from '../../menu';
import { placeFloating, pointTarget } from '../../position';
import { onWindowResize } from '../../typing';
import { selectedElements, splitTargets, type Actions } from './actions';
import type { Core } from './core';
import { isMedia } from './model';

interface Item {
  label: string;
  hint?: string;
  run: () => void;
  off?: boolean;
  danger?: boolean;
}

let panel: HTMLElement | null = null;

export function closeMenu(): void {
  panel?.remove();
  panel = null;
}

function build(core: Core, actions: Actions, clipId: string): (Item | '-')[] {
  const sel = selectedElements(core);
  const one = sel.find((e) => e.id === clipId) ?? sel[0];
  const key = (id: string): string => (shortcuts.has(id) ? shortcuts.label(id) : '');
  const items: (Item | '-')[] = [
    { label: t('Split'), hint: key('edit.split'), off: !splitTargets(core).length, run: () => actions.split('both') },
    { label: t('Delete'), hint: key('edit.delete'), run: () => actions.remove(), danger: true },
    { label: t('Duplicate'), hint: key('edit.duplicate'), run: () => actions.duplicate() },
    '-',
    { label: t('Cut'), hint: key('edit.cut'), run: () => actions.cut() },
    { label: t('Copy'), hint: key('edit.copy'), run: () => actions.copy() },
    { label: t('Paste'), hint: key('edit.paste'), run: () => actions.paste() },
    '-',
  ];
  if (sel.some((e) => e.kind === 'video' && e.hasAudio && !e.audioExtracted)) items.push({ label: t('Extract audio'), hint: key('edit.extractAudio'), run: () => actions.extract() });
  if (sel.some((e) => e.kind === 'video' && e.audioExtracted)) items.push({ label: t('Recover audio'), hint: key('edit.recoverAudio'), run: () => actions.recover() });
  const allMuted = sel.length > 0 && sel.every((e) => e.muted);
  const allHidden = sel.length > 0 && sel.every((e) => e.hidden);
  items.push({ label: allMuted ? t('Unmute') : t('Mute'), hint: key('edit.mute'), run: () => actions.mute() });
  items.push({ label: allHidden ? t('Show') : t('Hide'), hint: key('edit.hide'), run: () => actions.hide() });
  if (one) {
    const half = Math.round(TICKS_PER_SECOND / 2);
    const lane = core.store.elementById(one.id)?.track.elements ?? [];
    const prev = lane.find((e) => e.id !== one.id && e.start + e.duration === one.start);
    items.push('-');
    items.push({ label: t('Fade in and out'), run: () => core.store.transact('Fade in and out', (d) => patchElementOp(d, one.id, { fadeIn: Math.min(half, Math.floor(one.duration / 2)), fadeOut: Math.min(half, Math.floor(one.duration / 2)) })) });
    if (prev) {
      items.push({
        label: t('Dip to black at the cut before'),
        run: () => core.store.transact('Dip to black', (d) => patchElementOp(patchElementOp(d, prev.id, { fadeOut: Math.min(half, prev.duration) }), one.id, { fadeIn: Math.min(half, one.duration) })),
      });
    }
    if (one.fadeIn || one.fadeOut) items.push({ label: t('Remove fades'), run: () => core.store.transact('Remove fades', (d) => patchElementOp(d, one.id, { fadeIn: undefined, fadeOut: undefined })) });
    const track = core.store.elementById(one.id)?.track;
    const next = track ? nextAt(track, one) : null;
    if (prev && one.dissolveIn) items.push({ label: t('Remove cross dissolve before'), run: () => core.store.transact('Remove cross dissolve', (d) => setDissolveOp(d, one.id, undefined)) });
    else if (prev) items.push({ label: t('Cross dissolve at the cut before'), hint: key('edit.dissolve'), run: () => core.store.transact('Add cross dissolve', (d) => setDissolveOp(d, one.id, DISSOLVE_DEFAULT)) });
    if (next && next.dissolveIn) items.push({ label: t('Remove cross dissolve after'), run: () => core.store.transact('Remove cross dissolve', (d) => setDissolveOp(d, next.id, undefined)) });
    else if (next) items.push({ label: t('Cross dissolve at the cut after'), hint: key('edit.dissolve'), run: () => core.store.transact('Add cross dissolve', (d) => setDissolveOp(d, next.id, DISSOLVE_DEFAULT)) });
  }
  if (one && isMedia(one)) {
    items.push('-');
    const frozen = one.kind === 'video' && !!one.freeze;
    if (!frozen) items.push({ label: t('Speed'), run: () => core.openSpeed(one.id, { x: lastX, y: lastY }) });
    if (!frozen) items.push({ label: one.reverse ? t('Play forwards') : t('Play backwards'), run: () => actions.reverse() });
    const at = core.playhead();
    if (one.kind === 'video' && !frozen) items.push({ label: t('Freeze frame'), hint: key('edit.freeze'), off: !(one.start <= at && at < one.start + one.duration), run: () => actions.freeze() });
  }
  if (one) {
    const locked = !!core.store.elementById(one.id)?.track.locked;
    items.push('-');
    items.push({ label: locked ? t('Unlock track') : t('Lock track'), run: () => actions.lockTracks() });
  }
  if (sel.some((e) => 'media' in e)) {
    items.push('-');
    items.push({ label: t('Show in library'), run: () => actions.reveal() });
  }
  return items;
}

let lastX = 0;
let lastY = 0;

export function openMenu(core: Core, actions: Actions, clipId: string, x: number, y: number): void {
  closeMenu();
  lastX = x;
  lastY = y;
  openList(build(core, actions, clipId), x, y);
}

export interface ListItem {
  label: string;
  hint?: string;
  run: () => void;
  off?: boolean;
  danger?: boolean;
  attrs?: Record<string, string>;
}

export function openList(list: readonly (ListItem | '-')[], x: number, y: number): void {
  closeMenu();
  const node = html<HTMLElement>(`<div class="cv-menu fc-etl-menu" role="menu" tabindex="-1"><div class="cv-menu-list" role="none"></div>${MENU_MORE}</div>`);
  const body = q(node, '.cv-menu-list');
  for (const it of list) {
    if (it === '-') {
      body.appendChild(html('<div class="cv-menu-sep" role="separator"></div>'));
      continue;
    }
    const b = html<HTMLButtonElement>('<button class="cv-menu-item" role="menuitem" type="button"><span class="cv-menu-check"></span><span class="cv-menu-label"></span><span class="cv-menu-keys"></span></button>');
    setText(b.querySelector('.cv-menu-label'), it.label);
    setText(b.querySelector('.cv-menu-keys'), it.hint ?? '');
    if (it.danger) b.classList.add('is-danger');
    for (const [k, v] of Object.entries(it.attrs ?? {})) b.setAttribute(k, v);
    b.disabled = !!it.off;
    b.addEventListener('click', () => {
      done();
      it.run();
    });
    body.appendChild(b);
  }
  body.addEventListener('scroll', () => showMore(node, body), { passive: true });
  node.addEventListener('contextmenu', (e) => e.preventDefault());
  node.addEventListener('pointerdown', (e) => e.preventDefault());
  (document.getElementById('overlay-root') ?? document.body).appendChild(node);
  const place = (): void => {
    placeFloating(node, pointTarget(x, y), { side: 'bottom', align: 'start', cap: menuCap(barFloor()) });
    showMore(node, body, true);
  };
  place();
  panel = node;
  const off = (e: Event): void => {
    if (e.target instanceof Node && node.contains(e.target)) return;
    done();
  };
  const key = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      done();
    } else if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter'].includes(e.key)) {
      const rows = Array.from(body.querySelectorAll<HTMLButtonElement>('.cv-menu-item:not(:disabled)'));
      const at = rows.indexOf(document.activeElement as HTMLButtonElement);
      if (!rows.length || (e.key === 'Enter' && at < 0)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Enter') rows[at].click();
      else rows[e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : e.key === 'ArrowDown' ? (at + 1) % rows.length : (at < 0 ? rows.length - 1 : (at - 1 + rows.length) % rows.length)].focus();
    }
  };
  const done = (): void => {
    document.removeEventListener('pointerdown', off, true);
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('blur', done);
    offResize();
    if (panel === node) closeMenu();
    else node.remove();
  };
  document.addEventListener('pointerdown', off, true);
  window.addEventListener('keydown', key, true);
  window.addEventListener('blur', done);
  const offResize = onWindowResize(done, place);
}
