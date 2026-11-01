import type { Media } from '../../../io/api';
import { t } from '../../i18n';
import { importBlob } from '../../tools/hidden-import';
import type { SceneContext } from '../context';

let capturing = false;

const pad = (n: number): string => String(n).padStart(2, '0');

export function frameName(at = new Date()): string {
  return `scene-frame-${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}.png`;
}

export const capturingFrame = (): boolean => capturing;

export async function captureFrame(ctx: SceneContext): Promise<Blob> {
  if (capturing) throw new Error(t('A frame is already being captured.'));
  if (ctx.view.outputActive) throw new Error(t('Another capture is running. Try again in a moment.'));
  capturing = true;
  try {
    const [w, h] = ctx.view.stillSize();
    return await ctx.view.renderStill(w, h);
  } finally {
    capturing = false;
  }
}

export async function importFrame(ctx: SceneContext, hidden: boolean): Promise<Media> {
  return await importBlob(await captureFrame(ctx), frameName(), { hidden });
}
