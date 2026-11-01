import type { FrameSink } from './types';

export interface WindowSinkOptions {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly codec: string;
}

export async function openWindowSink(o: WindowSinkOptions): Promise<FrameSink> {
  const mb = await import('mediabunny');
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target });
  const source = new mb.VideoSampleSource({ codec: 'avc', fullCodecString: o.codec, quality: mb.QUALITY_VERY_HIGH, latencyMode: 'quality' });
  output.addVideoTrack(source, { frameRate: o.fps });
  await output.start();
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
        await source.add(sample);
      } finally {
        sample.close();
      }
      added++;
      return added;
    },
    async finish() {
      await output.finalize();
      const buffer = target.buffer;
      if (!buffer) throw new Error('The encoder produced no file.');
      return { blob: new Blob([buffer], { type: 'video/mp4' }), media: null };
    },
    async abort() {
      try {
        await output.cancel();
      } catch (err) {
        console.error('[scene] encoder cancel', err);
      }
    },
  };
}
