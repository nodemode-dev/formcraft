import { gainSamples, soundWindow } from '../../../engine/edit/audio/mix';
import { needsShaping, shapeClip, shapeKey } from '../../../engine/edit/audio/shape';
import type { EditStore } from '../../../engine/edit/store';
import { trackAudible } from '../../../engine/edit/tracks';
import { soundShaped } from '../../../engine/edit/transitions';
import { TICKS_PER_SECOND, type EditElement, type Tick } from '../../../engine/edit/types';
import type { PreviewMedia } from './media';

interface Live {
  src: AudioBufferSourceNode;
  gain: GainNode;
}

const RAMP = 0.01;
const STRETCH_KEEP = 12;

type Sound = EditElement & { volumeDb: number; speed: number; trimStart: Tick; keepPitch: boolean; reverse?: boolean };

const dbGain = (db: number): number => Math.pow(10, db / 20);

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
      if (!trackAudible(scene, track)) continue;
      for (const el of track.elements) {
        if (el.muted || (el.kind !== 'video' && el.kind !== 'audio') || (el.kind === 'video' && el.freeze)) continue;
        const id = mediaOf(el);
        if (!id) continue;
        const sound = el as Sound;
        const pitched = needsShaping(sound);
        const win = soundWindow(track, sound, pitched);
        const end = win.to;
        if (end <= from) continue;
        const buffer = this.buffers.get(id);
        if (!buffer) {
          this.request(id);
          continue;
        }
        const at = Math.max(from, win.from);
        const fixed = pitched ? this.stretchedFor(id, sound, buffer) : null;
        if (pitched && !fixed) continue;
        const src = ctx.createBufferSource();
        const gain = ctx.createGain();
        const when = ctx.currentTime + Math.max(0, (at - from) / TICKS_PER_SECOND);
        if (fixed) {
          const offset = (at - el.start) / TICKS_PER_SECOND;
          if (offset >= fixed.duration) continue;
          src.buffer = fixed;
          src.start(when, offset, Math.min((end - at) / TICKS_PER_SECOND, fixed.duration - offset));
        } else {
          const offset = Math.max(0, (el.trimStart + (at - el.start) * el.speed) / TICKS_PER_SECOND);
          const length = ((end - at) * el.speed) / TICKS_PER_SECOND;
          if (offset >= buffer.duration) continue;
          src.buffer = buffer;
          src.playbackRate.value = el.speed > 0 ? el.speed : 1;
          src.start(when, offset, Math.min(length, buffer.duration - offset));
        }
        if (sound.anim?.volumeDb?.keys.length || soundShaped(track, el)) gain.gain.setValueCurveAtTime(gainSamples(sound, at, end, track), when, (end - at) / TICKS_PER_SECOND);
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
    const key = shapeKey(id, el);
    const hit = this.stretched.get(key);
    if (hit) return hit;
    if (this.stretching.has(key)) return null;
    this.stretching.add(key);
    const clip = { trimStart: el.trimStart, duration: el.duration, speed: el.speed, keepPitch: el.keepPitch, reverse: el.reverse };
    window.setTimeout(() => {
      this.stretching.delete(key);
      const sr = buffer.sampleRate;
      const out = shapeClip(buffer, clip);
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
