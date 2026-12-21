import * as THREE from 'three';
import { Emitter } from '../../../engine/emitter';
import type { ChangeReason, SceneObject, SceneSource } from '../../../engine/scene/types';
import { EDITOR_LAYER, type BuildEnv, type Built, type Builder, type KitApi } from '../contract';
import { abortError } from '../objects/common';
import { createPlaceholder, needsPlaceholder, type Placeholder } from '../objects/placeholder';

export interface SyncOptions {
  source: SceneSource;
  builders: readonly Builder[];
  kit: KitApi;
  mediaUrl(id: string): string;
  requestRender(): void;
  failed(obj: Readonly<SceneObject>, err: unknown): void;
  shown?(obj: Readonly<SceneObject>): boolean;
  prepare?(obj: Readonly<SceneObject>): Promise<void> | void;
}

export type SyncEvents = {
  built: [id: string, built: Built];
  gone: [id: string];
  settled: [];
};

export interface OptionalBuilt extends Built {
  setActive?(on: boolean): void;
  whenSeeked?(): Promise<void>;
  settle?(): Promise<void>;
}

interface Entry {
  id: string;
  run: number;
  abort: AbortController;
  built: OptionalBuilt | null;
  dead: boolean;
  placeholder: Placeholder | null;
  next: Entry | null;
}

const REBUILD: ReadonlySet<keyof SceneObject> = new Set<keyof SceneObject>(['asset', 'kind', 'shape']);

export class ObjectSync {
  readonly content = new THREE.Group();
  readonly events = new Emitter<SyncEvents>();
  readonly pending = new Set<string>();
  version = 0;

  private readonly source: SceneSource;
  private readonly byKind = new Map<string, Builder>();
  private readonly entries = new Map<string, Entry>();
  private readonly options: SyncOptions;
  private readonly held = new Set<string>();
  private generation = 0;
  private ticking = false;
  private dropped = false;
  private readonly offs: Array<() => void> = [];

  constructor(options: SyncOptions) {
    this.options = options;
    this.source = options.source;
    this.content.name = 'content';
    for (const b of options.builders) this.byKind.set(b.kind, b);
    const on = this.source.on.bind(this.source);
    this.offs.push(
      on('reset', () => this.reset()),
      on('added', (id, reason) => this.add(id, reason)),
      on('removed', (id) => this.remove(id)),
      on('changed', (id, keys) => this.change(id, keys)),
    );
    this.reset();
  }

  rootOf(id: string): THREE.Object3D | null {
    return this.entries.get(id)?.built?.root ?? null;
  }

  builtOf(id: string): OptionalBuilt | null {
    return this.entries.get(id)?.built ?? null;
  }

  ids(): string[] {
    return Array.from(this.entries.keys());
  }

  has(id: string): boolean {
    return this.entries.has(id);
  }

  idOf(node: THREE.Object3D | null): string | null {
    let at: THREE.Object3D | null = node;
    while (at) {
      const id = at.userData.sceneId;
      if (typeof id === 'string') return id;
      at = at.parent;
    }
    return null;
  }

  hold(id: string | null): void {
    this.held.clear();
    if (id) this.held.add(id);
  }

  transformHeld(id: string): boolean {
    return this.held.has(id);
  }

  boundsOf(id: string): THREE.Box3 | null {
    const built = this.builtOf(id);
    if (!built) return null;
    const box = built.bounds ? built.bounds() : new THREE.Box3().setFromObject(built.root);
    return box.isEmpty() ? null : box;
  }

  settled(limitMs = 30000): Promise<void> {
    if (this.pending.size === 0) return Promise.resolve();
    return new Promise((resolve) => {
      const done = (): void => {
        off();
        window.clearTimeout(timer);
        resolve();
      };
      const off = this.events.on('settled', done);
      const timer = window.setTimeout(done, limitMs);
    });
  }

  async settleBuilt(): Promise<void> {
    const waits: Array<Promise<void>> = [];
    for (const e of this.entries.values()) {
      const built = e.built;
      if (built?.whenSeeked) waits.push(built.whenSeeked().catch(() => undefined));
      if (built?.settle) waits.push(built.settle().catch(() => undefined));
    }
    await Promise.all(waits);
  }

  tick(dt: number, time: number): boolean {
    let any = false;
    for (const e of this.entries.values()) {
      const tick = e.built?.tick;
      if (!tick) continue;
      any = true;
      try {
        tick.call(e.built, dt, time);
      } catch (err) {
        console.error('[scene] tick', e.id, err);
      }
    }
    this.ticking = any;
    return any;
  }

  get animated(): boolean {
    return this.ticking;
  }

  seek(time: number): void {
    for (const e of this.entries.values()) {
      try {
        e.built?.seek?.(time);
      } catch (err) {
        console.error('[scene] seek', e.id, err);
      }
    }
  }

  private visibleOf(obj: Readonly<SceneObject>): boolean {
    return this.options.shown ? this.options.shown(obj) : obj.visible;
  }

  refreshVisibility(): void {
    for (const e of this.entries.values()) {
      const obj = this.source.object(e.id);
      if (e.built && obj) e.built.root.visible = this.visibleOf(obj);
    }
    this.version++;
  }

  setActiveCamera(id: string): void {
    for (const e of this.entries.values()) {
      const obj = this.source.object(e.id);
      if (obj?.kind === 'camera') e.built?.setActive?.(e.id === id);
    }
  }

  applyTransform(id: string): void {
    const entry = this.entries.get(id);
    const obj = this.source.object(id);
    if (!entry?.built || !obj) return;
    const root = entry.built.root;
    if (root.userData.handBone) return;
    const t = obj.transform;
    root.position.set(t.position[0], t.position[1], t.position[2]);
    root.rotation.set(t.rotation[0], t.rotation[1], t.rotation[2]);
    root.scale.set(t.scale[0], t.scale[1], t.scale[2]);
    root.updateMatrix();
    this.version++;
  }

  private reset(): void {
    this.generation++;
    for (const entry of Array.from(this.entries.values())) this.release(entry, false);
    this.entries.clear();
    this.pending.clear();
    this.version++;
    for (const obj of this.source.doc.objects) this.start(obj.id, 'load');
    this.options.requestRender();
  }

  private add(id: string, reason: ChangeReason): void {
    const had = this.entries.get(id);
    if (had) this.release(had, true);
    this.entries.delete(id);
    this.start(id, reason);
  }

  private remove(id: string): void {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.release(entry, true);
    this.entries.delete(id);
    this.pending.delete(id);
    this.version++;
    this.events.emit('gone', id);
    this.options.requestRender();
    this.checkSettled();
  }

  private change(id: string, keys: readonly (keyof SceneObject)[]): void {
    const entry = this.entries.get(id);
    const obj = this.source.object(id);
    if (!entry || !obj) return;
    if (keys.some((k) => REBUILD.has(k))) {
      if (entry.built && obj.kind === 'model' && !keys.includes('kind')) {
        this.start(id, 'user', false, entry);
        return;
      }
      this.release(entry, true);
      this.entries.delete(id);
      this.start(id, 'user', false);
      return;
    }
    const built = entry.built;
    if (!built) {
      if (entry.placeholder && keys.includes('transform')) {
        entry.placeholder.root.position.set(obj.transform.position[0], obj.transform.position[1], obj.transform.position[2]);
        this.options.requestRender();
      }
      return;
    }
    const set = new Set(keys);
    if (set.has('transform') && !this.held.has(id)) this.applyTransform(id);
    if (set.has('visible')) built.root.visible = this.visibleOf(obj);
    if (set.has('parent')) this.place(entry);
    try {
      built.update?.(obj, set);
    } catch (err) {
      console.error('[scene] update', id, err);
    }
    this.version++;
    this.options.requestRender();
  }

  private start(id: string, reason: ChangeReason, entrance = reason === 'user', shown: Entry | null = null): void {
    const obj = this.source.object(id);
    if (!obj) return;
    const builder = this.byKind.get(obj.kind);
    const entry: Entry = { id, run: 0, abort: new AbortController(), built: null, dead: false, placeholder: null, next: null };
    if (shown) {
      shown.next?.abort.abort();
      shown.next = entry;
    } else this.entries.set(id, entry);
    const current = (): boolean => (shown ? !shown.dead && shown.next === entry && this.entries.get(id) === shown : this.entries.get(id) === entry);
    const takeOver = (): void => {
      if (!shown) return;
      shown.next = null;
      this.release(shown, true);
      this.entries.set(id, entry);
    };
    if (!builder) {
      this.options.failed(obj, new Error(`no builder for ${obj.kind}`));
      return;
    }
    const gen = this.generation;
    if (!shown) this.showPlaceholder(entry, obj);
    const env: BuildEnv = {
      mediaUrl: this.options.mediaUrl,
      kit: this.options.kit,
      signal: entry.abort.signal,
      entrance: entrance && !reducedMotion(),
      requestRender: this.options.requestRender,
    };
    this.pending.add(id);
    let promise: Promise<Built>;
    try {
      const ready = this.options.prepare?.(obj);
      promise = ready
        ? ready.then(() => {
            if (entry.abort.signal.aborted) throw abortError();
            return builder.build(obj, env);
          })
        : builder.build(obj, env);
    } catch (err) {
      promise = Promise.reject(err);
    }
    promise.then(
      (built) => {
        this.dropPlaceholder(entry);
        if (entry.dead || gen !== this.generation || !current()) {
          this.safeDispose(built);
          return;
        }
        takeOver();
        this.adopt(entry, built as OptionalBuilt);
        const now = this.source.object(id);
        if (shown && now && now !== obj) built.update?.(now, new Set<keyof SceneObject>(['data', 'material']));
      },
      (err) => {
        this.dropPlaceholder(entry);
        if (entry.dead || gen !== this.generation || entry.abort.signal.aborted) return;
        takeOver();
        const fresh = this.source.object(id);
        if (fresh) this.options.failed(fresh, err);
      },
    ).finally(() => {
      if (gen !== this.generation || this.entries.get(id) !== entry) return;
      this.pending.delete(id);
      this.checkSettled();
    });
  }

  private showPlaceholder(entry: Entry, obj: Readonly<SceneObject>): void {
    if (!needsPlaceholder(obj)) return;
    const holder = obj.parent ? this.entries.get(obj.parent)?.built?.root : null;
    const placeholder = createPlaceholder(obj);
    (holder ?? this.content).add(placeholder.root);
    entry.placeholder = placeholder;
    this.options.requestRender();
  }

  private dropPlaceholder(entry: Entry): void {
    const placeholder = entry.placeholder;
    if (!placeholder) return;
    entry.placeholder = null;
    placeholder.dispose();
    this.options.requestRender();
  }

  private checkSettled(): void {
    if (this.pending.size === 0) this.events.emit('settled');
  }

  private adopt(entry: Entry, built: OptionalBuilt): void {
    const obj = this.source.object(entry.id);
    if (!obj) {
      this.safeDispose(built);
      return;
    }
    entry.built = built;
    built.root.userData.sceneId = entry.id;
    for (const helper of built.helpers ?? []) {
      helper.traverse((node) => node.layers.set(EDITOR_LAYER));
      if (!helper.parent) built.root.add(helper);
    }
    built.root.visible = this.visibleOf(obj);
    this.applyTransform(entry.id);
    this.place(entry);
    for (const other of this.entries.values()) {
      if (other.built && this.source.object(other.id)?.parent === entry.id) this.place(other);
    }
    if (obj.kind === 'camera') built.setActive?.(this.source.doc.activeCamera === entry.id);
    this.version++;
    this.events.emit('built', entry.id, built);
    this.options.requestRender();
  }

  private place(entry: Entry): void {
    const built = entry.built;
    const obj = this.source.object(entry.id);
    if (!built || !obj) return;
    const parent = obj.parent ? this.entries.get(obj.parent)?.built?.root : null;
    const target = parent ?? this.content;
    if (built.root.parent !== target) target.add(built.root);
  }

  private release(entry: Entry, keepChildren: boolean): void {
    if (entry.dead) return;
    entry.dead = true;
    entry.next?.abort.abort();
    entry.next = null;
    entry.abort.abort();
    this.dropPlaceholder(entry);
    const built = entry.built;
    entry.built = null;
    if (!built) return;
    if (keepChildren) {
      for (const other of this.entries.values()) {
        const child = other.built?.root;
        if (child && child.parent === built.root) this.content.add(child);
      }
    }
    built.root.parent?.remove(built.root);
    this.safeDispose(built);
  }

  private safeDispose(built: Built): void {
    try {
      built.dispose();
    } catch (err) {
      console.error('[scene] dispose', err);
    }
  }

  dispose(): void {
    if (this.dropped) return;
    this.dropped = true;
    for (const off of this.offs) off();
    this.generation++;
    for (const entry of Array.from(this.entries.values())) this.release(entry, false);
    this.entries.clear();
    this.pending.clear();
  }
}

function reducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}
