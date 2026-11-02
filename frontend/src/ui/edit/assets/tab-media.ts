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
  return { show: () => panel.activate() };
};
