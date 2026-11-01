import { Emitter } from '../../../engine/emitter';
import { SHOTS_MAX, blankShot, clampSec, indexAt, layout, moveItem, nextStart, previousStart, totalOf, type Shot, type Slot, type TextField } from './model';

export type ShotChange = 'structure' | 'text' | 'duration' | 'image';

type Events = {
  shots: [kind: ShotChange, id: string | null];
  head: [];
  select: [id: string | null];
  play: [playing: boolean];
  dirty: [];
  reset: [];
};

interface Anchor { id: string; offset: number }

export class Store {
  private list: Shot[] = [];
  private cut: Slot[] = [];
  private head = 0;
  private active: string | null = null;
  private run = false;
  private loading = false;
  private noted: string | null = null;
  private frame = 0;
  private t0 = 0;
  private h0 = 0;
  private readonly emitter = new Emitter<Events>();

  version = 0;

  get shots(): readonly Shot[] {
    return this.list;
  }

  get slots(): readonly Slot[] {
    return this.cut;
  }

  get total(): number {
    return totalOf(this.cut);
  }

  get playhead(): number {
    return this.head;
  }

  get playing(): boolean {
    return this.run;
  }

  get selectedId(): string | null {
    return this.active;
  }

  get selected(): Shot | null {
    return this.active ? (this.list.find((s) => s.id === this.active) ?? null) : null;
  }

  get index(): number {
    return this.active ? this.cut.findIndex((s) => s.id === this.active) : -1;
  }

  get hasRoom(): boolean {
    return this.list.length < SHOTS_MAX;
  }

  on<K extends keyof Events>(event: K, fn: (...args: Events[K]) => void): () => void {
    return this.emitter.on(event, fn);
  }

  slotOf(id: string): Slot | undefined {
    return this.cut.find((s) => s.id === id);
  }

  load(shots: Shot[], selected: string | null): void {
    this.loading = true;
    this.pause();
    this.loading = false;
    this.list = shots;
    this.cut = layout(shots);
    this.version = 0;
    const slot = selected ? this.slotOf(selected) : undefined;
    this.head = slot ? slot.start : 0;
    this.active = this.cut[indexAt(this.cut, this.head)]?.id ?? null;
    this.noted = this.active;
    this.emitter.emit('reset');
    this.emitter.emit('select', this.active);
    this.emitter.emit('head');
  }

  addShot(): Shot | null {
    if (!this.hasRoom) return null;
    const shot = blankShot();
    this.list = [...this.list, shot];
    this.commit('structure', shot.id, this.anchor());
    this.select(shot.id);
    return shot;
  }

  restoreShot(shot: Shot, index: number): void {
    if (!this.hasRoom || this.list.some((s) => s.id === shot.id)) return;
    const at = Math.min(Math.max(0, index), this.list.length);
    this.list = [...this.list.slice(0, at), shot, ...this.list.slice(at)];
    this.commit('structure', shot.id, this.anchor());
    this.select(shot.id);
  }

  deleteShot(id: string): { shot: Shot; index: number } | null {
    const index = this.list.findIndex((s) => s.id === id);
    if (index < 0) return null;
    const shot = this.list[index];
    const wasActive = this.active === id;
    const anchor = wasActive ? null : this.anchor();
    this.list = this.list.filter((s) => s.id !== id);
    this.commit('structure', id, anchor);
    if (wasActive) {
      const target = this.list[index] ?? this.list[index - 1];
      this.setHead(target ? (this.slotOf(target.id)?.start ?? 0) : 0);
      this.rebase();
    }
    return { shot, index };
  }

  moveShot(from: number, to: number): void {
    if (from === to || from < 0 || from >= this.list.length) return;
    const anchor = this.anchor();
    this.list = moveItem(this.list, from, to);
    this.commit('structure', this.list[Math.min(Math.max(0, to), this.list.length - 1)].id, anchor);
  }

  setText(id: string, key: TextField, value: string): void {
    const shot = this.list.find((s) => s.id === id);
    if (!shot || shot[key] === value) return;
    shot[key] = value;
    this.version++;
    this.emitter.emit('shots', 'text', id);
    this.emitter.emit('dirty');
  }

  setDuration(id: string, seconds: number): void {
    const shot = this.list.find((s) => s.id === id);
    const next = clampSec(seconds);
    if (!shot || shot.duration === next) return;
    const anchor = this.anchor();
    shot.duration = next;
    this.commit('duration', id, anchor);
  }

  setImage(id: string, mediaId: string | null): void {
    const shot = this.list.find((s) => s.id === id);
    if (!shot || shot.image === mediaId) return;
    shot.image = mediaId;
    this.version++;
    this.emitter.emit('shots', 'image', id);
    this.emitter.emit('dirty');
  }

  select(id: string): void {
    const slot = this.slotOf(id);
    if (!slot) return;
    this.setHead(slot.start);
    this.rebase();
  }

  seek(t: number): void {
    this.setHead(t);
    this.rebase();
  }

  play(): void {
    if (this.run || !this.list.length) return;
    if (this.head >= this.total - 1e-6) this.setHead(0);
    this.run = true;
    this.rebase();
    this.emitter.emit('play', true);
    this.frame = requestAnimationFrame(this.tick);
  }

  pause(): void {
    if (!this.run) return;
    this.run = false;
    cancelAnimationFrame(this.frame);
    this.emitter.emit('play', false);
    this.noteSelection();
  }

  toggle(): void {
    if (this.run) this.pause();
    else this.play();
  }

  previous(): void {
    this.seek(previousStart(this.cut, this.head));
  }

  next(): void {
    const at = nextStart(this.cut, this.head);
    if (at !== null) this.seek(at);
  }

  toStart(): void {
    this.seek(0);
  }

  toEnd(): void {
    this.pause();
    this.seek(this.total);
  }

  private readonly tick = (): void => {
    if (!this.run) return;
    const next = this.h0 + (performance.now() - this.t0) / 1000;
    if (next >= this.total) {
      this.run = false;
      this.setHead(this.total);
      this.emitter.emit('play', false);
      return;
    }
    this.setHead(next);
    this.frame = requestAnimationFrame(this.tick);
  };

  private noteSelection(): void {
    if (this.loading || this.active === this.noted) return;
    this.noted = this.active;
    this.version++;
    this.emitter.emit('dirty');
  }

  private rebase(): void {
    this.h0 = this.head;
    this.t0 = performance.now();
  }

  private anchor(): Anchor | null {
    const slot = this.cut[indexAt(this.cut, this.head)];
    return slot ? { id: slot.id, offset: Math.max(0, this.head - slot.start) } : null;
  }

  private commit(kind: ShotChange, id: string | null, anchor: Anchor | null): void {
    this.cut = layout(this.list);
    this.version++;
    const slot = anchor ? this.slotOf(anchor.id) : undefined;
    this.emitter.emit('shots', kind, id);
    this.setHead(slot ? Math.min(slot.start + anchor!.offset, slot.end) : this.head, true);
    this.rebase();
    this.emitter.emit('dirty');
  }

  private setHead(t: number, force = false): void {
    const next = Math.min(Math.max(0, t), this.total);
    const moved = next !== this.head;
    this.head = next;
    const id = this.cut[indexAt(this.cut, next)]?.id ?? null;
    if (id !== this.active) {
      this.active = id;
      this.emitter.emit('select', id);
      if (!this.run) this.noteSelection();
    }
    if (moved || force) this.emitter.emit('head');
  }
}
