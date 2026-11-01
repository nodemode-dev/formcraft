import type { SceneContext } from '../context';
import { reserveName } from './names';
import { Cancelled, checkRun, type Artifact, type Run } from './types';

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

export async function captureStill(ctx: SceneContext, run: Run): Promise<Artifact> {
  const { view, editor } = ctx;
  if (!editor.cameraView) editor.setCameraView(true);
  const [width, height] = view.stillSize();
  const name = reserveName('png');
  run.phase('capturing');
  await settledOrStopped(ctx, run);
  checkRun(run);
  const blob = await view.renderStill(width, height);
  checkRun(run);
  return { kind: 'still', name: name.name, width, height, fps: 0, frames: 1, via: null, blob, depth: null, media: null, commit: name.commit };
}
