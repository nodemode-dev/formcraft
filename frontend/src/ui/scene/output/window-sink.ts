import { t } from '../../i18n';
import { guard, type FrameSink } from './types';

export interface WindowSinkOptions {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly codec: string;
}

const START_MS = 15000;
const FRAME_MS = 12000;
const FINISH_MS = 60000;
const CANCEL_MS = 1500;

export async function openWindowSink(o: WindowSinkOptions, signal: AbortSignal): Promise<FrameSink> {
  const mb = await guard(import('mediabunny'), signal, START_MS, t('The video encoder in this window did not load.'));
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const source = new mb.VideoSampleSource({ codec: 'avc', fullCodecString: o.codec, quality: mb.QUALITY_VERY_HIGH, latencyMode: 'quality' });
  output.addVideoTrack(source, { frameRate: o.fps });
  await guard(output.start(), signal, START_MS, t('The video encoder in this window did not start.'));
  let added = 0;
  return {
    path: 'window',
    async add(rgba, index) {
      const sample = new mb.VideoSample(rgba, {
        format: 'RGBA',
        codedWidth: o.width,
        codedHeight: o.height,
        timestamp: index / o.fps,
        duration: 1 / o.fps,
      });
      try {
        await guard(source.add(sample), signal, FRAME_MS, t('The video encoder in this window stopped answering.'));
      } finally {
        sample.close();
      }
      added++;
      return added;
    },
    async finish() {
      await guard(output.finalize(), signal, FINISH_MS, t('The video encoder in this window did not finish the file.'));
      const buffer = target.buffer;
      if (!buffer) throw new Error(t('The encoder produced no file.'));
      return { blob: new Blob([buffer], { type: 'video/mp4' }), media: null };
    },
    async abort() {
      try {
        await guard(output.cancel(), null, CANCEL_MS, 'cancel');
      } catch (err) {
        console.error('[scene] encoder cancel', err);
      }
    },
  };
}
