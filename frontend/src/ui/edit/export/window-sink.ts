import type { QualityLevel } from 'mediabunny';
import type { EditQuality } from '../../../io/api-edit';
import { fpsValue } from '../../../engine/edit/time';
import type { ExportPlan, ExportSink } from './types';

export const AUDIO_RATE = 44100;

const LEVEL: Record<EditQuality, QualityLevel> = { low: 'low', medium: 'medium', high: 'high', veryhigh: 'very-high' };

export async function openWindowSink(plan: ExportPlan, canvas: OffscreenCanvas): Promise<ExportSink> {
  const mb = await import('mediabunny');
  const target = new mb.BufferTarget();
  const webm = plan.format === 'webm';
  const output = new mb.Output({ format: webm ? new mb.WebMOutputFormat() : new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const quality = new mb.Quality(LEVEL[plan.quality]);
  const video = new mb.CanvasSource(canvas, { codec: webm ? 'vp9' : 'avc', quality, latencyMode: 'quality' });
  const rate = fpsValue(plan.fps);
  output.addVideoTrack(video, { frameRate: plan.fps.num / plan.fps.den });
  const audio = plan.audioCodec ? new mb.AudioSampleSource({ codec: plan.audioCodec === 'aac' ? 'aac' : 'opus', quality }) : null;
  if (audio) output.addAudioTrack(audio);
  await output.start();
  const frame = 1 / rate;
  let done = false;

  return {
    path: 'window',
    async addFrame(_canvas, index) {
      await video.add((index * plan.fps.den) / plan.fps.num, frame);
    },
    async addAudio(slice) {
      if (!audio) return;
      const frames = Math.min(slice.left.length, slice.right.length);
      if (frames === 0) return;
      const planar = new Float32Array(frames * 2);
      planar.set(slice.left.subarray(0, frames), 0);
      planar.set(slice.right.subarray(0, frames), frames);
      const sample = new mb.AudioSample({ data: planar, format: 'f32-planar', numberOfChannels: 2, sampleRate: AUDIO_RATE, timestamp: slice.start });
      try {
        await audio.add(sample);
      } finally {
        sample.close();
      }
    },
    async finish() {
      await output.finalize();
      done = true;
      const buffer = target.buffer;
      if (!buffer) throw new Error('The encoder produced no file.');
      return { blob: new Blob([buffer], { type: webm ? 'video/webm' : 'video/mp4' }), media: null };
    },
    async abort() {
      if (done) return;
      done = true;
      try {
        await output.cancel();
      } catch (err) {
        console.error('[edit] encoder cancel', err);
      }
    },
  };
}
