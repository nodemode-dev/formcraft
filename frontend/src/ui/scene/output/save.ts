import { ApiError, importMediaFiles, type Media } from '../../../io/api';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { showPreview } from '../generate';
import type { Artifact } from './types';

const inflight = new WeakMap<Artifact, Promise<Media>>();

export function saveFailure(err: unknown): string {
  if (err instanceof ApiError && err.message) return err.message;
  return t('The file could not be saved to the library.');
}

async function upload(blob: Blob, name: string): Promise<Media> {
  const file = new File([blob], name, { type: blob.type });
  const { items } = await importMediaFiles([file]);
  const media = items[0];
  if (!media) throw new Error('The library did not accept the file.');
  return media;
}

export function announce(ctx: SceneContext, media: Media): void {
  try {
    void Promise.resolve(showPreview(ctx, media)).catch((err: unknown) => console.error('[scene] preview', err));
  } catch (err) {
    console.error('[scene] preview', err);
  }
}

async function saveExtras(ctx: SceneContext, artifact: Artifact): Promise<void> {
  let failed = false;
  for (const extra of [artifact.depth, artifact.mask]) {
    if (!extra || extra.media || !extra.blob) continue;
    try {
      extra.media = await upload(extra.blob, extra.name);
    } catch (err) {
      failed = true;
      console.error('[scene] save pass', err);
    }
  }
  if (failed) ctx.toast(t('The depth or mask image could not be saved to the library.'), 'error', { key: 'scene-output-passes-save' });
}

export function saveArtifact(ctx: SceneContext, artifact: Artifact): Promise<Media> {
  if (artifact.media) return Promise.resolve(artifact.media);
  const running = inflight.get(artifact);
  if (running) return running;
  const blob = artifact.blob;
  if (!blob) return Promise.reject(new Error('Nothing is held in memory to save.'));
  const job = (async (): Promise<Media> => {
    const media = await upload(blob, artifact.name);
    artifact.media = media;
    artifact.commit();
    announce(ctx, media);
    await saveExtras(ctx, artifact);
    return media;
  })();
  inflight.set(artifact, job);
  const clear = (): void => {
    inflight.delete(artifact);
  };
  job.then(clear, clear);
  return job;
}
