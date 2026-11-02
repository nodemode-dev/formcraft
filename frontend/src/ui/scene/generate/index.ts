import type { Media } from '../../../io/api';
import type { SceneContext } from '../context';
import { addShotResult } from '../shot';

export function showPreview(ctx: SceneContext, media: Media): void {
  addShotResult(ctx, media);
}
