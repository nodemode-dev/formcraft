import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { reserveName } from './names';
import { Cancelled, checkRun, isCancel, type Artifact, type DepthArtifact, type Run } from './types';

function settledOrStopped(ctx: SceneContext, run: Run): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const stop = (): void => reject(new Cancelled());
    if (run.signal.aborted) {
      stop();
      return;
    }
    run.signal.addEventListener('abort', stop, { once: true });
    ctx.view.settled().then(
      () => {
        run.signal.removeEventListener('abort', stop);
        resolve();
      },
      (err: unknown) => {
        run.signal.removeEventListener('abort', stop);
        reject(err);
      },
    );
  });
}

export async function captureStill(ctx: SceneContext, run: Run, passes = false): Promise<Artifact> {
  const { view, editor } = ctx;
  if (!editor.cameraView) editor.setCameraView(true);
  const [width, height] = view.stillSize();
  const name = reserveName('png');
  run.phase('capturing');
  await settledOrStopped(ctx, run);
  checkRun(run);
  const blob = await view.renderStill(width, height);
  checkRun(run);
  let depth: DepthArtifact | null = null;
  let mask: DepthArtifact | null = null;
  if (passes) {
    const stem = name.name.replace(/\.png$/, '');
    try {
      const grey = await view.renderDepth(width, height);
      checkRun(run);
      const white = await view.renderMask(width, height);
      checkRun(run);
      depth = { name: `${stem}-depth.png`, blob: grey, media: null };
      mask = { name: `${stem}-mask.png`, blob: white, media: null };
    } catch (err) {
      if (isCancel(err) || run.signal.aborted) throw err;
      console.error('[scene] depth and mask', err);
      ctx.toast(t('The depth and mask images could not be made.'), 'warning', { key: 'scene-output-passes' });
    }
  }
  return { kind: 'still', name: name.name, width, height, fps: 0, frames: 1, via: null, blob, depth, mask, media: null, commit: name.commit };
}
