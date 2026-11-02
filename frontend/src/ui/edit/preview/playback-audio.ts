import { timeStretch } from '../../../engine/edit/audio/stretch';
import { evalProp } from '../../../engine/edit/keyframes';
import type { EditStore } from '../../../engine/edit/store';
import { TICKS_PER_SECOND, type EditElement, type Tick } from '../../../engine/edit/types';
import type { PreviewMedia } from './media';

interface Live {
  src: AudioBufferSourceNode;
  gain: GainNode;
}

const RAMP = 0.01;
const STRETCH_KEEP = 12;
const CURVE_PER_SECOND = 200;

type Sound = EditElement & { volumeDb: number; speed: number; trimStart: Tick; keepPitch: boolean };

const stretchKey = (id: string, el: Sound): string => `${id}|${el.trimStart}|${el.duration}|${el.speed}`;
const dbGain = (db: number): number => Math.pow(10, db / 20);

function gainCurve(el: Sound, a: Tick, b: Tick): Float32Array {
  const n = Math.max(2, Math.ceil(((b - a) / TICKS_PER_SECOND) * CURVE_PER_SECOND) + 1);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 1) out[i] = dbGain(evalProp(el, 'volumeDb', a + ((b - a) * i) / (n - 1) - el.start, el.volumeDb));
  return out;
}

function mediaOf(el: EditElement): string | null {
  if (el.kind === 'video') return el.hasAudio && !el.audioExtracted ? el.media.$media : null;
  if (el.kind === 'audio') return el.media.$media;
  return null;
}

export class PlaybackAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private live: Live[] = [];
  private volume = 1;
  private muted = false;
  private active = false;
  private buffers = new Map<string, AudioBuffer>();
  private asked = new Set<string>();
  private stretched = new Map<string, AudioBuffer>();
  private stretching = new Set<string>();

  constructor(
    private readonly store: EditStore,
    private readonly media: PreviewMedia,
    private readonly now: () => Tick,
    private readonly onLoaded: () => void,
  ) {}

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    const ctx = new Ctor();
    const master = ctx.createGain();
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.001;
    limiter.release.value = 0.12;
    const out = ctx.createGain();
    out.gain.value = 0.98;
    master.connect(limiter);
    limiter.connect(out);
    out.connect(ctx.destination);
    master.gain.value = this.muted ? 0 : this.volume;
    this.ctx = ctx;
    this.master = master;
    return ctx;
  }

  setLevel(volume: number, muted: boolean): void {
    this.volume = volume;
    this.muted = muted;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(muted ? 0 : volume, this.ctx.currentTime, RAMP);
  }

  start(from: Tick): void {
    this.active = true;
    this.silence();
    const ctx = this.ensure();
    if (!ctx) return;
    if (ctx.state === 'suspended') void ctx.resume();
    this.schedule(ctx, from);
  }

  refresh(): void {
    if (!this.active) return;
    this.start(this.now());
  }

  stop(): void {
    this.active = false;
    this.silence();
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  private silence(): void {
    for (const l of this.live) {
      l.src.onended = null;
      try {
        l.src.stop();
      } catch {
        void 0;
      }
      l.src.disconnect();
      l.gain.disconnect();
    }
    this.live = [];
  }

  private schedule(ctx: AudioContext, from: Tick): void {
    const scene = this.store.scene;
    for (const track of scene.tracks) {
      if (track.muted) continue;
      for (const el of track.elements) {
        if (el.muted || (el.kind !== 'video' && el.kind !== 'audio')) continue;
        const id = mediaOf(el);
        if (!id) continue;
        const end = el.start + el.duration;
        if (end <= from) continue;
        const buffer = this.buffers.get(id);
        if (!buffer) {
          this.request(id);
          continue;
        }
        const at = Math.max(from, el.start);
        const sound = el as Sound;
        const pitched = sound.keepPitch && Math.abs(sound.speed - 1) > 1e-4;
        const fixed = pitched ? this.stretchedFor(id, sound, buffer) : null;
        if (pitched && !fixed) continue;
        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        const when = ctx.currentTime + Math.max(0, (el.start - from) / TICKS_PER_SECOND);
        if (fixed) {
          const offset = (at - el.start) / TICKS_PER_SECOND;
          if (offset >= fixed.duration) continue;
          src.buffer = fixed;
          src.start(when, offset, Math.min((end - at) / TICKS_PER_SECOND, fixed.duration - offset));
        } else {
          const offset = (el.trimStart + (at - el.start) * el.speed) / TICKS_PER_SECOND;
          const length = ((end - at) * el.speed) / TICKS_PER_SECOND;
          if (offset >= buffer.duration) continue;
          src.buffer = buffer;
          src.playbackRate.value = el.speed > 0 ? el.speed : 1;
          src.start(when, offset, Math.min(length, buffer.duration - offset));
        }
        if (sound.anim?.volumeDb?.keys.length) gain.gain.setValueCurveAtTime(gainCurve(sound, at, end), when, (end - at) / TICKS_PER_SECOND);
        else gain.gain.value = dbGain(sound.volumeDb);
        src.connect(gain);
        gain.connect(this.master as GainNode);
        const live: Live = { src, gain };
        src.onended = () => {
          src.disconnect();
          gain.disconnect();
          this.live = this.live.filter((x) => x !== live);
        };
        this.live.push(live);
      }
    }
  }

  private stretchedFor(id: string, el: Sound, buffer: AudioBuffer): AudioBuffer | null {
    const key = stretchKey(id, el);
    const hit = this.stretched.get(key);
    if (hit) return hit;
    if (this.stretching.has(key)) return null;
    this.stretching.add(key);
    const { trimStart, duration, speed } = el;
    window.setTimeout(() => {
      this.stretching.delete(key);
      const sr = buffer.sampleRate;
      const from = Math.max(0, Math.floor((trimStart / TICKS_PER_SECOND) * sr));
      const to = Math.min(buffer.length, Math.ceil(((trimStart + duration * speed) / TICKS_PER_SECOND) * sr));
      const parts: Float32Array[] = [];
      for (let c = 0; c < buffer.numberOfChannels; c += 1) parts.push(buffer.getChannelData(c).subarray(from, Math.max(from, to)));
      const out = timeStretch(parts, sr, speed);
      const len = out[0]?.length ?? 0;
      if (!len || !this.ctx) return;
      const made = this.ctx.createBuffer(out.length, len, sr);
      out.forEach((ch, i) => made.copyToChannel(ch as Float32Array<ArrayBuffer>, i));
      if (this.stretched.size >= STRETCH_KEEP) this.stretched.delete(this.stretched.keys().next().value as string);
      this.stretched.set(key, made);
      if (this.active) this.onLoaded();
    }, 0);
    return null;
  }

  private request(id: string): void {
    if (this.asked.has(id)) return;
    this.asked.add(id);
    void this.media.audioBuffer(id).then((buffer) => {
      if (buffer) this.buffers.set(id, buffer);
      this.asked.delete(id);
      if (buffer && this.active) this.onLoaded();
    });
  }

  prime(): void {
    for (const track of this.store.scene.tracks)
      for (const el of track.elements) {
        const id = mediaOf(el);
        if (id && !this.buffers.has(id)) this.request(id);
      }
  }

  forget(keep: ReadonlySet<string>): void {
    for (const id of Array.from(this.buffers.keys())) if (!keep.has(id)) this.buffers.delete(id);
  }

  dispose(): void {
    this.active = false;
    this.silence();
    if (this.ctx) void this.ctx.close();
    this.ctx = null;
    this.master = null;
  }
}
