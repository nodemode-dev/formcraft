import { effectDefaults, listEffects, searchEffects } from '../../../engine/edit/effects';
import { makeEffectClip } from '../../../engine/edit/elements';
import type { EffectInstance } from '../../../engine/edit/types';
import { newId } from '../../../engine/scene/ids';
import { el, q, setHidden } from '../../dom';
import { t } from '../../i18n';
import { toast } from '../../toasts';
import { eaIcon } from './icons';
import { debounce, type TabBuild } from './util';

export const EFFECT_MIME = 'application/x-formcraft-effect';

const TARGETS = new Set(['video', 'image', 'sticker', 'graphic', 'effect']);

export const buildEffects: TabBuild = (page, ctx) => {
  page.innerHTML =
    `<div class="fc-ea-bar"><label class="fc-ea-find">${eaIcon('search', 14)}<input type="search" placeholder="${t('Search effects')}" aria-label="${t('Search effects')}" autocomplete="off" spellcheck="false"></label></div>` +
    `<div class="fc-ea-scroll"><p class="fc-ep-note">${t('Click an effect to add it to the selected clip, or drag it onto a clip. With no clip selected it becomes its own effect clip.')}</p>` +
    `<div class="fc-ea-grid"></div><p class="fc-ea-status" hidden>${t('No effects found.')}</p></div>`;
  const find = q<HTMLInputElement>(page, 'input');
  const grid = q(page, '.fc-ea-grid');
  const none = q(page, '.fc-ea-status');
  const tiles = new Map<string, HTMLElement>();

  for (const def of listEffects()) {
    const node = el<HTMLButtonElement>(
      `<button class="fc-ea-tile" type="button" draggable="true" data-id="${def.id}"><span class="fc-ea-tile-art"><span class="fc-ea-sample"></span></span><span class="fc-ea-tile-name"></span></button>`,
    );
    q(node, '.fc-ea-tile-name').textContent = def.name;
    const sample = q(node, '.fc-ea-sample');
    const d = effectDefaults(def.id);
    if (def.id === 'blur' && typeof d.intensity === 'number') sample.style.filter = `blur(${(d.intensity / 5) * 0.6}px)`;
    tiles.set(def.id, node);
    grid.appendChild(node);
  }

  const applyTo = (type: string, targetId: string | null): void => {
    const def = listEffects().find((d) => d.id === type);
    if (!def) return;
    const target = targetId ? ctx.store.elementById(targetId)?.el : null;
    if (target && TARGETS.has(target.kind)) {
      ctx.store.addEffect(target.id, type);
      return;
    }
    const clip = makeEffectClip(def.name);
    const inst: EffectInstance = { id: newId(), type, enabled: true, params: effectDefaults(type) };
    clip.effects = [inst];
    const id = ctx.store.addElement(clip, ctx.transport.playhead, 'first-available');
    ctx.store.select([id]);
  };

  grid.addEventListener('click', (e) => {
    const tile = (e.target as Element).closest<HTMLElement>('.fc-ea-tile');
    if (!tile?.dataset.id) return;
    const sel = ctx.store.selection.clips;
    const one = sel.length === 1 ? ctx.store.elementById(sel[0])?.el : null;
    if (sel.length > 1 || (sel.length === 1 && one && !TARGETS.has(one.kind))) {
      toast(t('Effects can be added to video, pictures, stickers and shapes.'), 'info', { key: 'edit-effect-target' });
      return;
    }
    applyTo(tile.dataset.id, one?.id ?? null);
  });

  grid.addEventListener('dragstart', (e) => {
    const tile = (e.target as Element).closest<HTMLElement>('.fc-ea-tile');
    if (!tile?.dataset.id || !e.dataTransfer) return;
    e.dataTransfer.setData(EFFECT_MIME, tile.dataset.id);
    e.dataTransfer.effectAllowed = 'copy';
  });

  const clipUnder = (e: DragEvent): string | null => {
    const hit = (e.target as Element | null)?.closest<HTMLElement>('[data-id]');
    const id = hit?.dataset.id;
    return id && ctx.store.elementById(id) ? id : null;
  };
  const over = (e: DragEvent): void => {
    if (!e.dataTransfer?.types.includes(EFFECT_MIME)) return;
    const id = clipUnder(e);
    const target = id ? ctx.store.elementById(id)?.el : null;
    if (target && TARGETS.has(target.kind)) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  };
  const drop = (e: DragEvent): void => {
    const type = e.dataTransfer?.getData(EFFECT_MIME);
    if (!type) return;
    const id = clipUnder(e);
    const target = id ? ctx.store.elementById(id)?.el : null;
    if (!id || !target || !TARGETS.has(target.kind)) return;
    e.preventDefault();
    applyTo(type, id);
  };
  document.addEventListener('dragover', over);
  document.addEventListener('drop', drop);

  const paint = (): void => {
    const hits = new Set(searchEffects(find.value).map((d) => d.id));
    for (const [id, n] of tiles) setHidden(n, !hits.has(id));
    setHidden(none, hits.size > 0);
  };
  const debounced = debounce(paint, 120);
  find.addEventListener('input', () => debounced.call());
  return {
    dispose() {
      document.removeEventListener('dragover', over);
      document.removeEventListener('drop', drop);
      debounced.cancel();
    },
  };
};
