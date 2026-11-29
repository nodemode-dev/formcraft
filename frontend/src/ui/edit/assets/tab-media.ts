import { createMediaPanel } from '../../panels/media-panel';
import type { TabBuild } from './util';

export const buildMedia: TabBuild = (page, ctx) => {
  const panel = createMediaPanel({
    kinds: ['image', 'video', 'audio'],
    storeKey: 'edit',
    addLabel: 'Add at the playhead',
    onAdd: (items) => void ctx.addMedia(items.map((m) => m.id)),
  });
  page.appendChild(panel.el);
  page.insertAdjacentHTML('beforeend', '<div class="fc-st-entry-row"><button class="cv-btn fc-st-entry" type="button" data-starter-open="" data-starter-to="edit" data-en="From starter library...">From starter library...</button></div>');
  return { show: () => panel.activate() };
};
