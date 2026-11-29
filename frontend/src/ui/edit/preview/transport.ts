import type { EditStore } from '../../../engine/edit/store';
import { frameCount, frameIndexAt, frameStart, snapToFrame } from '../../../engine/edit/time';
import { TICKS_PER_SECOND, type Tick } from '../../../engine/edit/types';
import type { Transport } from '../context';
import type { PreviewMedia } from './media';
import { PlaybackAudio } from './playback-audio';

const LEVEL_KEY = 'fc-edit-volume';

function readLevel(): { volume: number; muted: boolean } {
  try {
    const raw = JSON.parse(localStorage.getItem(LEVEL_KEY) ?? 'null') as { volume?: unknown; muted?: unknown } | null;
    const volume = typeof raw?.volume === 'number' && raw.volume >= 0 && raw.volume <= 1 ? raw.volume : 1;
    return { volume, muted: raw?.muted === true };
  } catch {
    return { volume: 1, muted: false };
  }
}

function writeLevel(volume: number, muted: boolean): void {
  try {
    localStorage.setItem(LEVEL_KEY, JSON.stringify({ volume, muted }));
  } catch {
    void 0;
  }
}

export class PlayTransport implements Transport {
  private head: Tick;
  private on = false;
  private anchorWall = 0;
  private anchorTick = 0;
  private raf = 0;
  private dur: Tick;
  private ticks = new Set<(t: Tick) => void>();
  private states = new Set<() => void>();
  private levels = new Set<() => void>();
  private audio: PlaybackAudio;
  private level = readLevel();
  private resched = false;
  private offs: Array<() => void> = [];

  constructor(
    private readonly store: EditStore,
    media: PreviewMedia,
  ) {
    this.dur = store.duration();
    this.head = this.clamp(store.doc.view.playhead);
    this.audio = new PlaybackAudio(store, media, () => this.exactTime(), () => this.audio.refresh());
    this.audio.setLevel(this.level.volume, this.level.muted);
    this.audio.prime();
    this.offs.push(
      store.on('change', () => this.onChange()),
      store.on('view', () => this.onView()),
    );
  }

  get playing(): boolean {
    return this.on;
  }

  get playhead(): Tick {
    return this.head;
  }

  get volume(): number {
    return this.level.volume;
  }

  get muted(): boolean {
    return this.level.muted;
  }

  get duration(): Tick {
    return this.dur;
  }

  private loopOn = false;

  private get span(): { in: Tick | null; out: Tick | null } {
    const v = this.store.doc.view;
    return { in: v.markIn ?? null, out: v.markOut ?? null };
  }

  get range(): { in: Tick | null; out: Tick | null } {
    return this.span;
  }

  get looping(): boolean {
    return this.loopOn;
  }

  setRange(inPoint: Tick | null, outPoint: Tick | null): void {
    let a = inPoint === null ? null : this.clamp(inPoint);
    let b = outPoint === null ? null : this.clamp(outPoint);
    if (a !== null && b !== null && b <= a) {
      if (inPoint !== this.span.in) b = null;
      else a = null;
    }
    this.store.setView({ markIn: a ?? -1, markOut: b ?? -1 });
    this.notifyState();
  }

  setLoop(on: boolean): void {
    if (this.loopOn === on) return;
    this.loopOn = on;
    this.notifyState();
  }

  private bounds(): { start: Tick; end: Tick } {
    const start = this.span.in ?? 0;
    const end = this.span.out !== null && this.span.out > start ? Math.min(this.span.out, this.dur) : this.dur;
    return { start, end };
  }

  renderTime(): Tick {
    const fps = this.store.doc.fps;
    const last = frameStart(Math.max(0, frameCount(this.dur, fps) - 1), fps);
    return Math.max(0, Math.min(this.head, last));
  }

  private exactTime(): Tick {
    if (!this.on) return this.head;
    return this.anchorTick + ((performance.now() - this.anchorWall) / 1000) * TICKS_PER_SECOND;
  }

  private clamp(t: Tick): Tick {
    return Math.max(0, Math.min(snapToFrame(t, this.store.doc.fps), this.dur));
  }

  private notify(): void {
    for (const fn of this.ticks) fn(this.head);
  }

  private notifyState(): void {
    for (const fn of this.states) fn();
  }

  onTick(fn: (t: Tick) => void): () => void {
    this.ticks.add(fn);
    return () => this.ticks.delete(fn);
  }

  onState(fn: () => void): () => void {
    this.states.add(fn);
    return () => this.states.delete(fn);
  }

  onLevel(fn: () => void): () => void {
    this.levels.add(fn);
    return () => this.levels.delete(fn);
  }

  play(): void {
    if (this.on) return;
    this.dur = this.store.duration();
    if (this.dur <= 0) return;
    const fps = this.store.doc.fps;
    const { start, end } = this.bounds();
    const last = frameStart(Math.max(0, frameCount(end, fps) - 1), fps);
    const ranged = this.span.in !== null || this.span.out !== null;
    if (this.head >= last || (ranged && this.head < start)) {
      this.head = start;
      this.commitHead();
      this.notify();
    }
    this.on = true;
    this.anchorWall = performance.now();
    this.anchorTick = this.head;
    this.audio.start(this.head);
    this.raf = requestAnimationFrame(this.loop);
    this.notifyState();
  }

  pause(): void {
    if (!this.on) return;
    this.on = false;
    cancelAnimationFrame(this.raf);
    this.audio.stop();
    this.commitHead();
    this.notifyState();
  }

  toggle(): void {
    if (this.on) this.pause();
    else this.play();
  }

  seek(t: Tick): void {
    const next = this.clamp(t);
    const moved = next !== this.head;
    this.head = next;
    if (this.on) {
      this.anchorWall = performance.now();
      this.anchorTick = next;
      this.audio.start(next);
    } else {
      this.commitHead();
    }
    if (moved) this.notify();
  }

  private commitHead(): void {
    if (this.store.doc.view.playhead !== this.head) this.store.setView({ playhead: this.head });
  }

  private loop = (): void => {
    if (!this.on) return;
    const fps = this.store.doc.fps;
    const cand = this.exactTime();
    const { start, end } = this.bounds();
    if (cand >= end && this.loopOn && end > start) {
      this.head = start;
      this.anchorWall = performance.now();
      this.anchorTick = start;
      this.audio.start(start);
      this.notify();
      this.raf = requestAnimationFrame(this.loop);
      return;
    }
    if (cand >= end) {
      this.head = end;
      this.on = false;
      this.audio.stop();
      this.commitHead();
      this.notify();
      this.notifyState();
      return;
    }
    const next = frameStart(frameIndexAt(cand, fps), fps);
    if (next !== this.head) {
      this.head = next;
      this.notify();
    }
    this.raf = requestAnimationFrame(this.loop);
  };

  private onChange(): void {
    const before = this.dur;
    this.dur = this.store.duration();
    const snapped = this.clamp(this.head);
    if (snapped !== this.head && !this.on) {
      this.head = snapped;
      this.notify();
    }
    if (before !== this.dur && this.dur <= 0 && this.on) this.pause();
    this.audio.prime();
    if (this.on && !this.resched) {
      this.resched = true;
      queueMicrotask(() => {
        this.resched = false;
        if (this.on) this.audio.refresh();
      });
    }
  }

  private onView(): void {
    const view = this.store.doc.view.playhead;
    if (view === this.head || this.on) return;
    this.head = this.clamp(view);
    this.notify();
  }

  setVolume(v: number): void {
    this.level = { volume: Math.max(0, Math.min(1, v)), muted: false };
    this.applyLevel();
  }

  setMuted(m: boolean): void {
    this.level = { volume: this.level.volume === 0 && !m ? 1 : this.level.volume, muted: m };
    this.applyLevel();
  }

  private applyLevel(): void {
    this.audio.setLevel(this.level.volume, this.level.muted);
    writeLevel(this.level.volume, this.level.muted);
    for (const fn of this.levels) fn();
  }

  forgetAudio(keep: ReadonlySet<string>): void {
    this.audio.forget(keep);
  }

  dispose(): void {
    this.on = false;
    cancelAnimationFrame(this.raf);
    for (const off of this.offs) off();
    this.offs = [];
    this.audio.dispose();
    this.ticks.clear();
    this.states.clear();
    this.levels.clear();
  }
}
