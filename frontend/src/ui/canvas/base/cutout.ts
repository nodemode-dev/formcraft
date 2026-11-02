import { models } from '../../../engine/models';
import type { GenerateRequest, Media } from '../../../io/api';
import { t } from '../../i18n';
import { runGenerate, trackJob } from '../../tools/tool-shell';
import type { CanvasContext } from '../context';

const PAGE = 'remove-background';
const running = new Set<string>();

export async function removeBackground(ctx: CanvasContext, nodeId: string): Promise<void> {
  const node = ctx.store.node(nodeId);
  if (!node || node.kind !== 'image') {
    ctx.toast(t('Select a picture layer first.'), 'info', { key: 'canvas-cutout' });
    return;
  }
  if (running.has(nodeId)) return;
  const source = node.asset.$media;
  const model = models.selected(PAGE);
  if (!model) {
    ctx.toast(t('The background removal models are still loading.'), 'info', { key: 'canvas-cutout' });
    return;
  }
  running.add(nodeId);
  const finish = (): void => {
    running.delete(nodeId);
  };
  ctx.toast(t('Removing the background'), 'info', { key: `canvas-cutout:${nodeId}`, ms: 60000 });
  const req: GenerateRequest = { model: model.id, page: PAGE, prompt: '', media: { sourceImage: source }, subscriberId: `canvas:${nodeId}` };
  const fail = (message: string): void => {
    finish();
    ctx.toast(message ? t('The background could not be removed. {message}').replace('{message}', message) : t('The background was not removed.'), 'error', { key: `canvas-cutout:${nodeId}` });
  };
  const created = await runGenerate(model, req, null, () => undefined);
  if (!created || !created[0]) {
    if (!created) fail('');
    else fail(t('The provider returned no file.'));
    return;
  }
  trackJob(created[0], {
    done: (_job, media: Media[]) => {
      finish();
      const result = media.find((m) => m.kind === 'image');
      const now = ctx.store.node(nodeId);
      if (!result) {
        fail(t('The provider returned no image.'));
        return;
      }
      if (!now || now.kind !== 'image' || now.asset.$media !== source) {
        ctx.toast(t('The layer changed while the background was being removed, so the cut-out was not applied. It is in your library.'), 'warning', { key: `canvas-cutout:${nodeId}` });
        return;
      }
      ctx.store.updateNodes([{ id: nodeId, patch: { asset: { $media: result.id } } }], 'Remove background');
      ctx.toast(t('Background removed.'), 'success', { key: `canvas-cutout:${nodeId}` });
    },
    fail: (_job, message) => fail(message),
  });
}
