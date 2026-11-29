import { t } from '../../i18n';
import { cancelEncode, finishEncode, openEncode, putFrames } from './engine-api';
import { guard, type FrameSink } from './types';

const CHUNK_BYTES = 8 * 1024 * 1024;

export interface EngineSinkOptions {
  readonly width: number;
  readonly height: number;
  readonly fps: number;
  readonly frames: number;
  readonly name: string;
}

const OPEN_MS = 20000;
const SEND_MS = 30000;
const FINISH_MS = 330000;
const CANCEL_MS = 1500;

export async function openEngineSink(o: EngineSinkOptions, signal: AbortSignal): Promise<FrameSink> {
  const own = new AbortController();
  const drop = (): void => own.abort();
  signal.addEventListener('abort', drop, { once: true });
  let id: string;
  try {
    ({ id } = await guard(openEncode(o.width, o.height, o.fps, o.frames, o.name, own.signal), signal, OPEN_MS, t('The engine did not start the video encoder in time.')));
  } catch (err) {
    own.abort();
    signal.removeEventListener('abort', drop);
    throw err;
  }
  const frameBytes = o.width * o.height * 4;
  const perChunk = Math.max(1, Math.floor(CHUNK_BYTES / frameBytes));
  let chunk = new Uint8Array(frameBytes * perChunk);
  let held = 0;
  let acked = 0;
  let flight: Promise<void> | null = null;
  const late = t('The engine stopped taking frames. It may be busy or the encoder may have stopped.');

  const flush = async (): Promise<void> => {
    if (held === 0) return;
    if (flight) await guard(flight, signal, SEND_MS, late);
    const body = held === perChunk ? chunk : chunk.slice(0, held * frameBytes);
    const sent = putFrames(id, body, own.signal).then((received) => {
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
      if (flight) await guard(flight, signal, SEND_MS, late);
      const media = await guard(finishEncode(id, own.signal), signal, FINISH_MS, t('The engine did not finish the video in time.'));
      signal.removeEventListener('abort', drop);
      return { blob: null, media };
    },
    async abort() {
      own.abort();
      signal.removeEventListener('abort', drop);
      try {
        await cancelEncode(id, AbortSignal.timeout(CANCEL_MS));
      } catch (err) {
        console.error('[scene] encode session cancel', err);
      }
    },
  };
}
