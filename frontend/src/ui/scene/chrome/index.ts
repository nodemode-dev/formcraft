import '../../../styles/scene-chrome.css';
import type { SceneContext } from '../context';
import { mountCamera } from './camera';
import { registerChromeCommands } from './commands';
import { mountFileCluster } from './file-menu';
import { filesFor } from './files';
import { mountOverflow } from './overflow';
import { Sheet } from './sheet';
import { bindTitle } from './title';
import { mountTools } from './tools';

export { setInset } from './insets';
export type { InsetEdges } from './insets';
export { filesFor } from './files';

const mounted = new WeakSet<object>();

export function mountChrome(ctx: SceneContext): void {
  if (mounted.has(ctx.store)) return;
  mounted.add(ctx.store);
  const files = filesFor(ctx);
  const sheet = new Sheet(ctx);
  registerChromeCommands(ctx, files, sheet);
  mountFileCluster(ctx, sheet);
  mountTools(ctx);
  mountCamera(ctx);
  mountOverflow(ctx);
  bindTitle(ctx, files);
  const refresh = (): void => ctx.commands.refresh();
  files.on(refresh);
  sheet.onToggle(refresh);
  ctx.store.on('dirty', refresh);
  ctx.editor.on('mode', refresh);
  ctx.editor.on('busy', refresh);
  ctx.editor.on('panels', refresh);
}
