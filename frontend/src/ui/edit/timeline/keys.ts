import { frameTicks, snapToFrame } from '../../../engine/edit/time';
import { TICKS_PER_SECOND } from '../../../engine/edit/types';
import { shortcuts } from '../../../engine/shortcuts';
import { studios } from '../../../engine/studios';
import { anyDialogOpen } from '../../dialogs';
import { t } from '../../i18n';
import { toast } from '../../toasts';
import { lastKeyProp } from '../props/fields';
import { keysValidity, type Actions } from './actions';
import type { Core } from './core';
import { clamp } from './model';

const REPEATABLE = new Set(['edit.stepForward', 'edit.stepBack', 'edit.jumpForward', 'edit.jumpBack', 'edit.seekForward', 'edit.seekBack']);

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file', 'image'].includes(target.type);
  return false;
}

let liveTable: Record<string, () => void> | null = null;

export const liveEditActions = (): Readonly<Record<string, () => void>> | null => liveTable;

export function attachKeys(core: Core, actions: Actions): () => void {
  const { store, ctx } = core;
  const go = (t: number): void => ctx.transport.seek(clamp(snapToFrame(t, store.doc.fps), 0, Math.max(0, store.duration())));
  const by = (ticks: number): void => go(core.playhead() + ticks);
  const table: Record<string, () => void> = {
    'edit.playPause': () => ctx.transport.toggle(),
    'edit.seekForward': () => by(TICKS_PER_SECOND),
    'edit.seekBack': () => by(-TICKS_PER_SECOND),
    'edit.stepForward': () => by(frameTicks(store.doc.fps)),
    'edit.stepBack': () => by(-frameTicks(store.doc.fps)),
    'edit.jumpForward': () => by(5 * TICKS_PER_SECOND),
    'edit.jumpBack': () => by(-5 * TICKS_PER_SECOND),
    'edit.seekStart': () => go(0),
    'edit.seekEnd': () => go(store.duration()),
    'edit.split': () => actions.split('both'),
    'edit.splitLeft': () => actions.split('left'),
    'edit.splitRight': () => actions.split('right'),
    'edit.delete': () => actions.remove(),
    'edit.duplicate': () => actions.duplicate(),
    'edit.undo': () => store.undo(),
    'edit.redo': () => store.redo(),
    'edit.dissolve': () => actions.dissolve(),
    'edit.freeze': () => actions.freeze(),
    'edit.reverse': () => actions.reverse(),
    'edit.lockTrack': () => actions.lockTracks(),
    'edit.extractAudio': () => actions.extract(),
    'edit.recoverAudio': () => actions.recover(),
    'edit.mute': () => actions.mute(),
    'edit.hide': () => actions.hide(),
    'edit.markIn': () => ctx.transport.setRange(core.playhead(), ctx.transport.range.out),
    'edit.markOut': () => ctx.transport.setRange(ctx.transport.range.in, core.playhead()),
    'edit.clearInOut': () => ctx.transport.setRange(null, null),
    'edit.loop': () => ctx.transport.setLoop(!ctx.transport.looping),
    'edit.cut': () => actions.cut(),
    'edit.toggleKey': () => {
      const last = lastKeyProp();
      const sel = store.selection.clips;
      if (last && sel.length === 1 && sel[0] === last.id && store.elementById(last.id)) store.toggleKey(last.id, last.prop, core.playhead());
      else toast(t('Click a property of the selected clip first, then press the key again.'), 'info', { key: 'edit-toggle-key' });
    },
    'edit.copy': () => actions.copy(),
    'edit.paste': () => actions.paste(),
    'edit.selectAll': () => actions.selectAll(),
    'edit.deselect': () => actions.deselect(),
    'edit.cancel': () => void store.clearSelection(),
    'edit.snapping': () => actions.snapping(),
    'edit.ripple': () => actions.ripple(),
    'edit.bookmark': () => actions.bookmark(),
    'edit.zoomIn': () => core.zoomTo(core.geo.zoom * 1.7),
    'edit.zoomOut': () => core.zoomTo(core.geo.zoom / 1.7),
    'edit.zoomFit': () => core.fit(),
    'edit.graph': () => {
      if (keysValidity(core).ok) core.openGraph(core.root.querySelector('[data-act="graph"]') as HTMLElement);
    },
  };
  liveTable = table;
  const onKey = (e: KeyboardEvent): void => {
    if (e.defaultPrevented || e.isComposing || anyDialogOpen() || studios.activeRoot !== 'edit') return;
    const onButton = e.target instanceof Element && !!e.target.closest('button, a[href], summary, [role="button"], [role="tab"], [role="menuitem"]');
    if (onButton && (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') && !e.ctrlKey && !e.metaKey && !e.altKey) return;
    const action = shortcuts.resolve(e, 'edit', { typing: typing(e.target), enabled: (id) => id in table });
    if (!action) return;
    if (e.repeat && !REPEATABLE.has(action)) return;
    e.preventDefault();
    table[action]();
  };
  window.addEventListener('keydown', onKey);
  return () => {
    window.removeEventListener('keydown', onKey);
    if (liveTable === table) liveTable = null;
  };
}
