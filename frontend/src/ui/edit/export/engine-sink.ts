import { beaconCancelEditEncode, cancelEditEncode, finishEditEncode, framesPerRequest, openEditEncode, putEditAudio, putEditFrames } from '../../../io/api-edit';
import type { ExportPlan, ExportSink } from './types';

export async function openEngineSink(plan: ExportPlan, signal: AbortSignal): Promise<ExportSink> {
  const { id } = await openEditEncode({
    width: plan.width,
    height: plan.height,
    fpsNum: plan.fps.num,
    fpsDen: plan.fps.den,
    frames: plan.frames,
    format: plan.format,
    quality: plan.quality,
    hasAudio: plan.audio,
    name: plan.name,
  });
  const frameBytes = plan.width * plan.height * 4;
  const perChunk = framesPerRequest(plan.width, plan.height);
  let chunk = new Uint8Array(new ArrayBuffer(frameBytes * perChunk));
  let held = 0;
  let flight: Promise<unknown> | null = null;
  let live = true;
  const onHide = (): void => {
    if (!live) return;
    live = false;
    beaconCancelEditEncode(id);
  };
  window.addEventListener('pagehide', onHide);
  const read = new OffscreenCanvas(plan.width, plan.height);
  const readCtx = read.getContext('2d', { willReadFrequently: true });

  const flush = async (): Promise<void> => {
    if (held === 0) return;
    if (flight) await flight;
    const body = held === perChunk ? chunk : new Uint8Array(chunk.buffer.slice(0, held * frameBytes));
    const sent = putEditFrames(id, body, signal);
    sent.catch(() => undefined);
    flight = sent;
    chunk = new Uint8Array(new ArrayBuffer(frameBytes * perChunk));
    held = 0;
  };

  return {
    path: 'engine',
    async addFrame(canvas) {
      if (!readCtx) throw new Error('The frame could not be read.');
      readCtx.clearRect(0, 0, plan.width, plan.height);
      readCtx.drawImage(canvas, 0, 0);
      const pixels = readCtx.getImageData(0, 0, plan.width, plan.height).data;
      chunk.set(pixels, held * frameBytes);
      held++;
      if (held === perChunk) await flush();
    },
    async addAudio(slice) {
      if (!plan.audio) return;
      const frames = Math.min(slice.left.length, slice.right.length);
      if (frames === 0) return;
      const pcm = new Float32Array(frames * 2);
      for (let i = 0; i < frames; i++) {
        pcm[i * 2] = slice.left[i];
        pcm[i * 2 + 1] = slice.right[i];
      }
      if (flight) await flight;
      const sent = putEditAudio(id, new Uint8Array(pcm.buffer), 'f32le', signal);
      sent.catch(() => undefined);
      flight = sent;
      await sent;
    },
    async finish() {
      await flush();
      if (flight) await flight;
      live = false;
      window.removeEventListener('pagehide', onHide);
      return { blob: null, media: await finishEditEncode(id) };
    },
    async abort() {
      window.removeEventListener('pagehide', onHide);
      if (!live) return;
      live = false;
      try {
        await cancelEditEncode(id);
      } catch (err) {
        console.error('[edit] encode session cancel', err);
      }
    },
  };
}
