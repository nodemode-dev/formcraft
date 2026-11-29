import '../../../styles/scene-world.css';
import { el, q, setClass, setHidden, setText } from '../../dom';
import { icon } from '../../icons';
import { t } from '../../i18n';
import type { SceneContext } from '../context';

export interface EnvRow {
  fill(name: string | null, notes: string[]): void;
}

export interface RowActions {
  add(): void;
  remove(): void;
  complete(): void;
}

export function mountRow(ctx: SceneContext, actions: RowActions): EnvRow | null {
  const host = ctx.slots.left.querySelector<HTMLElement>('.fc-sp-outliner');
  const head = host?.querySelector<HTMLElement>('.fc-sp-head');
  if (!host || !head) return null;
  const button = (act: string, label: string, name: string, hidden: boolean): string =>
    `<button class="fc-sw-act" type="button" data-act="${act}" data-en-title="${label}" title="${t(label)}" aria-label="${t(label)}"${hidden ? ' hidden' : ''}>${icon(name, 14)}</button>`;
  const node = el<HTMLElement>(
    `<div class="fc-sw-env is-empty" role="group" aria-label="${t('Environment')}">` +
      `<span class="fc-sw-kind">${icon('globe', 16)}</span>` +
      `<span class="fc-sw-text"><span class="fc-sw-name">${t('No environment')}</span><span class="fc-sw-sub">${t('Add a world from the library')}</span></span>` +
      button('add', 'Choose a world', 'plus', false) +
      button('complete', 'Complete from World Labs', 'refresh', true) +
      button('remove', 'Remove the environment', 'trash', true) +
      '</div>',
  );
  head.after(node);
  const name = q(node, '.fc-sw-name');
  const sub = q(node, '.fc-sw-sub');
  const add = q<HTMLButtonElement>(node, '[data-act="add"]');
  const complete = q<HTMLButtonElement>(node, '[data-act="complete"]');
  const remove = q<HTMLButtonElement>(node, '[data-act="remove"]');
  const run = (fn: () => void): (() => void) => () => {
    if (!ctx.editor.busy) fn();
  };
  node.addEventListener('click', (e) => {
    if ((e.target as HTMLElement).closest('button')) return;
    ctx.store.select(null);
  });
  add.addEventListener('click', run(actions.add));
  complete.addEventListener('click', run(actions.complete));
  remove.addEventListener('click', run(actions.remove));
  return {
    fill(label, notes) {
      const has = label !== null;
      setClass(node, 'is-empty', !has);
      setText(name, has ? label : t('No environment'));
      setText(sub, has ? [t('Environment'), ...notes].join(' · ') : t('Add a world from the library'));
      setHidden(add, has);
      setHidden(remove, !has);
      setHidden(complete, !has || notes.length === 0);
    },
  };
}
