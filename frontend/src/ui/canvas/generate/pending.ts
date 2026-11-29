import type { ResultBundle } from '../../../engine/canvas/types';
import { jobs } from '../../../engine/jobs';
import { el, patchList, q, setAttr, setText } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import { reason } from '../base/util';
import type { CanvasContext } from '../context';
import { runs } from './session';
import '../../../styles/canvas-review.css';

const clock = (ms: number): string => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function mountPending(ctx: CanvasContext): HTMLElement {
  const layer = el('<div class="fc-cg-pend-layer" aria-live="polite"></div>');
  ctx.slots.overlay.append(layer);
  let timer = 0;

  const live = (): Array<Readonly<ResultBundle>> => ctx.store.pending.filter((b) => !!runs.get(b.jobId) && runs.get(b.jobId)?.baseKey === ctx.store.baseKey);

  const make = (b: Readonly<ResultBundle>): HTMLElement => {
    const node = el(
      `<div class="fc-cg-pend" role="status"><span class="fc-cg-pend-spin">${icon('loading', 18)}</span>` +
        `<span class="fc-cg-pend-text"><span data-en="Generating">${t('Generating')}</span> <span class="fc-cg-pend-time">0:00</span></span>` +
        `<button class="cv-btn fc-cg-pend-cancel" type="button" data-en="Cancel">${t('Cancel')}</button></div>`,
    );
    node.dataset.job = b.jobId;
    place(node, b);
    return node;
  };

  const place = (node: HTMLElement, b: Readonly<ResultBundle>): void => {
    const meta = runs.get(b.jobId);
    if (!meta) return;
    const a = ctx.stage.canvasToView(meta.rect.x, meta.rect.y);
    const z = ctx.stage.canvasToView(meta.rect.x + meta.rect.width, meta.rect.y + meta.rect.height);
    const s = node.style;
    s.left = `${Math.round(a.x)}px`;
    s.top = `${Math.round(a.y)}px`;
    s.width = `${Math.max(1, Math.round(z.x - a.x))}px`;
    s.height = `${Math.max(1, Math.round(z.y - a.y))}px`;
    setText(q(node, '.fc-cg-pend-time'), clock(Date.now() - meta.startedAt));
    setAttr(q(node, '.fc-cg-pend-cancel'), 'aria-label', `${t('Cancel')}: ${b.prompt || t('Generating')}`);
  };

  const render = (): void => {
    const items = live();
    patchList(layer, items, { key: (b) => b.id, create: make, update: place });
    if (items.length && !timer) timer = window.setInterval(render, 1000);
    if (!items.length && timer) {
      window.clearInterval(timer);
      timer = 0;
    }
  };

  layer.addEventListener('click', (e) => {
    const btn = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.fc-cg-pend-cancel') : null;
    const node = btn?.closest<HTMLElement>('.fc-cg-pend');
    const jobId = node?.dataset.job;
    if (!btn || !jobId || btn.disabled) return;
    btn.disabled = true;
    void jobs.cancel(jobId).then(
      () => {
        const b = ctx.store.bundleByJob(jobId);
        if (b && b.status !== 'done') ctx.store.removeBundle(b.id);
        ctx.toast(t('Generation cancelled.'), 'info', { key: 'canvas-gen-cancel' });
      },
      (err: unknown) => {
        btn.disabled = false;
        ctx.toast(reason(err, t('The generation could not be cancelled.')), 'error', { key: 'canvas-gen-cancel' });
      },
    );
  });

  ctx.store.on('results', render);
  ctx.store.on('base', render);
  ctx.store.on('reset', render);
  ctx.stage.on('view', render);
  runs.on(render);
  onLanguage(() => {
    relabel(layer);
    render();
  });
  render();
  return layer;
}
