import { renderFrame, sourceTickOf } from '../../../engine/edit/render/frame';
import { shownAt } from '../../../engine/edit/transitions';
import type { EditStore } from '../../../engine/edit/store';
import { frameStart } from '../../../engine/edit/time';
import type { EditScene } from '../../../engine/edit/types';
import { t } from '../../i18n';
import { createMediaResolver } from '../preview/media';
import { openEngineSink } from './engine-sink';
import { createExportSurface } from './surface';
import { Cancelled, type AudioSlice, type ExportPath, type ExportPlan, type ExportSink, type Finished, type Progress } from './types';
import { openWindowSink } from './window-sink';

export interface AudioFeed {
  prepare(signal: AbortSignal): Promise<void>;
  slice(start: number, end: number): Promise<AudioSlice | null>;
  dispose(): void;
}

export interface RunArgs {
  store: EditStore;
  plan: ExportPlan;
  signal: AbortSignal;
  progress(p: Progress): void;
  feed: AudioFeed | null;
}

export interface RunResult {
  finished: Finished;
  via: ExportPath;
  audioCodec: string | null;
}

const AUDIO_SHARE = 5;
const CHUNK_SECONDS = 10;
const YIELD_EVERY = 4;

const check = (signal: AbortSignal): void => {
  if (signal.aborted) throw new Cancelled();
};

export const unreadable = (names: string[]): Error => new Error(t('These clips could not be read, so nothing was exported: {names}').replace('{names}', () => Array.from(new Set(names)).join(', ')));

const yieldToUi =(): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, 0));

async function loadFonts(scene: EditScene): Promise<void> {
  if (!document.fonts) return;
  const wanted = new Set<string>();
  for (const track of scene.tracks) {
    for (const el of track.elements) {
      if (el.kind === 'text') wanted.add(`${el.text.italic ? 'italic ' : ''}${el.text.fontWeight} ${Math.max(1, el.text.fontSize)}px "${el.text.fontFamily}"`);
      if (el.mask?.kind === 'text' && el.mask.fontFamily) wanted.add(`400 ${Math.max(1, el.mask.fontSize ?? 32)}px "${el.mask.fontFamily}"`);
    }
  }
  await Promise.all(Array.from(wanted).map((face) => document.fonts.load(face).catch(() => [])));
}

export async function runExport(args: RunArgs): Promise<RunResult> {
  const { store, plan, signal, progress, feed } = args;
  const doc = store.doc;
  const scene = store.scene;
  const media = createMediaResolver({ fps: () => doc.fps, onFrame: () => undefined, fullImages: true });
  const xs = createExportSurface(plan.width, plan.height);
  const frameSeconds = plan.fps.den / plan.fps.num;
  const totalSeconds = plan.frames * frameSeconds;
  let sink: ExportSink | null = null;
  let audioAt = 0;

  const pushAudio = async (upTo: number): Promise<void> => {
    if (!feed) return;
    while (audioAt < upTo - 1e-9) {
      check(signal);
      const end = Math.min(audioAt + CHUNK_SECONDS, totalSeconds);
      const slice = await feed.slice(audioAt, end);
      if (slice && sink) await sink.addAudio(slice);
      audioAt = end;
    }
  };

  try {
    progress({ percent: 0, note: t('Preparing') });
    await loadFonts(scene);
    check(signal);
    const lost: string[] = [];
    for (const track of scene.tracks) {
      if (track.hidden) continue;
      for (const el of track.elements) {
        if (el.hidden || (el.kind !== 'video' && el.kind !== 'image')) continue;
        const got = el.kind === 'video' ? await media.frameAsync(el.media.$media, sourceTickOf(el, el.start)) : await media.imageAsync(el.media.$media);
        check(signal);
        if (!got) lost.push(el.name);
      }
    }
    if (lost.length) throw unreadable(lost);
    if (feed) {
      await feed.prepare(signal);
      check(signal);
    }
    progress({ percent: AUDIO_SHARE, note: t('Rendering frames') });
    sink = plan.path === 'window' ? await openWindowSink(plan, xs.canvas) : await openEngineSink(plan, signal);

    for (let i = 0; i < plan.frames; i++) {
      check(signal);
      const at = frameStart(i, plan.fps);
      const waits: Array<Promise<unknown>> = [];
      const names: string[] = [];
      for (const track of scene.tracks) {
        if (track.hidden) continue;
        for (const el of track.elements) {
          if (el.hidden || !shownAt(track, el, at)) continue;
          if (el.kind === 'video') waits.push(media.frameAsync(el.media.$media, sourceTickOf(el, at)));
          else if (el.kind === 'image') waits.push(media.imageAsync(el.media.$media));
          else continue;
          names.push(el.name);
        }
      }
      if (waits.length) {
        const got = await Promise.all(waits);
        check(signal);
        const lost = names.filter((_, k) => !got[k]);
        if (lost.length) throw unreadable(lost);
      }
      check(signal);
      xs.begin();
      renderFrame(doc, scene, at, xs.surface, media);
      await sink.addFrame(xs.canvas, i);
      if ((i + 1) * frameSeconds - audioAt >= CHUNK_SECONDS) await pushAudio(audioAt + CHUNK_SECONDS);
      progress({ percent: AUDIO_SHARE + ((100 - AUDIO_SHARE) * (i + 1)) / plan.frames, note: t('Rendering frames') });
      if (i % YIELD_EVERY === YIELD_EVERY - 1) await yieldToUi();
    }
    await pushAudio(totalSeconds);
    check(signal);
    progress({ percent: 100, note: t('Finishing the file') });
    const finished = await sink.finish();
    return { finished, via: plan.path, audioCodec: plan.audioCodec };
  } catch (err) {
    if (sink) await sink.abort();
    throw err;
  } finally {
    media.dispose();
    xs.free();
    feed?.dispose();
  }
}
