import { Emitter } from '../emitter';
import type { ChangeReason, SceneDoc, SceneEvent, SceneEvents, SceneObject, SceneSource, Timeline } from './types';
import { blankScene, contentSignature, parseScene } from './doc';
import { History } from './history';
import { assignObject, changedKeys, cloneObject } from './objects';
import { cloneTimeline } from './tl-core';
import { Tx, type Delta, type TxHost } from './tx';

export class StoreBase implements SceneSource, TxHost {
  protected doc_: SceneDoc;
  protected readonly index = new Map<string, SceneObject>();
  protected selected_: string | null = null;
  protected baseline_: Timeline;
  protected tx: Tx | null = null;
  protected txLabel = '';
  protected readonly emitter = new Emitter<SceneEvents>();
  readonly history = new History();
  private savedSig: string;
  private dirty_ = false;

  constructor(initial?: unknown) {
    this.doc_ = initial === undefined ? blankScene() : parseScene(initial).doc;
    this.reindex();
    this.baseline_ = cloneTimeline(this.doc_.timeline);
    this.savedSig = contentSignature(this.doc_);
    this.history.on('change', () => this.emit('history'));
  }

  get doc(): Readonly<SceneDoc> {
    return this.doc_;
  }

  get objects(): readonly SceneObject[] {
    return this.doc_.objects;
  }

  get selected(): string | null {
    return this.selected_;
  }

  get baseline(): Timeline {
    return this.baseline_;
  }

  get dirty(): boolean {
    return this.dirty_;
  }

  get gesturing(): boolean {
    return this.tx !== null;
  }

  object(id: string): Readonly<SceneObject> | undefined {
    return this.index.get(id);
  }

  has(id: string): boolean {
    return this.index.has(id);
  }

  on<E extends SceneEvent>(event: E, fn: (...args: SceneEvents[E]) => void): () => void {
    return this.emitter.on(event, fn);
  }

  get canUndo(): boolean {
    return this.history.canUndo;
  }

  get canRedo(): boolean {
    return this.history.canRedo;
  }

  get undoLabel(): string | null {
    return this.history.undoLabel;
  }

  get redoLabel(): string | null {
    return this.history.redoLabel;
  }

  undo(): Promise<boolean> {
    this.commit();
    return this.history.undo();
  }

  redo(): Promise<boolean> {
    this.commit();
    return this.history.redo();
  }

  begin(label: string): void {
    if (this.tx) this.commit();
    this.tx = new Tx(this);
    this.txLabel = label;
  }

  commit(): boolean {
    const tx = this.tx;
    if (!tx) return false;
    this.tx = null;
    const delta = tx.close();
    if (!delta) return false;
    this.pushStep(this.txLabel, delta);
    this.checkDirty();
    return true;
  }

  cancel(): boolean {
    const tx = this.tx;
    if (!tx) return false;
    this.tx = null;
    const delta = tx.close();
    if (!delta) return false;
    this.applyDelta(delta, 'before', 'user');
    return true;
  }

  markSaved(): void {
    this.savedSig = contentSignature(this.doc_);
    this.checkDirty();
  }

  load(input: unknown): string[] {
    const { doc, issues } = parseScene(input);
    this.tx = null;
    this.doc_ = doc;
    this.reindex();
    this.baseline_ = cloneTimeline(doc.timeline);
    this.selected_ = null;
    this.history.clear();
    this.savedSig = contentSignature(doc);
    const wasDirty = this.dirty_;
    this.dirty_ = false;
    this.emit('reset');
    this.emit('selection', null);
    this.emit('timeline');
    this.emit('history');
    if (wasDirty) this.emit('dirty', false);
    return issues;
  }

  reset(): void {
    this.load(blankScene());
  }

  protected emit<E extends SceneEvent>(event: E, ...args: SceneEvents[E]): void {
    this.emitter.emit(event, ...args);
  }

  protected reindex(): void {
    this.index.clear();
    for (const o of this.doc_.objects) this.index.set(o.id, o);
  }

  protected checkDirty(): void {
    const now = contentSignature(this.doc_) !== this.savedSig;
    if (now === this.dirty_) return;
    this.dirty_ = now;
    this.emit('dirty', now);
  }

  protected run<T>(label: string, fn: (tx: Tx) => T): T {
    if (this.tx) return fn(this.tx);
    const tx = new Tx(this);
    const out = fn(tx);
    const delta = tx.close();
    if (delta) this.pushStep(label, delta);
    this.checkDirty();
    return out;
  }

  protected pushStep(label: string, delta: Delta): void {
    this.history.push({
      label,
      undo: () => this.applyDelta(delta, 'before', 'undo'),
      redo: () => this.applyDelta(delta, 'after', 'redo'),
    });
  }

  protected applyDelta(delta: Delta, dir: 'before' | 'after', reason: ChangeReason): void {
    const added: string[] = [];
    const removed: string[] = [];
    const changed: Array<[string, (keyof SceneObject)[]]> = [];
    for (const [id, pair] of delta.objects) {
      const target = dir === 'before' ? pair.before : pair.after;
      const live = this.index.get(id);
      if (!target) {
        if (live) {
          this.index.delete(id);
          removed.push(id);
        }
      } else if (live) {
        const keys = changedKeys(live, target);
        assignObject(live, target);
        if (keys.length) changed.push([id, keys]);
      } else {
        this.index.set(id, cloneObject(target));
        added.push(id);
      }
    }
    const list = this.doc_.objects;
    if (delta.order) {
      const wanted = dir === 'before' ? delta.order.before : delta.order.after;
      const next: SceneObject[] = [];
      const placed = new Set<string>();
      for (const id of wanted) {
        const o = this.index.get(id);
        if (o && !placed.has(id)) {
          next.push(o);
          placed.add(id);
        }
      }
      for (const o of this.index.values()) if (!placed.has(o.id)) next.push(o);
      list.splice(0, list.length, ...next);
    } else if (added.length || removed.length) {
      const next = list.filter((o) => this.index.get(o.id) === o);
      for (const id of added) next.push(this.index.get(id) as SceneObject);
      list.splice(0, list.length, ...next);
    }
    if (delta.timeline) this.doc_.timeline = cloneTimeline(dir === 'before' ? delta.timeline.before : delta.timeline.after);
    if (delta.baseline) this.baseline_ = cloneTimeline(dir === 'before' ? delta.baseline.before : delta.baseline.after);
    if (delta.activeCamera) this.doc_.activeCamera = dir === 'before' ? delta.activeCamera.before : delta.activeCamera.after;
    let selection = this.selected_;
    if (delta.selected) selection = dir === 'before' ? delta.selected.before : delta.selected.after;
    if (selection && !this.index.has(selection)) selection = null;
    const selectionChanged = selection !== this.selected_;
    this.selected_ = selection;

    const rank = new Map(list.map((o, i) => [o.id, i]));
    added.sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0));
    for (const id of removed) this.emit('removed', id, reason);
    for (const id of added) this.emit('added', id, reason);
    for (const [id, keys] of changed) this.emit('changed', id, keys, reason);
    if (delta.order) this.emit('order');
    if (delta.timeline) this.emit('timeline');
    if (delta.activeCamera) this.emit('env', ['activeCamera']);
    if (selectionChanged) this.emit('selection', selection);
    this.checkDirty();
  }
}
