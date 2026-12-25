import { evalProp } from '../keyframes';
import { trackAudible } from '../tracks';
import { shownSpan, soundGain, soundShaped } from '../transitions';
import { TICKS_PER_SECOND, type EditDoc, type EditElement, type EditScene, type EditTrack, type Tick } from '../types';
import { needsShaping, shapeClip } from './shape';

export const SLICE_SECONDS = 60;
export const OUTPUT_GAIN = 0.98;
const FLOOR_DB = -60;

export interface MixOptions {
  from: Tick;
  to: Tick;
  sampleRate?: number;
  channels?: number;
  skipped?: (el: EditElement) => void;
}

export interface MixSlice {
  offset: number;
  channels: Float32Array[];
}

export type DecodeFn = (mediaId: string) => Promise<AudioBuffer>;

export interface PcmSource {
  sampleRate: number;
  numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

export function dbToGain(db: number): number {
  return db <= FLOOR_DB ? 0 : Math.pow(10, db / 20);
}

export class Limiter {
  private env = 0;
  private readonly threshold: number;
  private readonly slope: number;
  private readonly attack: number;
  private readonly release: number;

  constructor(sampleRate: number, thresholdDb = -1, ratio = 20, attackMs = 1, releaseMs = 120) {
    this.threshold = Math.pow(10, thresholdDb / 20);
    this.slope = 1 - 1 / ratio;
    this.attack = 1 - Math.exp(-1 / (sampleRate * (attackMs / 1000)));
    this.release = 1 - Math.exp(-1 / (sampleRate * (releaseMs / 1000)));
  }

  process(channels: Float32Array[], gain = OUTPUT_GAIN): void {
    if (!channels.length) return;
    const n = channels[0].length;
    for (let i = 0; i < n; i++) {
      let level = 0;
      for (const c of channels) {
        const a = Math.abs(c[i]);
        if (a > level) level = a;
      }
      this.env += (level - this.env) * (level > this.env ? this.attack : this.release);
      let g = gain;
      if (this.env > this.threshold) g *= Math.pow(this.env / this.threshold, -this.slope);
      for (const c of channels) {
        const v = c[i] * g;
        c[i] = v > 1 ? 1 : v < -1 ? -1 : v;
      }
    }
  }
}

interface Heard {
  el: EditElement;
  track: EditTrack;
}

function audible(scene: EditScene): Heard[] {
  const out: Heard[] = [];
  for (const track of scene.tracks) {
    if (!trackAudible(scene, track)) continue;
    for (const el of track.elements) {
      if (el.muted) continue;
      if (el.kind === 'audio' || (el.kind === 'video' && el.hasAudio && !el.audioExtracted && !el.freeze)) out.push({ el, track });
    }
  }
  return out;
}

interface OfflineCtor {
  new (channels: number, length: number, sampleRate: number): OfflineAudioContext;
}

function offlineCtor(): OfflineCtor {
  const ctor = (globalThis as unknown as { OfflineAudioContext?: OfflineCtor }).OfflineAudioContext;
  if (!ctor) throw new Error('Audio mixing is not available in this webview');
  return ctor;
}

export function gainSamples(el: EditElement & { volumeDb: number }, a: Tick, b: Tick, track?: EditTrack): Float32Array {
  const seconds = (b - a) / TICKS_PER_SECOND;
  const n = Math.max(2, Math.ceil(seconds * 200) + 1);
  const values = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = a + ((b - a) * i) / (n - 1);
    const local = Math.min(el.duration, Math.max(0, t - el.start));
    values[i] = dbToGain(evalProp(el, 'volumeDb', local, el.volumeDb)) * (track ? soundGain(track, el, t) : 1);
  }
  return values;
}

export function soundWindow(track: EditTrack, el: EditElement & { trimStart: Tick; speed: number }, shaped: boolean): { from: Tick; to: Tick } {
  if (shaped) return { from: el.start, to: el.start + el.duration };
  const span = shownSpan(track, el);
  return { from: Math.max(span.from, el.start - Math.floor(el.trimStart / (el.speed > 0 ? el.speed : 1))), to: span.to };
}

interface Prepared {
  el: EditElement & { volumeDb: number; speed: number; trimStart: Tick; keepPitch: boolean; reverse?: boolean };
  track: EditTrack;
  buffer: AudioBuffer;
  stretched: Float32Array[] | null;
}

async function prepare(decode: DecodeFn, cache: Map<string, Promise<AudioBuffer>>, heard: Heard[], skipped?: (el: EditElement) => void): Promise<Prepared[]> {
  const out: Prepared[] = [];
  for (const { el: raw, track } of heard) {
    if (raw.kind !== 'audio' && raw.kind !== 'video') continue;
    const el = raw as Prepared['el'];
    const id = raw.media.$media;
    let p = cache.get(id);
    if (!p) {
      p = decode(id);
      cache.set(id, p);
    }
    let buffer: AudioBuffer;
    try {
      buffer = await p;
    } catch {
      skipped?.(raw);
      continue;
    }
    const stretched = needsShaping(el) ? shapeClip(buffer, el) : null;
    out.push({ el, track, buffer, stretched });
  }
  return out;
}

async function renderSlice(items: Prepared[], s0: number, samples: number, sr: number, nch: number): Promise<Float32Array[]> {
  const Ctor = offlineCtor();
  const ctx = new Ctor(nch, samples, sr);
  const s1 = s0 + (samples / sr) * TICKS_PER_SECOND;
  for (const { el, track, buffer, stretched } of items) {
    const win = soundWindow(track, el, !!stretched);
    const a = Math.max(win.from, s0);
    const b = Math.min(win.to, s1);
    if (!(b > a)) continue;
    const when = (a - s0) / TICKS_PER_SECOND;
    const node = ctx.createBufferSource();
    const gain = ctx.createGain();
    if (stretched) {
      const bsr = buffer.sampleRate;
      const total = stretched[0]?.length ?? 0;
      const x0 = Math.min(total, Math.max(0, Math.floor(((a - el.start) / TICKS_PER_SECOND) * bsr)));
      const x1 = Math.min(total, Math.ceil(((b - el.start) / TICKS_PER_SECOND) * bsr) + 1);
      if (x1 <= x0) continue;
      const win = ctx.createBuffer(stretched.length, x1 - x0, bsr);
      stretched.forEach((ch, i) => win.copyToChannel(ch.subarray(x0, x1) as Float32Array<ArrayBuffer>, i));
      node.buffer = win;
      node.start(when, 0, (x1 - x0) / bsr);
    } else {
      node.buffer = buffer;
      node.playbackRate.value = el.speed > 0 ? el.speed : 1;
      const offset = Math.max(0, (el.trimStart + (a - el.start) * el.speed) / TICKS_PER_SECOND);
      node.start(when, offset, ((b - a) / TICKS_PER_SECOND) * el.speed);
    }
    const animated = el.anim?.volumeDb?.keys.length || soundShaped(track, el);
    if (animated) gain.gain.setValueCurveAtTime(gainSamples(el, a, b, track), when, (b - a) / TICKS_PER_SECOND);
    else gain.gain.value = dbToGain(el.volumeDb);
    node.connect(gain);
    gain.connect(ctx.destination);
  }
  const rendered = await ctx.startRendering();
  const out: Float32Array[] = [];
  for (let c = 0; c < nch; c++) out.push(rendered.getChannelData(Math.min(c, rendered.numberOfChannels - 1)).slice());
  return out;
}

export async function* mixAudioSlices(doc: EditDoc, scene: EditScene, decode: DecodeFn, opts: MixOptions): AsyncGenerator<MixSlice> {
  void doc;
  const sr = opts.sampleRate ?? 44100;
  const nch = opts.channels ?? 2;
  const total = Math.max(0, Math.floor(((opts.to - opts.from) / TICKS_PER_SECOND) * sr));
  const step = SLICE_SECONDS * sr;
  const els = audible(scene).filter(({ el, track }) => {
    const s = shownSpan(track, el);
    return s.from < opts.to && s.to > opts.from;
  });
  const cache = new Map<string, Promise<AudioBuffer>>();
  const items = els.length ? await prepare(decode, cache, els, opts.skipped) : [];
  const limiter = new Limiter(sr);
  for (let off = 0; off < total; off += step) {
    const n = Math.min(step, total - off);
    const s0 = opts.from + (off / sr) * TICKS_PER_SECOND;
    const channels = items.length ? await renderSlice(items, s0, n, sr, nch) : Array.from({ length: nch }, () => new Float32Array(n));
    limiter.process(channels);
    yield { offset: off, channels };
  }
}

export async function mixAudio(doc: EditDoc, scene: EditScene, decode: DecodeFn, opts: MixOptions): Promise<Float32Array[]> {
  const sr = opts.sampleRate ?? 44100;
  const nch = opts.channels ?? 2;
  const total = Math.max(0, Math.floor(((opts.to - opts.from) / TICKS_PER_SECOND) * sr));
  const out = Array.from({ length: nch }, () => new Float32Array(total));
  for await (const slice of mixAudioSlices(doc, scene, decode, opts)) {
    slice.channels.forEach((ch, i) => out[i].set(ch, slice.offset));
  }
  return out;
}

export function toAudioBuffer(channels: Float32Array[], sampleRate: number): AudioBuffer {
  const Ctor = (globalThis as unknown as { AudioBuffer?: new (o: { length: number; numberOfChannels: number; sampleRate: number }) => AudioBuffer }).AudioBuffer;
  if (!Ctor) throw new Error('Audio buffers are not available in this webview');
  const buf = new Ctor({ length: channels[0]?.length ?? 1, numberOfChannels: Math.max(1, channels.length), sampleRate });
  channels.forEach((c, i) => buf.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  return buf;
}

export function waveformPeaks(src: PcmSource, opts: { trimStart: Tick; duration: Tick; speed: number; perPeak?: number }): Float32Array {
  const per = Math.max(1, opts.perPeak ?? 128);
  const sr = src.sampleRate;
  const len = src.numberOfChannels ? src.getChannelData(0).length : 0;
  const from = Math.max(0, Math.floor((opts.trimStart / TICKS_PER_SECOND) * sr));
  const to = Math.min(len, Math.ceil(((opts.trimStart + opts.duration * (opts.speed > 0 ? opts.speed : 1)) / TICKS_PER_SECOND) * sr));
  const count = Math.max(0, Math.ceil((to - from) / per));
  const out = new Float32Array(count);
  for (let c = 0; c < src.numberOfChannels; c++) {
    const data = src.getChannelData(c);
    for (let p = 0; p < count; p++) {
      const end = Math.min(to, from + (p + 1) * per);
      let peak = out[p];
      for (let i = from + p * per; i < end; i++) {
        const v = Math.abs(data[i]);
        if (v > peak) peak = v;
      }
      out[p] = peak;
    }
  }
  return out;
}
