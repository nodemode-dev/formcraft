import { mixAudioSlices, type MixSlice } from '../../../engine/edit/audio/mix';
import { TICKS_PER_SECOND, type EditDoc, type EditScene } from '../../../engine/edit/types';
import { createMediaResolver } from '../preview/media';
import { unreadable, type AudioFeed } from './run';
import type { AudioSlice } from './types';
import { AUDIO_RATE } from './window-sink';

interface Held {
  from: number;
  channels: Float32Array[];
}

export function hasSound(scene: EditScene): boolean {
  for (const track of scene.tracks) {
    if (track.muted) continue;
    for (const el of track.elements) {
      if (el.muted) continue;
      if (el.kind === 'audio' || (el.kind === 'video' && el.hasAudio && !el.audioExtracted)) return true;
    }
  }
  return false;
}

export function createAudioFeed(doc: EditDoc, scene: EditScene, seconds: number): AudioFeed {
  const media = createMediaResolver({ fps: () => doc.fps, onFrame: () => undefined });
  const decode = async (id: string): Promise<AudioBuffer> => {
    const buffer = await media.audioBuffer(id);
    if (!buffer) throw new Error('The sound could not be read.');
    return buffer;
  };
  const lost: string[] = [];
  const gen = mixAudioSlices(doc, scene, decode, { from: 0, to: Math.round(seconds * TICKS_PER_SECOND), sampleRate: AUDIO_RATE, channels: 2, skipped: (el) => lost.push(el.name) });
  const held: Held[] = [];
  let reach = 0;
  let over = false;
  let first: Promise<void> | null = null;

  const pull = async (): Promise<void> => {
    const next = await gen.next();
    if (lost.length) throw unreadable(lost);
    if (next.done) {
      over = true;
      return;
    }
    const slice: MixSlice = next.value;
    held.push({ from: slice.offset, channels: slice.channels });
    reach = slice.offset + (slice.channels[0]?.length ?? 0);
  };

  return {
    prepare(signal) {
      first ??= pull();
      return Promise.race([
        first,
        new Promise<void>((_, reject) => signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true })),
      ]);
    },
    async slice(start, end): Promise<AudioSlice | null> {
      const s0 = Math.round(start * AUDIO_RATE);
      const s1 = Math.round(end * AUDIO_RATE);
      if (s1 <= s0) return null;
      if (first) await first;
      while (!over && reach < s1) await pull();
      const left = new Float32Array(s1 - s0);
      const right = new Float32Array(s1 - s0);
      for (const h of held) {
        const len = h.channels[0]?.length ?? 0;
        const a = Math.max(s0, h.from);
        const b = Math.min(s1, h.from + len);
        if (b <= a) continue;
        left.set(h.channels[0].subarray(a - h.from, b - h.from), a - s0);
        right.set((h.channels[1] ?? h.channels[0]).subarray(a - h.from, b - h.from), a - s0);
      }
      while (held.length && held[0].from + (held[0].channels[0]?.length ?? 0) <= s1) held.shift();
      return { start, left, right };
    },
    dispose() {
      void gen.return(undefined).catch(() => undefined);
      held.length = 0;
      media.dispose();
    },
  };
}
