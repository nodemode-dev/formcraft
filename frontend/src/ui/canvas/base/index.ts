import '../../../styles/canvas-generate.css';
import { registerProjectOpener } from '../../projects/session';
import type { CanvasContext } from '../context';
import { registerFileCommands } from '../files/commands';
import { filesFor, openCanvasProject } from '../files/files';
import { mountFileMenu } from '../files/menu';
import { bindTitle } from '../files/title';
import { mountGenerate } from '../generate/panel';
import { mountEdit3D } from '../model3d/edit';
import { mountResults } from '../results/strip';
import { bindResults } from '../results/tracker';
import { announceCanvas } from './bridge';
import { removeBackground } from './cutout';
import { mountDrops } from './drops';
import { mountEmptyState } from './empty-state';

export { announceCanvas, canvasApi, canvasLoaded, canvasReadyToClose, canvasUnsaved, editInCanvas, onCanvasReady } from './bridge';

const mounted = new WeakSet<object>();

export function mountCanvasApp(ctx: CanvasContext): void {
  if (mounted.has(ctx.store)) return;
  mounted.add(ctx.store);
  const files = filesFor(ctx);
  registerFileCommands(ctx, files);
  ctx.removeBackground = (nodeId) => removeBackground(ctx, nodeId);
  mountEmptyState(ctx);
  mountFileMenu(ctx, files);
  bindTitle(ctx, files);
  mountResults(ctx);
  bindResults(ctx);
  mountGenerate(ctx);
  const edit = mountEdit3D(ctx);
  ctx.edit3dOpen = () => edit.isOpen;
  ctx.commit3d = () => void edit.close(true);
  ctx.busy = () => files.busy;
  document.addEventListener('fc-canvas-edit3d', () => ctx.commands.refresh());
  mountDrops(ctx);
  const refresh = (): void => ctx.commands.refresh();
  files.on(refresh);
  ctx.store.on('dirty', refresh);
  ctx.store.on('base', refresh);
  registerProjectOpener('canvas', (project) => openCanvasProject(ctx, project));
  announceCanvas(ctx);
}
