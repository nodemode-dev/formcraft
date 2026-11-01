import { SCENE_FPS } from '../../../engine/scene/types';
import type { SceneContext } from '../context';
import { applyTime } from '../timeline/driver';
import { openEngineSink } from './engine-sink';
import { reserveName } from './names';
import { checkRun, isCancel, type Artifact, type EncodePath, type Finished, type FrameSink, type Run } from './types';
import { openWindowSink } from './window-sink';

export interface RecordPlan {
  readonly paths: readonly EncodePath[];
  readonly codec: string | null;
}

interface Pass {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly frames: number;
  readonly name: string;
}

async function pass(ctx: SceneContext, run: Run, path: EncodePath, codec: string | null, o: Pass): Promise<Finished> {
  const { view } = ctx;
  let sink: FrameSink | null = null;
  try {
    if (path === 'window') {
      if (!codec) throw new Error('No H.264 profile fits this size.');
      sink = await openWindowSink({ width: o.width, height: o.height, fps: o.fps, codec });
    } else {
      sink = await openEngineSink(o, run.signal);
    }
    view.beginOutput(o.width, o.height);
    run.phase('recording', 0, o.frames);
    for (let n = 0; n < o.frames; n++) {
      checkRun(run);
      await applyTime(ctx, n / o.fps);
      const frame = await view.renderFrame();
      checkRun(run);
      const durable = await sink.add(frame.rgba, n);
      run.phase('recording', durable, o.frames);
    }
    checkRun(run);
    if (path === 'engine') run.phase('saving');
    return await sink.finish();
  } catch (err) {
    if (sink) await sink.abort();
    throw err;
  } finally {
    view.endOutput();
  }
}

export async function recordVideo(ctx: SceneContext, run: Run, plan: RecordPlan): Promise<Artifact> {
  const { view, editor } = ctx;
  const [width, height] = view.videoSize();
  const fps = SCENE_FPS;
  const frames = Math.max(1, Math.round(editor.duration * fps));
  const name = reserveName('mp4');
  const playhead = editor.playhead;
  const job: Pass = { width, height, fps, frames, name: name.name };
  try {
    let failure: unknown = new Error('Recording is not available here.');
    for (const path of plan.paths) {
      try {
        const done = await pass(ctx, run, path, plan.codec, job);
        return { kind: 'video', name: name.name, width, height, fps, frames, via: path, blob: done.blob, depth: null, mask: null, media: done.media, commit: name.commit };
      } catch (err) {
        if (isCancel(err) || run.signal.aborted) throw err;
        console.error('[scene] recording path failed', path, err);
        failure = err;
      }
    }
    throw failure;
  } finally {
    try {
      await applyTime(ctx, playhead);
    } catch (err) {
      console.error('[scene] restoring the playhead pose', err);
    }
    view.requestRender();
  }
}
