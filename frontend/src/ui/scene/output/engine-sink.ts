import { cancelEncode, finishEncode, openEncode, putFrames } from './engine-api';
import type { FrameSink } from './types';

const CHUNK_BYTES = 8 * 1024 * 1024;

export interface EngineSinkOptions {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly frames: number;
  readonly name: string;
}

export async function openEngineSink(o: EngineSinkOptions, signal: AbortSignal): Promise<FrameSink> {
  const { id } = await openEncode(o.width, o.height, o.fps, o.frames, o.name);
  const frameBytes = o.width * o.height * 4;
  const perChunk = Math.max(1, Math.floor(CHUNK_BYTES / frameBytes));
  let chunk = new Uint8Array(frameBytes * perChunk);
  let held = 0;
  let acked = 0;
  let flight: Promise<void> | null = null;

  const flush = async (): Promise<void> => {
    if (held === 0) return;
    if (flight) await flight;
    const body = held === perChunk ? chunk : chunk.slice(0, held * frameBytes);
    const sent = putFrames(id, body, signal).then((received) => {
      acked = received;
    });
    sent.catch(() => undefined);
    flight = sent;
    chunk = new Uint8Array(frameBytes * perChunk);
    held = 0;
  };

  return {
    path: 'engine',
    async add(rgba) {
      chunk.set(rgba, held * frameBytes);
      held++;
      if (held === perChunk) await flush();
      return acked;
    },
    async finish() {
      await flush();
      if (flight) await flight;
      return { blob: null, media: await finishEncode(id) };
    },
    async abort() {
      try {
        await cancelEncode(id);
      } catch (err) {
        console.error('[scene] encode session cancel', err);
      }
    },
  };
}
