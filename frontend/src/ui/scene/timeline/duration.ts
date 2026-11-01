import { clampDuration } from '../../../engine/scene/tl-core';
import { MAX_DURATION, MIN_DURATION } from '../../../engine/scene/types';
import { el, q, setHidden, setText } from '../../dom';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { parseSeconds, total } from './format';

export interface DurationField {
  readonly node: HTMLElement;
  paint(): void;
}

const TITLE = 'Change the length of the timeline';
const NOTE = 'Change the length of the timeline. A shorter timeline removes the keyframes past the new end and fits clips inside it; Undo brings them back.';

export function createDuration(ctx: SceneContext): DurationField {
  const { store } = ctx;
  const node = el<HTMLElement>(
    '<span class="fc-tl-dur">' +
      `<button type="button" class="fc-tl-total" title="${t(NOTE)}" aria-label="${t(TITLE)}"></button>` +
      `<input type="text" class="fc-tl-total-edit" inputmode="decimal" spellcheck="false" autocomplete="off" maxlength="8" aria-label="${t('Timeline length in seconds')}" hidden>` +
      '</span>',
  );
  const button = q<HTMLButtonElement>(node, '.fc-tl-total');
  const input = q<HTMLInputElement>(node, '.fc-tl-total-edit');
  let editing = false;

  const paint = (): void => {
    setText(button, total(store.doc.timeline.duration));
  };

  const close = (refocus: boolean): void => {
    if (!editing) return;
    editing = false;
    setHidden(input, true);
    setHidden(button, false);
    if (refocus) button.focus({ preventScroll: true });
  };

  const commit = (refocus: boolean): void => {
    if (!editing) return;
    const seconds = parseSeconds(input.value);
    close(refocus);
    if (seconds === null) {
      ctx.toast(`${t('Enter a length between')} ${MIN_DURATION} ${t('and')} ${MAX_DURATION} ${t('seconds.')}`, 'warning', { key: 'tl-duration' });
      return;
    }
    const next = clampDuration(seconds);
    if (Math.abs(next - store.doc.timeline.duration) < 1e-9) return;
    const result = store.tl.setDuration(next);
    if (!result.ok) ctx.toast(t(result.reason), 'warning', { key: 'tl-duration' });
  };

  button.addEventListener('click', () => {
    editing = true;
    input.value = total(store.doc.timeline.duration);
    setHidden(button, true);
    setHidden(input, false);
    input.focus({ preventScroll: true });
    input.select();
  });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      commit(true);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      close(true);
    }
  });
  input.addEventListener('blur', () => commit(false));

  paint();
  return { node, paint };
}
