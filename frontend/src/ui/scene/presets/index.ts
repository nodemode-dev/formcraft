import '../../../styles/scene-presets.css';
import { closeAnimationLibrary, openAnimationLibrary } from '../anims';
import type { Command } from '../../../engine/commands';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { createCharacter } from '../figure/bake';
import { figureStore } from '../figure/state';
import { openMake } from '../make';
import { registerOnce, sceneCommand } from '../view/commands';
import type { TabId } from './catalogue';
import { AddMenu, type MenuHandlers } from './menu';
import { PresetsPanel } from './panel';
import { addExtra } from './place';
import { fromLibrary, fromUpload } from './sources';

let panel: PresetsPanel | null = null;
let menu: AddMenu | null = null;
const listeners = new Set<() => void>();

const settle = (work: Promise<unknown>): void => {
  work.catch((err) => console.error('[scene] presets', err));
};

export const presetsOpen = (): boolean => panel?.isOpen === true;

export function onPresetsOpen(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function openPresets(ctx: SceneContext, tab?: TabId): void {
  if (ctx.editor.mode !== 'build') return;
  menu?.close(false);
  closeAnimationLibrary(ctx);
  for (const fn of Array.from(listeners)) fn();
  panel ??= new PresetsPanel(ctx, () => menu?.paintHint());
  panel.open(tab);
}

export function closePresets(): void {
  panel?.close();
}

async function newFigure(ctx: SceneContext): Promise<void> {
  const { status } = await figureStore.ready();
  const ready = !!status?.available && figureStore.base(status.defaultBase)?.installed === true;
  if (ready) await createCharacter(ctx);
  else openPresets(ctx, 'characters');
}

export function mountPresets(ctx: SceneContext): void {
  const handlers: MenuHandlers = {
    presets: () => openPresets(ctx),
    animations: () => {
      closePresets();
      openAnimationLibrary(ctx);
    },
    figure: () => settle(newFigure(ctx)),
    library: () => settle(fromLibrary(ctx)),
    upload: (kind) => settle(fromUpload(ctx, kind)),
    make: (kind) => openMake(ctx, kind),
    camera: () => void addExtra(ctx, 'camera'),
    light: () => void addExtra(ctx, 'light'),
    water: () => void addExtra(ctx, 'water'),
  };
  menu = new AddMenu(ctx, handlers);
  menu.watchOther(presetsOpen);
  ctx.slots['top-centre'].appendChild(menu.root);
  ctx.editor.on('mode', (mode) => {
    if (mode === 'record') closePresets();
  });
  registerOnce([sceneCommand(ctx, 'scene.presets', () => (presetsOpen() ? closePresets() : openPresets(ctx)))]);
  const patina = (id: string, label: string, tab: 'materials' | 'shapes'): Command => ({
    id, label: () => t(label), group: 'Edit', enabled: () => ctx.editor.mode === 'build', run: () => void import('../patina').then((m) => m.openPatina(tab)),
  });
  registerOnce([patina('scene.patinaMaterials', 'FormMaterials...', 'materials'), patina('scene.patinaShapes', 'FormMaterials Shapes...', 'shapes')]);
}
