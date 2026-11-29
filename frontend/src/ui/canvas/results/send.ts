import { getMedia, type Media } from '../../../io/api';
import { el, setAttr, setDisabled, setTitle } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import { Popover } from '../../scene/chrome/popover';
import { chromeButton, keepFocus, ownTab } from '../../scene/chrome/widgets';
import { importBlob } from '../../tools/hidden-import';
import { reason, stamp } from '../base/util';
import type { CanvasContext } from '../context';
import type { Review } from './versions';
import '../../../styles/scene-chrome.css';

type Target = 'use-reference' | 'open-scene' | 'add-to-board' | 'add-to-edit';

const ROWS: ReadonlyArray<{ id: Target; text: string; icon: string }> = [
  { id: 'use-reference', text: 'Create, as a reference', icon: 'create' },
  { id: 'open-scene', text: 'Scene, as an image plane', icon: 'scene' },
  { id: 'add-to-board', text: 'Board', icon: 'board' },
  { id: 'add-to-edit', text: 'Edit, as a still clip', icon: 'edit' },
];

export function mountSendTo(ctx: CanvasContext, review: Review): HTMLElement {
  const root = el('<div class="fc-scc-bar fc-cg-sendbar" role="toolbar"></div>');
  const btn = chromeButton({ icon: 'external', english: 'Send to', chevron: true });
  setAttr(btn, 'aria-haspopup', 'menu');
  setAttr(btn, 'aria-expanded', 'false');
  root.append(btn);
  ctx.slots.top.append(root);
  keepFocus(root);
  ownTab(root);
  const pop = new Popover(ctx.slots.modal, { label: t('Send to'), role: 'menu', align: 'start' });
  pop.panel.classList.add('fc-scc-menu');
  keepFocus(pop.panel);
  ownTab(pop.panel);
  for (const r of ROWS) {
    pop.panel.append(
      el(`<button class="fc-scc-item" type="button" role="menuitem" data-id="${r.id}">${icon(r.icon, 14)}<span class="fc-scc-item-label" data-en="${r.text}">${t(r.text)}</span></button>`),
    );
  }
  let busy = false;

  const paint = (): void => {
    setDisabled(btn, !ctx.store.base || busy);
    setTitle(btn, review.shown ? t('Send the result you are reviewing to another studio') : t('Send the flattened canvas to another studio'));
  };

  const source = async (): Promise<Media> => {
    const v = review.shown;
    if (v && v.meta.baseKey === ctx.store.baseKey) return getMedia(v.media);
    const baked = await ctx.bake();
    return importBlob(baked.composite, `canvas-${stamp()}.png`, { hidden: false });
  };

  btn.addEventListener('click', (e) => pop.toggle(btn, e.detail === 0));
  pop.panel.addEventListener('click', (e) => {
    const row = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-scc-item') : null;
    const id = row?.dataset.id as Target | undefined;
    if (!id || busy) return;
    pop.close(false);
    busy = true;
    paint();
    void (async () => {
      try {
        const m = await source();
        const { runResultAction } = await import('../../feed/result-actions');
        await runResultAction(id, m);
      } catch (err) {
        ctx.toast(reason(err, t('The canvas could not be sent.')), 'error', { key: 'canvas-send' });
      } finally {
        busy = false;
        paint();
      }
    })();
  });

  ctx.store.on('base', paint);
  ctx.store.on('reset', paint);
  ctx.store.on('results', paint);
  onLanguage(() => {
    relabel(root);
    relabel(pop.panel);
    paint();
  });
  paint();
  return root;
}
