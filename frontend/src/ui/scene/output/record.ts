import { SCENE_FPS } from '../../../engine/scene/types';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { applyTime } from '../timeline/driver';
import type { OutputSession } from '../view/output';
import { openEngineSink } from './engine-sink';
import { reserveName } from './names';
import { checkRun, guard, isCancel, type Artifact, type DepthArtifact, type EncodePath, type Finished, type FrameSink, type Run } from './types';
import { openWindowSink } from './window-sink';

export interface RecordPlan {
  readonly paths: readonly EncodePath[];
  readonly codec: string | null;
  readonly fps: number;
  readonly passes: boolean;
}

interface Pass {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly frames: number;
  readonly name: string;
  readonly passes: boolean;
}

interface Done {
  readonly main: Finished;
  readonly depth: Finished | null;
  readonly mask: Finished | null;
}

const POSE_MS = 45000;
const RENDER_MS = 20000;

const passName = (name: string, kind: 'depth' | 'mask'): string => name.replace(/\.mp4$/i, '') + `-${kind}.mp4`;

async function pass(ctx: SceneContext, run: Run, path: EncodePath, codec: string | null, o: Pass): Promise<Done> {
  const { view } = ctx;
  let sink: FrameSink | null = null;
  let depth: FrameSink | null = null;
  let mask: FrameSink | null = null;
  let session: OutputSession | null = null;
  try {
    if (path === 'window') {
      if (!codec) throw new Error('No H.264 profile fits this size.');
      sink = await openWindowSink({ width: o.width, height: o.height, fps: o.fps, codec }, run.signal);
    } else {
      sink = await openEngineSink(o, run.signal);
      if (o.passes) {
        depth = await openEngineSink({ ...o, name: passName(o.name, 'depth') }, run.signal);
        mask = await openEngineSink({ ...o, name: passName(o.name, 'mask') }, run.signal);
      }
    }
    checkRun(run);
    session = view.beginOutput(o.width, o.height);
    run.phase('recording', 0, o.frames);
    for (let n = 0; n < o.frames; n++) {
      checkRun(run);
      const at = (n / o.fps).toFixed(2);
      await guard(applyTime(ctx, n / o.fps), run.signal, POSE_MS, t('The scene did not finish posing for the frame at {time} s.').replace('{time}', at));
      const frame = await guard(view.renderFrame(), run.signal, RENDER_MS, t('The frame at {time} s did not finish drawing.').replace('{time}', at));
      checkRun(run);
      let durable = await sink.add(frame.rgba, n);
      if (depth && mask) {
        const extra = await session.passFrames();
        checkRun(run);
        durable = Math.min(durable, await depth.add(extra.depth, n), await mask.add(extra.mask, n));
      }
      run.phase('recording', durable, o.frames);
    }
    checkRun(run);
    if (path === 'engine') run.phase('saving');
    const main = await sink.finish();
    sink = null;
    let depthDone: Finished | null = null;
    let maskDone: Finished | null = null;
    if (depth && mask) {
      const [d, m] = [depth, mask];
      depth = null;
      mask = null;
      try {
        depthDone = await d.finish();
        maskDone = await m.finish();
      } catch (err) {
        if (isCancel(err) || run.signal.aborted) throw err;
        console.error('[scene] depth and mask videos', err);
        await Promise.all([d.abort(), m.abort()]);
        ctx.toast(t('The depth and mask videos could not be made. The main video was saved.'), 'warning', { key: 'scene-output-passes' });
      }
    }
    return { main, depth: depthDone, mask: maskDone };
  } catch (err) {
    await Promise.all([sink?.abort(), depth?.abort(), mask?.abort()]);
    throw err;
  } finally {
    session?.end();
  }
}

export async function recordVideo(ctx: SceneContext, run: Run, plan: RecordPlan): Promise<Artifact> {
  const { view, editor } = ctx;
  const [width, height] = view.videoSize();
  const fps = plan.fps || SCENE_FPS;
  const frames = Math.max(1, Math.round(editor.duration * fps));
  const name = reserveName('mp4');
  const playhead = editor.playhead;
  const job: Pass = { width, height, fps, frames, name: name.name, passes: plan.passes };
  const extra = (done: Finished | null, kind: 'depth' | 'mask'): DepthArtifact | null =>
    done?.media ? { name: passName(name.name, kind), blob: null, media: done.media } : null;
  try {
    let failure: unknown = new Error('Recording is not available here.');
    for (const path of plan.paths) {
      try {
        const done = await pass(ctx, run, path, plan.codec, job);
        const { main } = done;
        return { kind: 'video', name: name.name, width, height, fps, frames, via: path, blob: main.blob, depth: extra(done.depth, 'depth'), mask: extra(done.mask, 'mask'), media: main.media, commit: name.commit };
      } catch (err) {
        if (isCancel(err) || run.signal.aborted) throw err;
        console.error('[scene] recording path failed', path, err);
        failure = err;
      }
    }
    throw failure;
  } finally {
    try {
      await guard(applyTime(ctx, playhead), null, 5000, 'The playhead pose did not come back in time.');
    } catch (err) {
      console.error('[scene] restoring the playhead pose', err);
    }
    view.requestRender();
  }
}
