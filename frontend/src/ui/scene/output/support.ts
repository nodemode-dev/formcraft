import { t } from '../../i18n';
import { engineEncodes } from './engine-api';
import { guard } from './types';

const PROBE_MS = 5000;

export interface Support {
  readonly window: string | null;
  readonly engine: boolean;
}

const BITRATE_PROBE = 8_000_000;
const PROFILES: readonly number[] = [0x64, 0x4d, 0x42];
const known = new Map<string, Promise<string | null>>();

export function windowEncoderPresent(): boolean {
  return typeof window.VideoEncoder === 'function' && typeof window.VideoFrame === 'function';
}

function levelFor(width: number, height: number): number {
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16);
  if (blocks <= 3600) return 0x1f;
  if (blocks <= 8192) return 0x28;
  if (blocks <= 22080) return 0x32;
  return 0x33;
}

const hex = (n: number): string => n.toString(16).padStart(2, '0');

export function avcCandidates(width: number, height: number): string[] {
  const level = hex(levelFor(width, height));
  return PROFILES.map((p) => `avc1.${hex(p)}00${level}`);
}

async function probe(width: number, height: number, fps: number): Promise<string | null> {
  if (width % 2 || height % 2) return null;
  for (const codec of avcCandidates(width, height)) {
    try {
      const asked = window.VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate: BITRATE_PROBE,
        framerate: fps,
        latencyMode: 'quality',
        avc: { format: 'avc' },
      });
      const res = await guard(asked, null, PROBE_MS, 'probe');
      if (res.supported) return codec;
    } catch {
      continue;
    }
  }
  return null;
}

export function windowCodec(width: number, height: number, fps: number): Promise<string | null> {
  if (!windowEncoderPresent()) return Promise.resolve(null);
  const key = `${width}x${height}@${fps}`;
  let hit = known.get(key);
  if (!hit) {
    hit = probe(width, height, fps);
    known.set(key, hit);
  }
  return hit;
}

export async function findSupport(width: number, height: number, fps: number): Promise<Support> {
  const [win, engine] = await Promise.all([windowCodec(width, height, fps), engineEncodes()]);
  return { window: win, engine };
}

export function usable(support: Support): boolean {
  return support.window !== null || support.engine;
}

export function unavailableReason(support: Support): string {
  if (windowEncoderPresent() && !support.window) {
    return t('This window cannot encode H.264 at this size and the engine has no video encoder, so recording is off. Stills still work.');
  }
  return t('No H.264 video encoder is available in this window or in the engine, so recording is off. Stills still work.');
}
