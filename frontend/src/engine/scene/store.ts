import {
  ASPECTS, MAX_CAMERAS, MAX_FOCAL_MM, MIN_FOCAL_MM, PASTE_OFFSET, SKYBOXES, isPackSky, type PackSkyId,
  type AspectId, type ChangeReason, type ObjectKind, type SceneDoc, type SceneEditorPrefs, type SceneEnvironment, type SceneObject, type SkyboxId, type Sun, type Timeline, type Transform, type ViewPose,
} from './types';
import { cleanEditorPrefs, cleanEnvironment, cleanSun, cleanView, sceneToPlain, serializeScene } from './doc';
import { newId } from './ids';
import { cleanEnvMap } from './env-map';
import { invertAffine, pointThrough, reframe } from './matrix';
import {
  applyPatch, assignObject, changedKeys, cloneObject, newObject, normaliseColor, normaliseObject, uniqueName,
  type NewObjectOptions, type ObjectPatch,
} from './objects';
import { StoreBase } from './store-base';
import { TimelineEditor, type TimelineHost } from './store-timeline';
import { sameTimeline, cloneTimeline } from './tl-core';
import { autoKey, cleanTransform, dropKeys, hasKeys, sampleTrack, trackOf } from './timeline';
import { ancestorsOf, childrenOf, descendantsOf, isAncestor, relativeMatrix, siblingsOf, topMost, worldMatrix } from './tree';
import type { Tx } from './tx';

export interface UpdateOptions {
  label?: string;
  history?: boolean;
  reason?: ChangeReason;
  autoKeyAt?: number;
}

export interface AddOptions {
  select?: boolean | string;
  label?: string;
}

const LOCKED_OK = new Set(['locked', 'visible', 'name', 'skeleton']);

const sameVec = (a: readonly number[], b: readonly number[]): boolean => a[0] === b[0] && a[1] === b[1] && a[2] === b[2];

export class SceneStore extends StoreBase implements TimelineHost {
  readonly tl: TimelineEditor;
  private clip: SceneObject[][] | null = null;
  private multi_: string[] = [];
  private multiFor_: string | null = null;

  constructor(initial?: unknown) {
    super(initial);
    this.tl = new TimelineEditor(this);
  }

  get timeline(): Timeline {
    return this.doc_.timeline;
  }

  get firstCameraId(): string {
    return (this.doc_.objects.find((o) => o.kind === 'camera') as SceneObject).id;
  }

  get cameras(): readonly SceneObject[] {
    return this.doc_.objects.filter((o) => o.kind === 'camera');
  }

  get canPaste(): boolean {
    return this.clip !== null;
  }

  children(parent: string | null): SceneObject[] {
    return childrenOf(this.doc_.objects, parent);
  }

  descendants(id: string): SceneObject[] {
    return descendantsOf(this.doc_.objects, id);
  }

  ancestors(id: string): Readonly<SceneObject>[] {
    return ancestorsOf((i) => this.index.get(i), id);
  }

  canRemove(id: string): boolean {
    return this.index.has(id) && id !== this.firstCameraId;
  }

  canCopy(id: string): boolean {
    const o = this.index.get(id);
    return !!o && (o.kind !== 'camera' || this.cameras.length < MAX_CAMERAS);
  }

  get selection(): string[] {
    const p = this.selected_;
    if (!p) return [];
    if (this.multiFor_ !== p) return [p];
    const out = this.multi_.filter((id) => this.index.has(id));
    return out.includes(p) ? out : [p];
  }

  setSelection(ids: readonly string[], primary?: string | null): boolean {
    const list = [...new Set(ids.filter((id) => this.index.has(id)))];
    const main = primary && list.includes(primary) ? primary : (list[list.length - 1] ?? null);
    const before = this.selection.join('|');
    this.multi_ = list;
    this.multiFor_ = main;
    const moved = main !== this.selected_;
    this.selected_ = main;
    if (!moved && before === this.selection.join('|')) return false;
    this.emit('selection', main);
    return true;
  }

  toggleSelected(id: string): boolean {
    const now = this.selection;
    return now.includes(id) ? this.setSelection(now.filter((x) => x !== id)) : this.setSelection([...now, id], id);
  }

  selectAll(): boolean {
    return this.setSelection(this.doc_.objects.filter((o) => !o.parent).map((o) => o.id), this.selected_);
  }

  invertSelection(): boolean {
    const now = new Set(this.selection);
    return this.setSelection(this.doc_.objects.filter((o) => !o.parent && !now.has(o.id)).map((o) => o.id));
  }

  setEditorPrefs(next: SceneEditorPrefs): boolean {
    const clean = cleanEditorPrefs({ ...(this.doc_.editorPrefs ?? {}), ...next });
    if (JSON.stringify(clean) === JSON.stringify(this.doc_.editorPrefs ?? null)) return false;
    if (clean) this.doc_.editorPrefs = clean;
    else delete this.doc_.editorPrefs;
    return true;
  }

  names(): string[] {
    return this.doc_.objects.map((o) => o.name);
  }

  snapshot(): SceneDoc {
    return sceneToPlain(this.doc_);
  }

  serialize(pretty = false): string {
    return serializeScene(this.doc_, pretty);
  }

  create(kind: ObjectKind, opts: NewObjectOptions = {}, reason: ChangeReason = 'user'): SceneObject | null {
    const given = { ...opts, names: opts.names ?? this.names() };
    if (kind === 'camera' && !opts.transform) given.transform = { position: [...this.doc_.view.position], rotation: [...this.doc_.view.rotation], scale: [1, 1, 1] };
    const added = this.add(newObject(kind, given), reason);
    return added.length ? (this.index.get(added[0]) ?? null) : null;
  }

  add(input: SceneObject | readonly SceneObject[], reason: ChangeReason = 'user', opts: AddOptions = {}): string[] {
    const list: readonly SceneObject[] = Array.isArray(input) ? input : [input as SceneObject];
    const made: SceneObject[] = [];
    const known = new Set(this.index.keys());
    let cameras = this.cameras.length;
    for (const raw of list) {
      const o = normaliseObject(raw);
      if (!o) continue;
      if (known.has(o.id)) o.id = newId();
      if (o.kind === 'camera') {
        if (cameras >= MAX_CAMERAS) continue;
        cameras++;
        o.parent = null;
      }
      if (o.parent) {
        const p = this.index.get(o.parent) ?? made.find((m) => m.id === o.parent);
        if (!p || p.kind !== 'group') o.parent = null;
      }
      known.add(o.id);
      made.push(o);
    }
    if (!made.length) return [];
    const target = opts.select === false ? null : typeof opts.select === 'string' ? opts.select : made[made.length - 1].id;
    const label = opts.label ?? (made.length === 1 ? `Add ${made[0].name}` : `Add ${made.length} objects`);
    const previous = this.selected_;
    this.run(label, (tx) => {
      tx.touchOrder();
      tx.touchSelection();
      for (const o of made) {
        tx.touch(o.id);
        this.index.set(o.id, o);
        this.doc_.objects.push(o);
      }
      if (target && this.index.has(target)) this.selected_ = target;
    });
    for (const o of made) this.emit('added', o.id, reason);
    this.emit('order');
    if (this.selected_ !== previous) this.emit('selection', this.selected_);
    return made.map((o) => o.id);
  }

  delete(input?: string | readonly string[]): string[] {
    return this.remove(input);
  }

  remove(input?: string | readonly string[]): string[] {
    const asked = input === undefined ? this.selection : typeof input === 'string' ? [input] : input;
    const first = this.firstCameraId;
    const set = new Set<string>();
    for (const id of asked) {
      if (!this.index.has(id) || id === first) continue;
      set.add(id);
      for (const d of descendantsOf(this.doc_.objects, id)) set.add(d.id);
    }
    if (!set.size) return [];
    const ids = this.doc_.objects.filter((o) => set.has(o.id)).map((o) => o.id);
    const hadSelection = this.selected_ !== null && set.has(this.selected_);
    const hadCamera = set.has(this.doc_.activeCamera);
    const before = this.doc_.timeline;
    this.run(ids.length === 1 ? `Delete ${this.index.get(ids[0])?.name ?? 'object'}` : `Delete ${ids.length} objects`, (tx) => {
      tx.touchOrder();
      tx.touchTimeline();
      tx.touchSelection();
      tx.touchCamera();
      for (const id of ids) tx.touch(id);
      const keep = this.doc_.objects.filter((o) => !set.has(o.id));
      this.doc_.objects.splice(0, this.doc_.objects.length, ...keep);
      for (const id of ids) this.index.delete(id);
      this.doc_.timeline = dropKeys(this.doc_.timeline, set);
      if (hadSelection) this.selected_ = null;
      if (hadCamera) this.doc_.activeCamera = first;
    });
    for (let i = ids.length - 1; i >= 0; i--) this.emit('removed', ids[i], 'user');
    this.emit('order');
    if (!sameTimeline(before, this.doc_.timeline)) this.emit('timeline');
    if (hadCamera) this.emit('env', ['activeCamera']);
    if (hadSelection) this.emit('selection', null);
    return ids;
  }

  select(id: string | null): boolean {
    const next = id && this.index.has(id) ? id : null;
    const wasMany = this.selection.length > 1;
    this.multi_ = [];
    this.multiFor_ = null;
    if (next === this.selected_ && !wasMany) return false;
    this.selected_ = next;
    this.emit('selection', next);
    return true;
  }

  private candidate(id: string, patch: ObjectPatch): { obj: SceneObject; next: SceneObject; keys: (keyof SceneObject)[] } | null {
    const obj = this.index.get(id);
    if (!obj) return null;
    let use = patch;
    if (obj.locked && patch.locked !== false) use = Object.fromEntries(Object.entries(patch).filter(([k]) => LOCKED_OK.has(k)));
    const next = applyPatch(obj, use);
    if (!next) return null;
    const keys = changedKeys(obj, next);
    return keys.length ? { obj, next, keys } : null;
  }

  update(id: string, patch: ObjectPatch, opts: UpdateOptions = {}): boolean {
    const c = this.candidate(id, patch);
    if (!c) return false;
    const reason = opts.reason ?? 'user';
    let timelineChanged = false;
    if (opts.history === false) {
      this.tx?.touch(id);
      assignObject(c.obj, c.next);
      this.emit('changed', id, c.keys, reason);
      if (!this.tx) this.checkDirty();
      return true;
    }
    this.run(opts.label ?? 'Edit', (tx) => {
      tx.touch(id);
      assignObject(c.obj, c.next);
      if (opts.autoKeyAt !== undefined && c.keys.includes('transform') && hasKeys(this.doc_.timeline, id)) {
        const r = autoKey(this.doc_.timeline, id, c.next.transform, opts.autoKeyAt);
        if (r.ok) {
          tx.touchTimeline();
          this.doc_.timeline = r.timeline;
          timelineChanged = true;
        }
      }
    });
    this.emit('changed', id, c.keys, reason);
    if (timelineChanged) this.emit('timeline');
    return true;
  }

  preview(id: string, patch: ObjectPatch): boolean {
    if (!this.tx) return false;
    const c = this.candidate(id, patch);
    if (!c) return false;
    this.tx.touch(id);
    assignObject(c.obj, c.next);
    this.emit('changed', id, c.keys, 'user');
    return true;
  }

  autoKey(objectId: string, time: number): boolean {
    return this.tl.autoKey(objectId, time).ok;
  }

  autoKeyMany(ids: readonly string[], time: number): boolean {
    let next = this.doc_.timeline;
    for (const id of ids) {
      const o = this.index.get(id);
      if (!o || !hasKeys(next, id)) continue;
      const r = autoKey(next, id, cleanTransform(o.transform), time);
      if (r.ok) next = r.timeline;
    }
    return this.commitTimeline('Update keyframe', next);
  }

  setTransform(id: string, transform: Partial<Transform>, opts: UpdateOptions = {}): boolean {
    return this.update(id, { transform }, { label: 'Transform', ...opts });
  }

  rename(id: string, name: string): boolean {
    return name.trim() !== '' && this.update(id, { name }, { label: 'Rename' });
  }

  setColor(id: string, color: string): boolean {
    const clean = normaliseColor(color, '');
    return clean !== '' && this.update(id, { color: clean }, { label: 'Change colour' });
  }

  setLocked(id: string, locked: boolean): boolean {
    return this.update(id, { locked }, { label: locked ? 'Lock' : 'Unlock' });
  }

  setVisible(id: string, visible: boolean): boolean {
    return this.update(id, { visible }, { label: visible ? 'Show' : 'Hide' });
  }

  setFocal(id: string, mm: number): boolean {
    if (this.index.get(id)?.kind !== 'camera' || !Number.isFinite(mm)) return false;
    return this.update(id, { camera: { focal: Math.min(MAX_FOCAL_MM, Math.max(MIN_FOCAL_MM, mm)) } }, { label: 'Change focal length' });
  }

  setSkeleton(id: string, on: boolean): boolean {
    return this.index.get(id)?.kind === 'model' && this.update(id, { skeleton: on }, { history: false });
  }

  setPose(id: string, pose: SceneObject['pose']): boolean {
    return this.index.get(id)?.kind === 'model' && this.update(id, { pose }, { history: false });
  }

  setAspect(aspect: AspectId): boolean {
    if (!ASPECTS.includes(aspect) || aspect === this.doc_.aspect) return false;
    this.doc_.aspect = aspect;
    this.emit('env', ['aspect']);
    this.checkDirty();
    return true;
  }

  setSkybox(skybox: SkyboxId | PackSkyId): boolean {
    if (!(SKYBOXES.includes(skybox as SkyboxId) || isPackSky(skybox)) || skybox === this.doc_.skybox) return false;
    this.doc_.skybox = skybox;
    this.emit('env', ['skybox']);
    this.checkDirty();
    return true;
  }

  setSun(patch: Partial<Sun>): boolean {
    const next = cleanSun({ ...this.doc_.sun, ...patch });
    if (JSON.stringify(next) === JSON.stringify(this.doc_.sun)) return false;
    this.doc_.sun = next;
    this.emit('env', ['sun']);
    this.checkDirty();
    return true;
  }

  setEnvironment(next: SceneEnvironment | null): boolean {
    const clean = cleanEnvironment(next);
    if (JSON.stringify(clean) === JSON.stringify(this.doc_.environment)) return false;
    this.doc_.environment = clean;
    this.emit('env', ['environment']);
    this.checkDirty();
    return true;
  }

  setEnvMap(next: unknown): boolean {
    const clean = cleanEnvMap(next);
    if (JSON.stringify(clean) === JSON.stringify(this.doc_.envMap ?? null)) return false;
    if (clean) this.doc_.envMap = clean;
    else delete this.doc_.envMap;
    this.emit('env', ['envMap']);
    this.checkDirty();
    return true;
  }

  setView(pose: ViewPose): void {
    this.doc_.view = cleanView(pose);
    this.emit('env', ['view']);
  }

  setActiveCamera(id: string): boolean {
    if (this.index.get(id)?.kind !== 'camera' || id === this.doc_.activeCamera) return false;
    this.doc_.activeCamera = id;
    this.emit('env', ['activeCamera']);
    this.checkDirty();
    return true;
  }

  setPrompt(text: string): boolean {
    const next = text.slice(0, 4000);
    if (next === this.doc_.prompt) return false;
    this.doc_.prompt = next;
    this.emit('env', ['prompt']);
    this.checkDirty();
    return true;
  }

  private moveUnder(tx: Tx, id: string, parentId: string | null): boolean {
    const o = this.index.get(id);
    if (!o) return false;
    const rel = relativeMatrix((i) => this.index.get(i), o.parent, parentId);
    if (!rel) return false;
    tx.touch(id);
    o.transform = cleanTransform(reframe(rel, o.transform));
    if (trackOf(this.doc_.timeline, id)) {
      tx.touchTimeline();
      const next = cloneTimeline(this.doc_.timeline);
      const track = trackOf(next, id);
      if (track) for (const k of track.keys) k.transform = cleanTransform(reframe(rel, k.transform));
      this.doc_.timeline = next;
    }
    o.parent = parentId;
    return true;
  }

  private moveBefore(id: string, beforeId: string | null): void {
    const list = this.doc_.objects;
    const at = list.findIndex((o) => o.id === id);
    if (at < 0) return;
    const [item] = list.splice(at, 1);
    const to = beforeId ? list.findIndex((o) => o.id === beforeId) : -1;
    if (to < 0) list.push(item);
    else list.splice(to, 0, item);
  }

  private settle(before: Map<string, SceneObject>, timelineBefore: Timeline, reason: ChangeReason = 'user'): void {
    for (const [id, was] of before) {
      const live = this.index.get(id);
      if (!live) continue;
      const keys = changedKeys(was, live);
      if (keys.length) this.emit('changed', id, keys, reason);
    }
    this.emit('order');
    if (!sameTimeline(timelineBefore, this.doc_.timeline)) this.emit('timeline');
  }

  private capture(ids: Iterable<string>): Map<string, SceneObject> {
    const out = new Map<string, SceneObject>();
    for (const id of ids) {
      const o = this.index.get(id);
      if (o) out.set(id, cloneObject(o));
    }
    return out;
  }

  reparent(id: string, parentId: string | null, beforeId: string | null = null): boolean {
    const o = this.index.get(id);
    if (!o || o.kind === 'camera') return false;
    if (parentId !== null) {
      const p = this.index.get(parentId);
      if (!p || p.kind !== 'group' || parentId === id || isAncestor((i) => this.index.get(i), id, parentId)) return false;
    }
    if (beforeId !== null) {
      const b = this.index.get(beforeId);
      if (!b || b.parent !== parentId || beforeId === id) return false;
    }
    if (o.parent === parentId && beforeId === null) return false;
    const before = this.capture([id]);
    const timelineBefore = this.doc_.timeline;
    let ok = true;
    this.run(parentId ? 'Move into group' : 'Move out of group', (tx) => {
      tx.touchOrder();
      if (o.parent !== parentId) ok = this.moveUnder(tx, id, parentId);
      if (ok) this.moveBefore(id, beforeId);
    });
    if (!ok) return false;
    this.settle(before, timelineBefore);
    return true;
  }

  reorder(id: string, beforeId: string | null): boolean {
    const o = this.index.get(id);
    if (!o || beforeId === id) return false;
    if (beforeId !== null && this.index.get(beforeId)?.parent !== o.parent) return false;
    const was = this.doc_.objects.map((x) => x.id);
    this.run('Reorder', (tx) => {
      tx.touchOrder();
      this.moveBefore(id, beforeId);
    });
    if (was.join('|') === this.doc_.objects.map((x) => x.id).join('|')) return false;
    this.emit('order');
    return true;
  }

  nudgeOrder(id: string, direction: -1 | 1): boolean {
    const sibs = siblingsOf(this.doc_.objects, id);
    const at = sibs.findIndex((s) => s.id === id);
    if (at < 0) return false;
    if (direction < 0) return at > 0 && this.reorder(id, sibs[at - 1].id);
    if (at >= sibs.length - 1) return false;
    return this.reorder(id, sibs[at + 2] ? sibs[at + 2].id : null);
  }

  group(ids?: readonly string[]): string | null {
    const want = ids ?? this.selection;
    const usable = topMost(this.doc_.objects, want.filter((id) => (this.index.get(id)?.kind ?? 'camera') !== 'camera'));
    const members = this.doc_.objects.filter((o) => usable.includes(o.id));
    if (!members.length) return null;
    const parent = members.every((m) => m.parent === members[0].parent) ? members[0].parent : null;
    const lookup = (i: string): Readonly<SceneObject> | undefined => this.index.get(i);
    const inverse = invertAffine(worldMatrix(lookup, parent));
    if (!inverse) return null;
    const sum: [number, number, number] = [0, 0, 0];
    for (const m of members) {
      const w = worldMatrix(lookup, m.id);
      sum[0] += w[12];
      sum[1] += w[13];
      sum[2] += w[14];
    }
    const center = pointThrough(inverse, [sum[0] / members.length, sum[1] / members.length, sum[2] / members.length]);
    const made = newObject('group', { parent, transform: { position: center }, names: this.names() });
    const before = this.capture(members.map((m) => m.id));
    const timelineBefore = this.doc_.timeline;
    const firstAt = this.doc_.objects.findIndex((o) => o.id === members[0].id);
    const previous = this.selected_;
    this.run('Group', (tx) => {
      tx.touchOrder();
      tx.touchSelection();
      tx.touch(made.id);
      this.index.set(made.id, made);
      this.doc_.objects.splice(firstAt, 0, made);
      for (const m of members) this.moveUnder(tx, m.id, made.id);
      this.selected_ = made.id;
    });
    this.emit('added', made.id, 'user');
    this.settle(before, timelineBefore);
    if (previous !== made.id) this.emit('selection', made.id);
    return made.id;
  }

  ungroup(id?: string): string[] | null {
    const gid = id ?? this.selected_;
    const g = gid ? this.index.get(gid) : undefined;
    if (!g || g.kind !== 'group') return null;
    const kids = this.doc_.objects.filter((o) => o.parent === g.id);
    const before = this.capture(kids.map((k) => k.id));
    const timelineBefore = this.doc_.timeline;
    const hadSelection = this.selected_ === g.id;
    this.run('Ungroup', (tx) => {
      tx.touchOrder();
      tx.touchSelection();
      tx.touchTimeline();
      tx.touch(g.id);
      for (const k of kids) this.moveUnder(tx, k.id, g.parent);
      this.index.delete(g.id);
      const keep = this.doc_.objects.filter((o) => o.id !== g.id);
      this.doc_.objects.splice(0, this.doc_.objects.length, ...keep);
      this.doc_.timeline = dropKeys(this.doc_.timeline, new Set([g.id]));
      if (hadSelection) this.selected_ = kids.length ? kids[0].id : null;
    });
    this.emit('removed', g.id, 'user');
    this.settle(before, timelineBefore);
    if (hadSelection) this.emit('selection', this.selected_);
    return kids.map((k) => k.id);
  }

  private subtree(id: string): SceneObject[] {
    const root = this.index.get(id) as SceneObject;
    return [cloneObject(root), ...descendantsOf(this.doc_.objects, id).map((o) => cloneObject(o))];
  }

  private copyRoots(id?: string): string[] {
    const asked = id ? [id] : this.selection;
    return topMost(this.doc_.objects, asked.filter((x) => this.index.has(x)));
  }

  copy(id?: string): boolean {
    const roots = this.copyRoots(id).filter((r) => this.canCopy(r) || this.index.get(r)?.kind === 'camera');
    if (!roots.length) return false;
    this.clip = roots.map((r) => this.subtree(r));
    return true;
  }

  paste(): string | null {
    if (!this.clip) return null;
    const root = this.insertCopy(this.clip, 'Paste');
    if (root) {
      for (const tree of this.clip) {
        const p = tree[0].transform.position;
        tree[0].transform.position = [p[0] + PASTE_OFFSET[0], p[1] + PASTE_OFFSET[1], p[2] + PASTE_OFFSET[2]];
      }
    }
    return root;
  }

  duplicate(id?: string): string | null {
    const roots = this.copyRoots(id).filter((r) => this.canCopy(r));
    if (!roots.length) return null;
    return this.insertCopy(roots.map((r) => this.subtree(r)), 'Duplicate');
  }

  private insertCopy(trees: readonly (readonly SceneObject[])[], verb: string): string | null {
    let room = MAX_CAMERAS - this.cameras.length;
    const taken = new Set(this.names());
    const copies: SceneObject[] = [];
    const roots: string[] = [];
    for (const src of trees) {
      const root = src[0];
      if (root.kind === 'camera') {
        if (room <= 0) continue;
        room--;
      }
      const ids = new Map(src.map((o) => [o.id, newId()]));
      src.forEach((o, i) => {
        const c = cloneObject(o);
        c.id = ids.get(o.id) as string;
        c.name = uniqueName(o.name, taken);
        taken.add(c.name);
        if (i === 0) {
          c.parent = root.parent && this.index.get(root.parent)?.kind === 'group' ? root.parent : null;
          c.transform.position = [o.transform.position[0] + PASTE_OFFSET[0], o.transform.position[1] + PASTE_OFFSET[1], o.transform.position[2] + PASTE_OFFSET[2]];
          roots.push(c.id);
        } else c.parent = (o.parent && ids.get(o.parent)) || null;
        copies.push(c);
      });
    }
    if (!copies.length) return null;
    const label = roots.length === 1 ? `${verb} ${copies[0].name}` : `${verb} ${roots.length} objects`;
    const added = this.add(copies, 'paste', { select: roots[0], label });
    if (!added.length) return null;
    if (roots.length > 1) this.setSelection(roots, roots[0]);
    return added[0];
  }

  applyTimeline(time: number): string[] {
    const moved: string[] = [];
    for (const track of this.doc_.timeline.tracks) {
      const o = this.index.get(track.objectId);
      const s = o ? sampleTrack(track, time) : null;
      if (!o || !s) continue;
      if (o.kind === 'camera') s.scale = [1, 1, 1];
      const t = o.transform;
      if (sameVec(t.position, s.position) && sameVec(t.rotation, s.rotation) && sameVec(t.scale, s.scale)) continue;
      o.transform = s;
      moved.push(o.id);
    }
    for (const id of moved) this.emit('changed', id, ['transform'], 'timeline');
    return moved;
  }

  commitTimeline(label: string, next: Timeline): boolean {
    if (sameTimeline(this.doc_.timeline, next)) return false;
    this.run(label, (tx) => {
      tx.touchTimeline();
      this.doc_.timeline = next;
    });
    this.emit('timeline');
    return true;
  }

  saveBaseline(): boolean {
    if (!this.tl.modified) return false;
    this.run('Save timeline', (tx) => {
      tx.touchBaseline();
      this.baseline_ = cloneTimeline(this.doc_.timeline);
    });
    this.emit('timeline');
    return true;
  }

  restoreBaseline(): boolean {
    if (!this.tl.modified) return false;
    this.run('Cancel timeline edits', (tx) => {
      tx.touchTimeline();
      this.doc_.timeline = cloneTimeline(this.baseline_);
    });
    this.emit('timeline');
    return true;
  }
}
