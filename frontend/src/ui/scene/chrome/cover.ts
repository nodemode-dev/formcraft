import { putProjectCover, type Project } from '../../../io/api-projects';
import type { SceneContext } from '../context';

const COVER_LONG_EDGE = 512;

export async function uploadCover(ctx: SceneContext, id: string): Promise<Project | null> {
  const { view, editor } = ctx;
  if (editor.busy || view.outputActive) return null;
  try {
    const [width, height] = view.coverSize(COVER_LONG_EDGE);
    const image = await view.renderStill(width, height);
    return await putProjectCover(id, image);
  } catch (err) {
    console.error('[scene] cover', err);
    return null;
  }
}
