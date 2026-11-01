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
    return media;
  })();
  inflight.set(artifact, job);
  const clear = (): void => {
    inflight.delete(artifact);
  };
  job.then(clear, clear);
  return job;
}
