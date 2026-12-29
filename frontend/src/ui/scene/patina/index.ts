import type { SceneObject, ShapeKey } from '../../../engine/scene/types';
import { studios } from '../../../engine/studios';
import { request, type Media } from '../../../io/api';
import { ensureWindowKey, HEADER, windowKey } from '../../../io/window-key';
import { PatinaWindow, type PatinaMaps, type PatinaShape } from '../../../patina/patina-window';
import { t } from '../../i18n';
import { toast } from '../../toasts';
import { sceneApi } from '../bridge';
import type { SceneContext } from '../context';
import { applyMaterialMedia, takesMaterial } from '../materials/use';
import { addMedia } from '../presets/sources';

const AROUND: Record<ShapeKey, [number, number]> = {
  cube: [1, 1], sphere: [3.14, 1.57], cylinder: [3.14, 2], torus: [3.14, 1.57], cone: [3.14, 1.12], capsule: [3.14, 2.57],
};

const said = (words: string, name: string): string => t(words).replace('{name}', name);

/** How often a material repeats on a shape at its real size: whole numbers, so that it closes on itself. */
export function realTiling(o: Readonly<SceneObject>, wide: number): [number, number] {
  if (o.kind !== 'shape' || !(wide > 0)) return [1, 1];
  const [u, v] = AROUND[o.shape ?? 'cube'];
  const [x, y, z] = o.transform.scale;
  const times = (length: number): number => Math.min(100, Math.max(1, Math.round(length / wide)));
  const flat = (o.shape === 'cube' || o.shape === 'cylinder' || o.shape === undefined) && v * Math.abs(y) < Math.min(Math.abs(x), Math.abs(z));
  if (flat) return [times(Math.abs(x)), times(Math.abs(z))];
  return [times(u * Math.max(Math.abs(x), Math.abs(z))), times(v * Math.abs(y))];
}

let win: PatinaWindow | null = null;

function selected(ctx: SceneContext): Readonly<SceneObject> | null {
  const o = ctx.store.selected ? ctx.store.object(ctx.store.selected) : undefined;
  return o && takesMaterial(o.kind) && !o.locked ? o : null;
}

const keep = (made: PatinaMaps): Promise<Media> => request<Media>('POST', '/patina/library', { id: made.id, size: made.pixels });

async function onSelected(made: PatinaMaps, numbers: Record<string, number>): Promise<string> {
  const ctx = await sceneApi();
  const o = selected(ctx);
  if (!o) throw new Error(t('Select a shape or a model first to give it a material.'));
  const media = await keep(made);
  const wide = Array.isArray(made.size_m) ? made.size_m[0] : made.size_m ?? 0;
  const repeat: [number, number] = numbers.repeats ? [numbers.repeats, numbers.repeats] : realTiling(o, wide);
  if (!applyMaterialMedia(ctx, media, { repeat })) throw new Error(t('The material could not be put on this object.'));
  return said('{name} is on the selected object.', made.title);
}

async function toLibrary(made: PatinaMaps): Promise<string> {
  await keep(made);
  return said('{name} is in the library.', made.title);
}

async function toScene(made: PatinaShape): Promise<string> {
  const media = await request<Media>('POST', '/patina/model', { id: made.file.replace(/\.glb$/, ''), wear: made.wear });
  studios.activate('scene');
  if (!addMedia(await sceneApi(), [media]).length) throw new Error(t('The model could not be added to the scene.'));
  return said('{name} is in the scene.', made.title);
}

export function openPatina(tab: 'materials' | 'shapes'): void {
  win ??= new PatinaWindow({
    overlay: () => document.getElementById('overlay-root') ?? document.body,
    request: async (path, init) => {
      if (init?.method === 'POST') await ensureWindowKey();
      return fetch(path, windowKey() ? { ...init, headers: { ...init?.headers, [HEADER]: windowKey() } } : init);
    },
    toast: (text, kind) => toast(text, kind === 'error' ? 'error' : 'success', { key: 'patina' }),
    t,
    numbers: [{ id: 'repeats', label: 'Repeats', min: 0.01, max: 100, step: 0.5 }],
    materials: [
      { id: 'selected', label: 'Put on the selected object', before: async () => (selected(await sceneApi()) ? '' : t('Select a shape or a model first to give it a material.')), run: onSelected },
      { id: 'library', label: 'Add to the library', run: toLibrary },
    ],
    shapes: [{ id: 'scene', label: 'Add to the scene', run: toScene }],
  });
  void win.open(tab);
}
