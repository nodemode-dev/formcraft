import { shortcuts } from '../../../engine/shortcuts';
import { t } from '../../i18n';
import { addCentred } from '../base/place';
import type { CanvasContext } from '../context';

export { mountPending } from './pending';

export function mountStarterEntry(ctx: CanvasContext): void {
  const id = 'canvas.addFromStarter';
  if (ctx.commands.get(id)) return;
  if (!shortcuts.has(id)) shortcuts.define({ action: id, surface: 'canvas', keys: [], group: 'Edit', allowWhileTyping: false });
  ctx.commands.register([
    {
      id,
      label: () => t('Add from the starter library...'),
      group: 'Edit',
      enabled: () => ctx.store.base !== null && !ctx.busy(),
      run: () =>
        void (async () => {
          const { openStarterPicker } = await import('../../library/starter/starter-picker');
          const picked = await openStarterPicker({ kinds: ['image', 'texture', 'sprite'], pick: true, max: 12, title: 'Add to the canvas' });
          if (picked.length) await addCentred(ctx, picked);
        })(),
    },
  ]);
}
