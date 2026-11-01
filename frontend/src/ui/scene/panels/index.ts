import '../../../styles/scene-panels.css';
import { shortcuts } from '../../../engine/shortcuts';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { mountColumn } from './column';
import { mountInspector, type Inspector } from './inspector';
import { mountOutliner, type Outliner } from './outliner';

const RENAME = 'scene.rename';

function registerRename(ctx: SceneContext, outliner: Outliner, inspector: Inspector): void {
  if (!shortcuts.has(RENAME)) shortcuts.define({ action: RENAME, surface: 'scene', keys: ['F2'], group: 'Edit' });
  if (ctx.commands.get(RENAME)) return;
  ctx.commands.register({
    id: RENAME,
    label: () => t('Rename'),
    group: 'Edit',
    enabled: () => ctx.editor.mode === 'build' && !ctx.editor.busy && ctx.store.selected !== null,
    run: () => {
      const id = ctx.store.selected;
      if (id && !outliner.rename(id)) inspector.focusName();
    },
  });
}

export function mountPanels(ctx: SceneContext): void {
  const outliner = mountOutliner(ctx);
  const inspector = mountInspector(ctx);
  mountColumn(ctx);
  registerRename(ctx, outliner, inspector);
}
