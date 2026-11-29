import type { CanvasContext } from '../context';
import { mountSendTo } from './send';
import { mountVersions } from './versions';

export function mountReview(ctx: CanvasContext): void {
  mountSendTo(ctx, mountVersions(ctx));
}
