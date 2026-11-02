import type { BoardStore } from '../engine/board/store';
import type { CanvasStore } from '../engine/canvas/store';
import type { EditStore } from '../engine/edit/store';
import type { SceneStore } from '../engine/scene/store';
import { studios } from '../engine/studios';
import { boardApi, boardLoaded } from '../ui/board';
import { canvasApi, canvasLoaded } from '../ui/canvas/base/bridge';
import type { CanvasContext } from '../ui/canvas/context';
import { editApi, editLoaded } from '../ui/edit/bridge';
import type { EditStudio } from '../ui/edit/studio';
import { sceneApi, sceneLoaded } from '../ui/scene/bridge';
import type { SceneContext } from '../ui/scene/context';
import { ToolError } from './tool';

const WAIT_MS = 20000;

export type StudioRoot = 'edit' | 'scene' | 'canvas' | 'board';

export const mounted = (root: StudioRoot): boolean => (root === 'edit' ? editLoaded() : root === 'scene' ? sceneLoaded() : root === 'canvas' ? canvasLoaded() : boardLoaded());

async function within<T>(root: StudioRoot, make: () => Promise<T>): Promise<T> {
  if (!mounted(root)) studios.activate(root);
  let timer = 0;
  const late = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new ToolError('studio_unavailable', `The ${root} studio did not finish opening within ${WAIT_MS / 1000} seconds.`)), WAIT_MS);
  });
  try {
    return await Promise.race([make(), late]);
  } catch (err) {
    if (err instanceof ToolError) throw err;
    throw new ToolError('studio_unavailable', `The ${root} studio could not be opened: ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    window.clearTimeout(timer);
  }
}

export interface EditHandle {
  studio: EditStudio;
  store: EditStore;
}

export const editHandle = (): Promise<EditHandle> =>
  within('edit', async () => {
    const studio = await editApi();
    return { studio, store: studio.ctx().store };
  });

export const sceneHandle = (): Promise<SceneContext> => within('scene', () => sceneApi());

export const canvasHandle = (): Promise<CanvasContext> => within('canvas', () => canvasApi());

export const boardHandle = (): Promise<{ store: BoardStore }> =>
  within('board', async () => {
    const ctx = await boardApi();
    if (!ctx) throw new Error('The board did not load.');
    return { store: ctx.store };
  });

export type { SceneStore, CanvasStore };
