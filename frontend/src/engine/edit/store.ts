import { Emitter, type Unsubscribe } from '../emitter';
import { clearMostSpecific, emptySelection, sanitiseSelection, selectClips, selectKeyframes, selectMaskPoints, type SelectMode } from './selection';
import { clipboardKind, copyClips, copyKeys, pasteClipsOp, pasteKeysOp } from './clipboard';
import { blankEdit, normaliseEdit, type LoadResult } from './doc';
import { EditHistory } from './history';
import { moveKeysOp, removeKeysOp, setKeyCurveOp, setParamOp, toggleKeyOp } from './ops-key';
import {
  addElementOp,
  addMediaClipOp,
  duplicateOp,
  extractAudioOp,
  moveOp,
  patchElementOp,
  recoverAudioOp,
  recoverState,
  removeMediaOp,
  removeOp,
  speedOp,
  splitOp,
  toggleHideOp,
  toggleMuteOp,
  trimOp,
  type MediaInfo,
  type RecoverState,
} from './ops-clip';
import {
  addBookmarkOp,
  addEffectOp,
  addSceneOp,
  moveBookmarkOp,
  moveEffectOp,
  patchBookmarkOp,
  patchEffectOp,
  removeBookmarkOp,
  removeEffectOp,
  removeSceneOp,
  setBackgroundOp,
  setCanvasOp,
  setFpsOp,
  setGuidesOp,
  setMaskOp,
  setViewOp,
  switchSceneOp,
  toggleBookmarkOp,
} from './ops-misc';
import { allElements, currentScene, findElement, sceneEnd, settleDoc } from './tracks';
import type {
  Background,
  Bezier4,
  Bookmark,
  CanvasSize,
  EditDoc,
  EditElement,
  EditScene,
  EditTrack,
  EffectInstance,
  GuideState,
  KeyValue,
  Mask,
  PlacementStrategy,
  Rational,
  Selection,
  Tick,
  TimelineView,
} from './types';

export interface Gesture {
  preview(fn: (d: EditDoc) => EditDoc): void;
  commit(): void;
  abort(): void;
}

export interface ChangeEvent {
  reason: string;
  ids: string[];
}

type Events = {
  change: [ChangeEvent];
  selection: [];
  history: [];
  view: [];
};

type KeyRefs = Selection['keyframes'];

function diffIds(a: EditDoc, b: EditDoc): string[] {
  if (a === b) return [];
  const before = new Map<string, EditElement>();
  for (const s of a.scenes) for (const t of s.tracks) for (const e of t.elements) before.set(e.id, e);
  const out: string[] = [];
  for (const s of b.scenes) {
    for (const t of s.tracks) {
      for (const e of t.elements) {
        if (before.get(e.id) !== e) out.push(e.id);
        before.delete(e.id);
      }
    }
  }
  for (const id of before.keys()) out.push(id);
  return out;
}

class GestureImpl implements Gesture {
  open = true;

  constructor(
    private readonly store: EditStore,
    readonly label: string,
    public base: EditDoc,
  ) {}

  preview(fn: (d: EditDoc) => EditDoc): void {
    if (this.open) this.store.gesturePreview(this, fn);
  }

  commit(): void {
    if (this.open) this.store.gestureEnd(this, true);
  }

  abort(): void {
    if (this.open) this.store.gestureEnd(this, false);
  }
}

export class EditStore {
  private cur: EditDoc;
  private sel: Selection = emptySelection();
  private readonly hist = new EditHistory();
  private readonly emitter = new Emitter<Events>();
  private gesture: GestureImpl | null = null;

  constructor(doc?: EditDoc) {
    this.cur = settleDoc(doc ?? blankEdit());
  }

  get doc(): EditDoc {
    return this.cur;
  }

  replace(doc: EditDoc): void {
    if (this.gesture) this.gesture.abort();
    const prev = this.cur;
    this.cur = settleDoc(doc);
    this.hist.clear();
    this.sel = emptySelection();
    this.emitter.emit('change', { reason: 'replace', ids: diffIds(prev, this.cur) });
    this.emitter.emit('history');
    this.emitter.emit('selection');
    this.emitter.emit('view');
  }

  get scene(): EditScene {
    return currentScene(this.cur);
  }

  get selection(): Selection {
    return this.sel;
  }

  get canUndo(): boolean {
    return this.hist.canUndo && !this.gesture;
  }

  get canRedo(): boolean {
    return this.hist.canRedo && !this.gesture;
  }

  get undoLabel(): string | null {
    return this.hist.undoLabel;
  }

  get redoLabel(): string | null {
    return this.hist.redoLabel;
  }

  get gestureActive(): boolean {
    return this.gesture !== null;
  }

  on(ev: 'change', fn: (e: ChangeEvent) => void): Unsubscribe;
  on(ev: 'selection' | 'history' | 'view', fn: () => void): Unsubscribe;
  on(ev: keyof Events, fn: (...args: never[]) => void): Unsubscribe {
    return this.emitter.on(ev, fn as never);
  }

  private setSelection(next: Selection): void {
    if (next === this.sel) return;
    this.sel = next;
    this.emitter.emit('selection');
  }

  private settleSelection(): void {
    this.setSelection(sanitiseSelection(this.sel, this.scene));
  }

  select(ids: string[], mode: SelectMode = 'replace'): void {
    const known = new Set(allElements(this.scene).map((e) => e.id));
    this.setSelection(selectClips(this.sel, mode === 'toggle' ? ids.filter((i) => known.has(i) || this.sel.clips.includes(i)) : ids.filter((i) => known.has(i)), mode));
  }

  selectKeys(keys: KeyRefs, mode: SelectMode = 'replace'): void {
    this.setSelection(selectKeyframes(this.sel, keys, mode));
    this.settleSelection();
  }

  selectMaskPoints(points: number[], mode: SelectMode = 'replace'): void {
    this.setSelection(selectMaskPoints(this.sel, points, mode));
  }

  clearSelection(): boolean {
    if (this.gesture) {
      this.gesture.abort();
      return true;
    }
    const r = clearMostSpecific(this.sel);
    this.setSelection(r.sel);
    return r.cleared;
  }

  private step(label: string, next: EditDoc, prev: EditDoc, selAfter: Selection | null, selBefore: Selection | null): void {
    this.cur = next;
    this.hist.push({ label, before: prev, after: next, selBefore, selAfter });
    this.emitter.emit('change', { reason: label, ids: diffIds(prev, next) });
    this.emitter.emit('history');
    this.settleSelection();
  }

  private apply(label: string, fn: (d: EditDoc) => EditDoc, select?: () => string[]): boolean {
    if (this.gesture) this.gesture.abort();
    const prev = this.cur;
    const next = settleDoc(fn(prev));
    if (next === prev) return false;
    if (select) {
      const selBefore = this.sel;
      const selAfter = sanitiseSelection({ clips: select(), keyframes: [], maskPoints: [] }, currentScene(next));
      this.sel = selAfter;
      this.step(label, next, prev, selAfter, selBefore);
      this.emitter.emit('selection');
      return true;
    }
    this.step(label, next, prev, null, null);
    return true;
  }

  transact(label: string, fn: (d: EditDoc) => EditDoc, select?: string[]): void {
    this.apply(label, fn, select ? () => select : undefined);
  }

  begin(label: string): Gesture {
    if (this.gesture) this.gesture.abort();
    const g = new GestureImpl(this, label, this.cur);
    this.gesture = g;
    return g;
  }

  gesturePreview(g: GestureImpl, fn: (d: EditDoc) => EditDoc): void {
    if (this.gesture !== g) return;
    const prev = this.cur;
    const next = settleDoc(fn(g.base));
    if (next === prev) return;
    this.cur = next;
    this.emitter.emit('change', { reason: g.label, ids: diffIds(prev, next) });
    this.settleSelection();
  }

  gestureEnd(g: GestureImpl, commit: boolean): void {
    if (this.gesture !== g) return;
    g.open = false;
    this.gesture = null;
    const working = this.cur;
    if (commit) {
      if (working !== g.base) {
        this.hist.push({ label: g.label, before: g.base, after: working, selBefore: null, selAfter: null });
        this.emitter.emit('history');
      }
      return;
    }
    if (working !== g.base) {
      this.cur = g.base;
      this.emitter.emit('change', { reason: `${g.label} cancelled`, ids: diffIds(working, g.base) });
      this.settleSelection();
    }
  }

  private restore(doc: EditDoc): EditDoc {
    const live = this.cur;
    const hasScene = doc.scenes.some((s) => s.id === live.currentScene);
    const main = doc.scenes.find((s) => s.main) ?? doc.scenes[0];
    return { ...doc, view: live.view, currentScene: hasScene ? live.currentScene : main.id };
  }

  undo(): void {
    if (this.gesture) return;
    const s = this.hist.undo();
    if (!s) return;
    const prev = this.cur;
    this.cur = this.restore(s.before);
    this.emitter.emit('change', { reason: 'undo', ids: diffIds(prev, this.cur) });
    this.emitter.emit('history');
    if (s.selBefore) this.setSelection(sanitiseSelection(s.selBefore, this.scene));
    else this.settleSelection();
  }

  redo(): void {
    if (this.gesture) return;
    const s = this.hist.redo();
    if (!s) return;
    const prev = this.cur;
    this.cur = this.restore(s.after);
    this.emitter.emit('change', { reason: 'redo', ids: diffIds(prev, this.cur) });
    this.emitter.emit('history');
    if (s.selAfter) this.setSelection(sanitiseSelection(s.selAfter, this.scene));
    else this.settleSelection();
  }

  duration(): Tick {
    return sceneEnd(this.scene);
  }

  elementById(id: string): { el: EditElement; track: EditTrack; trackIndex: number } | null {
    return findElement(this.scene, id);
  }

  elementsAt(t: Tick): EditElement[] {
    return allElements(this.scene).filter((e) => e.start <= t && t < e.start + e.duration);
  }

  addMediaClip(info: MediaInfo, at: Tick, strategy?: PlacementStrategy, trackId?: string): string {
    let id = '';
    this.apply(
      'Add clip',
      (d) => {
        const r = addMediaClipOp(d, info, at, strategy, trackId);
        id = r.id;
        return r.doc;
      },
      () => [id],
    );
    return id;
  }

  addElement(el: EditElement, at: Tick, strategy?: PlacementStrategy, trackId?: string): string {
    let id = '';
    this.apply(
      'Add element',
      (d) => {
        const r = addElementOp(d, el, at, strategy, trackId);
        id = r.id;
        return r.doc;
      },
      () => [id],
    );
    return id;
  }

  moveElements(ids: string[], dt: Tick, dTrack: number): void {
    this.apply('Move', (d) => moveOp(d, ids, dt, dTrack));
  }

  trim(ids: string[], edge: 'start' | 'end', dt: Tick): void {
    this.apply('Trim', (d) => trimOp(d, ids, edge, dt));
  }

  split(ids: string[] | null, at: Tick, side: 'both' | 'left' | 'right' = 'both'): void {
    this.apply(side === 'both' ? 'Split' : side === 'left' ? 'Split and remove left' : 'Split and remove right', (d) => splitOp(d, ids, at, side));
  }

  remove(ids: string[]): void {
    this.apply('Delete', (d) => removeOp(d, ids));
  }

  duplicate(ids: string[]): string[] {
    let made: string[] = [];
    this.apply(
      'Duplicate',
      (d) => {
        const r = duplicateOp(d, ids);
        made = r.ids;
        return r.doc;
      },
      () => made,
    );
    return made;
  }

  patchElement(id: string, patch: Partial<EditElement>): void {
    this.apply('Edit clip', (d) => patchElementOp(d, id, patch));
  }

  setParam(id: string, prop: string, value: KeyValue, at?: Tick): void {
    this.apply('Edit value', (d) => setParamOp(d, id, prop, value, at));
  }

  toggleKey(id: string, prop: string, at: Tick): void {
    this.apply('Toggle keyframe', (d) => toggleKeyOp(d, id, prop, at));
  }

  moveKeys(keys: KeyRefs, dt: Tick): void {
    this.apply('Move keyframes', (d) => moveKeysOp(d, keys, dt));
  }

  removeKeys(keys: KeyRefs): void {
    this.apply('Delete keyframes', (d) => removeKeysOp(d, keys));
  }

  setKeyCurve(keys: KeyRefs, curve: Bezier4 | 'linear' | 'step'): void {
    this.apply('Keyframe curve', (d) => setKeyCurveOp(d, keys, curve));
  }

  setSpeed(id: string, speed: number, keepPitch?: boolean): void {
    this.apply('Speed', (d) => speedOp(d, id, speed, keepPitch));
  }

  extractAudio(id: string): string | null {
    let made: string | null = null;
    this.apply('Extract audio', (d) => {
      const r = extractAudioOp(d, id);
      made = r.id;
      return r.doc;
    });
    return made;
  }

  recoverState(id: string): RecoverState {
    return recoverState(this.cur, id);
  }

  recoverAudio(id: string, force = false): void {
    this.apply('Recover audio', (d) => recoverAudioOp(d, id, force));
  }

  toggleMute(ids: string[]): void {
    this.apply('Mute', (d) => toggleMuteOp(d, ids));
  }

  toggleHide(ids: string[]): void {
    this.apply('Hide', (d) => toggleHideOp(d, ids));
  }

  addEffect(id: string, type: string): void {
    this.apply('Add effect', (d) => addEffectOp(d, id, type));
  }

  patchEffect(id: string, effectId: string, patch: Partial<EffectInstance>): void {
    this.apply('Edit effect', (d) => patchEffectOp(d, id, effectId, patch));
  }

  removeEffect(id: string, effectId: string): void {
    this.apply('Remove effect', (d) => removeEffectOp(d, id, effectId));
  }

  moveEffect(id: string, from: number, to: number): void {
    this.apply('Reorder effect', (d) => moveEffectOp(d, id, from, to));
  }

  setMask(id: string, mask: Mask | null): void {
    this.apply(mask ? 'Mask' : 'Remove mask', (d) => setMaskOp(d, id, mask));
  }

  addBookmark(t: Tick): void {
    this.apply('Add bookmark', (d) => addBookmarkOp(d, t));
  }

  toggleBookmark(t: Tick): void {
    this.apply('Bookmark', (d) => toggleBookmarkOp(d, t));
  }

  patchBookmark(id: string, patch: Partial<Bookmark>): void {
    this.apply('Edit bookmark', (d) => patchBookmarkOp(d, id, patch));
  }

  moveBookmark(id: string, t: Tick): void {
    this.apply('Move bookmark', (d) => moveBookmarkOp(d, id, t));
  }

  removeBookmark(id: string): void {
    this.apply('Remove bookmark', (d) => removeBookmarkOp(d, id));
  }

  setFps(fps: Rational): void {
    this.apply('Frame rate', (d) => setFpsOp(d, fps));
  }

  setCanvas(c: Partial<CanvasSize>): void {
    this.apply('Canvas', (d) => setCanvasOp(d, c));
  }

  setBackground(b: Partial<Background>): void {
    this.apply('Background', (d) => setBackgroundOp(d, b));
  }

  setGuides(g: Partial<GuideState>): void {
    this.apply('Guides', (d) => setGuidesOp(d, g));
  }

  setView(patch: Partial<TimelineView>): void {
    const next = setViewOp(this.cur, patch);
    if (next === this.cur) return;
    this.cur = next;
    if (this.gesture) this.gesture.base = setViewOp(this.gesture.base, patch);
    this.emitter.emit('view');
  }

  addScene(name: string): string {
    let id = '';
    this.apply('Add scene', (d) => {
      const r = addSceneOp(d, name);
      id = r.id;
      return r.doc;
    });
    return id;
  }

  removeScene(id: string): void {
    this.apply('Delete scene', (d) => removeSceneOp(d, id));
  }

  switchScene(id: string): void {
    if (this.gesture) this.gesture.abort();
    const next = switchSceneOp(this.cur, id);
    if (next === this.cur) return;
    this.cur = next;
    this.setSelection(emptySelection());
    this.emitter.emit('change', { reason: 'scene', ids: [] });
  }

  copy(): void {
    const scene = this.scene;
    if (this.sel.keyframes.length && copyKeys(this.cur, this.sel.keyframes)) return;
    const chosen = allElements(scene).filter((e) => this.sel.clips.includes(e.id));
    copyClips(chosen);
  }

  get clipboard(): 'clips' | 'keys' | null {
    return clipboardKind();
  }

  paste(at: Tick): void {
    const kind = clipboardKind();
    if (kind === 'keys') {
      this.apply('Paste keyframes', (d) => pasteKeysOp(d, at, this.sel.clips));
      return;
    }
    if (kind !== 'clips') return;
    let ids: string[] = [];
    this.apply(
      'Paste',
      (d) => {
        const r = pasteClipsOp(d, at);
        ids = r.ids;
        return r.doc;
      },
      () => ids,
    );
  }

  removeMedia(mediaId: string): void {
    this.apply('Remove media', (d) => removeMediaOp(d, mediaId));
  }

  toJSON(): EditDoc {
    return this.gesture ? this.gesture.base : this.cur;
  }

  static load(raw: unknown): LoadResult {
    return normaliseEdit(raw);
  }
}
