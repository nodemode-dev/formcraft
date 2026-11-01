import { el, escapeHtml } from '../../dom';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { openPop } from './pop';

export function openClipPicker(ctx: SceneContext, anchor: HTMLElement, objectId: string, pick: (index: number, name: string) => void): void {
  const clips = ctx.view.builtFor(objectId)?.skinned?.clips ?? [];
  const rows = clips
    .map((clip, i) => {
      const name = clip.name || `${t('Animation')} ${i + 1}`;
      return `<button type="button" class="fc-tl-pick" data-at="${i}"><span class="fc-tl-pick-name">${escapeHtml(name)}</span><span class="fc-tl-pick-len">${clip.duration.toFixed(1)} s</span></button>`;
    })
    .join('');
  const body = rows || `<p class="fc-tl-pop-note">${t('This model has no animations of its own.')}</p>`;
  const node = el<HTMLElement>(`<div class="fc-tl-pop fc-tl-picker" role="menu" aria-label="${t('Animations in this model')}"><p class="fc-tl-pop-title">${t('Animations in this model')}</p>${body}</div>`);
  const pop = openPop(ctx, node, anchor, () => undefined);
  node.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-tl-pick') : null;
    if (!target) return;
    const index = Number(target.dataset.at);
    const clip = clips[index];
    pop.close();
    if (clip) pick(index, clip.name || `${t('Animation')} ${index + 1}`);
  });
}
