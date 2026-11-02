import { mediaFileUrl } from '../../../io/api';

export interface Peaks {
  rate: number;
  data: Float32Array;
}

const RATE = 500;
const SAMPLE_RATE = 8000;
const MAX_BYTES = 200 * 1024 * 1024;
const FLOOR_DB = -40;
const cache = new Map<string, Promise<Peaks | null>>();

async function decode(mediaId: string): Promise<Peaks | null> {
  try {
    const res = await fetch(mediaFileUrl(mediaId));
    if (!res.ok) return null;
    const len = Number(res.headers.get('content-length') ?? 0);
    if (len > MAX_BYTES) {
      void res.body?.cancel();
      return null;
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) return null;
    const ctx = new OfflineAudioContext(1, 1, SAMPLE_RATE);
    const audio = await ctx.decodeAudioData(buf);
    const per = Math.max(1, Math.floor(audio.sampleRate / RATE));
    const n = Math.ceil(audio.length / per);
    const data = new Float32Array(n);
    for (let c = 0; c < audio.numberOfChannels; c++) {
      const ch = audio.getChannelData(c);
      for (let i = 0; i < n; i++) {
        let m = data[i];
        const end = Math.min(ch.length, (i + 1) * per);
        for (let j = i * per; j < end; j++) {
          const v = Math.abs(ch[j]);
          if (v > m) m = v;
        }
        data[i] = m;
      }
    }
    return { rate: audio.sampleRate / per, data };
  } catch {
    return null;
  }
}

export function peaksFor(mediaId: string): Promise<Peaks | null> {
  let p = cache.get(mediaId);
  if (!p) {
    p = decode(mediaId);
    cache.set(mediaId, p);
  }
  return p;
}

export function drawWave(canvas: HTMLCanvasElement, peaks: Peaks | null, srcStartSec: number, secPerPx: number, cssW: number, cssH: number, color: string): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(cssW * dpr));
  const h = Math.max(1, Math.round(cssH * dpr));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  const g = canvas.getContext('2d');
  if (!g) return;
  g.clearRect(0, 0, w, h);
  g.fillStyle = color;
  const mid = h / 2;
  for (let x = 0; x < cssW; x += 2) {
    let amp = 0;
    if (peaks) {
      const a = Math.floor((srcStartSec + x * secPerPx) * peaks.rate);
      const b = Math.max(a + 1, Math.ceil((srcStartSec + (x + 2) * secPerPx) * peaks.rate));
      for (let i = Math.max(0, a); i < Math.min(peaks.data.length, b); i++) if (peaks.data[i] > amp) amp = peaks.data[i];
    }
    const db = amp > 0 ? 20 * Math.log10(amp) : FLOOR_DB;
    const k = Math.min(1, Math.max(0, (db - FLOOR_DB) / -FLOOR_DB));
    const bar = Math.max(dpr, k * h);
    g.fillRect(Math.round(x * dpr), Math.round(mid - bar / 2), Math.max(1, Math.round(dpr)), Math.round(bar));
  }
}
