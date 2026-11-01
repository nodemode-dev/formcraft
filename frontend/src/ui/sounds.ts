import { jobs } from '../engine/jobs';
import type { Job } from '../io/api';

export type SoundEvent = 'job-succeeded' | 'job-failed' | 'job-queued' | 'export-finished';

export interface SoundSettings {
  enabled: boolean;
  volume: number;
  perEvent: Record<SoundEvent, boolean>;
}

export const SOUND_EVENTS: readonly { id: SoundEvent; label: string }[] = [
  { id: 'job-queued', label: 'Job queued' },
  { id: 'job-succeeded', label: 'Job succeeded' },
  { id: 'job-failed', label: 'Job failed' },
  { id: 'export-finished', label: 'Export finished' },
];

const STORAGE_KEY = 'formcraft.sounds';
const IDS: readonly SoundEvent[] = SOUND_EVENTS.map((e) => e.id);
const DEFAULT_VOLUME = 0.7;
const EVENT_GAP_MS = 150;
const RETRY_AFTER_MS = 5000;
const QUEUED_DELAY_MS = 140;
const FRESH_JOB_MS = 3000;

type AudioCtor = typeof AudioContext;

const clampVolume = (v: number): number => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : DEFAULT_VOLUME);

function fresh(): SoundSettings {
  return { enabled: false, volume: DEFAULT_VOLUME, perEvent: { 'job-queued': true, 'job-succeeded': true, 'job-failed': true, 'export-finished': true } };
}

function copy(s: SoundSettings): SoundSettings {
  return { enabled: s.enabled, volume: s.volume, perEvent: { ...s.perEvent } };
}

function load(): SoundSettings {
  const out = fresh();
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as Partial<SoundSettings> | null;
    if (!raw || typeof raw !== 'object') return out;
    if (typeof raw.enabled === 'boolean') out.enabled = raw.enabled;
    if (typeof raw.volume === 'number') out.volume = clampVolume(raw.volume);
    if (raw.perEvent && typeof raw.perEvent === 'object') {
      for (const id of IDS) {
        const v = (raw.perEvent as Record<string, unknown>)[id];
        if (typeof v === 'boolean') out.perEvent[id] = v;
      }
    }
  } catch {
    return fresh();
  }
  return out;
}

function save(s: SoundSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(s));
  } catch {
    return;
  }
}

const url = (id: SoundEvent): string => `${import.meta.env.BASE_URL}sounds/${id}.wav`;

class Sounds {
  private state = load();
  private readonly listeners = new Set<(s: SoundSettings) => void>();
  private ctx: AudioContext | null = null;
  private readonly buffers = new Map<SoundEvent, AudioBuffer>();
  private readonly loading = new Map<SoundEvent, Promise<AudioBuffer | null>>();
  private readonly failedAt = new Map<SoundEvent, number>();
  private readonly lastAt = new Map<SoundEvent, number>();

  settings(): SoundSettings {
    return copy(this.state);
  }

  set(patch: Partial<SoundSettings>): void {
    const next = copy(this.state);
    if (typeof patch.enabled === 'boolean') next.enabled = patch.enabled;
    if (typeof patch.volume === 'number') next.volume = clampVolume(patch.volume);
    if (patch.perEvent) {
      for (const id of IDS) {
        const v = (patch.perEvent as Partial<Record<SoundEvent, unknown>>)[id];
        if (typeof v === 'boolean') next.perEvent[id] = v;
      }
    }
    const same = next.enabled === this.state.enabled && next.volume === this.state.volume && IDS.every((id) => next.perEvent[id] === this.state.perEvent[id]);
    if (same) return;
    this.state = next;
    save(next);
    if (next.enabled) this.warm();
    for (const fn of Array.from(this.listeners)) {
      try {
        fn(copy(next));
      } catch (err) {
        console.error('[sounds]', err);
      }
    }
  }

  on(fn: (s: SoundSettings) => void): () => void {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  }

  play(e: SoundEvent): void {
    if (!this.state.enabled || !this.state.perEvent[e]) return;
    const now = performance.now();
    const last = this.lastAt.get(e);
    if (last !== undefined && now - last < EVENT_GAP_MS) return;
    this.lastAt.set(e, now);
    this.start(e);
  }

  preview(e: SoundEvent): void {
    this.start(e);
  }

  warm(): void {
    const c = this.context();
    if (!c) return;
    void this.running(c);
    for (const id of IDS) void this.buffer(c, id);
  }

  private start(e: SoundEvent): void {
    if (this.state.volume <= 0) return;
    const c = this.context();
    if (!c) return;
    const volume = this.state.volume;
    void Promise.all([this.running(c), this.buffer(c, e)]).then(([live, buf]) => {
      if (!live || !buf) return;
      const src = c.createBufferSource();
      const gain = c.createGain();
      gain.gain.value = volume * volume;
      src.buffer = buf;
      src.connect(gain);
      gain.connect(c.destination);
      src.start();
      src.onended = () => {
        src.disconnect();
        gain.disconnect();
      };
    });
  }

  private context(): AudioContext | null {
    if (this.ctx && this.ctx.state !== 'closed') return this.ctx;
    try {
      if (typeof navigator !== 'undefined' && navigator.userActivation && !navigator.userActivation.hasBeenActive) return null;
      const Ctor: AudioCtor | undefined = window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
      if (!Ctor) return null;
      this.ctx = new Ctor();
      return this.ctx;
    } catch {
      return null;
    }
  }

  private async running(c: AudioContext): Promise<boolean> {
    if (c.state === 'running') return true;
    try {
      await c.resume();
    } catch {
      return false;
    }
    return (c.state as AudioContextState) === 'running';
  }

  private buffer(c: AudioContext, id: SoundEvent): Promise<AudioBuffer | null> {
    const have = this.buffers.get(id);
    if (have) return Promise.resolve(have);
    const pending = this.loading.get(id);
    if (pending) return pending;
    const failed = this.failedAt.get(id);
    if (failed !== undefined && performance.now() - failed < RETRY_AFTER_MS) return Promise.resolve(null);
    const job = (async (): Promise<AudioBuffer | null> => {
      try {
        const res = await fetch(url(id));
        if (!res.ok) throw new Error(`sound ${id}: ${res.status}`);
        const decoded = await c.decodeAudioData(await res.arrayBuffer());
        this.buffers.set(id, decoded);
        return decoded;
      } catch {
        this.failedAt.set(id, performance.now());
        return null;
      } finally {
        this.loading.delete(id);
      }
    })();
    this.loading.set(id, job);
    return job;
  }
}

export const sounds = new Sounds();

const eventFor = (status: Job['status']): SoundEvent | null => {
  if (status === 'queued') return 'job-queued';
  if (status === 'succeeded') return 'job-succeeded';
  if (status === 'failed' || status === 'timed_out') return 'job-failed';
  return null;
};

let wired = false;

export function wireSounds(): void {
  if (wired) return;
  wired = true;
  const startedAt = Date.now();
  const seen = new Map<string, Job['status']>();
  const pendingQueued = new Map<string, number>();
  for (const j of jobs.list({ includeDismissed: true })) seen.set(j.id, j.status);

  jobs.on('change', (job) => {
    const before = seen.get(job.id);
    seen.set(job.id, job.status);
    if (before === job.status) return;
    if (before === undefined && Date.parse(job.createdAt) < startedAt - FRESH_JOB_MS) return;
    const e = eventFor(job.status);
    const timer = pendingQueued.get(job.id);
    if (timer !== undefined && job.status !== 'queued' && job.status !== 'running') {
      window.clearTimeout(timer);
      pendingQueued.delete(job.id);
    }
    if (!e) return;
    if (e === 'job-queued') {
      if (timer !== undefined) window.clearTimeout(timer);
      pendingQueued.set(
        job.id,
        window.setTimeout(() => {
          pendingQueued.delete(job.id);
          sounds.play('job-queued');
        }, QUEUED_DELAY_MS),
      );
      return;
    }
    sounds.play(e);
  });

  const unlock = (): void => {
    if (sounds.settings().enabled) sounds.warm();
  };
  window.addEventListener('pointerdown', unlock, { capture: true, once: true });
  window.addEventListener('keydown', unlock, { capture: true, once: true });
}
