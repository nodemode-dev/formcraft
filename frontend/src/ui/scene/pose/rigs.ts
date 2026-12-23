import * as THREE from 'three';
import { Emitter } from '../../../engine/emitter';
import { boneKey } from '../../../engine/scene/bones';
import type { Pose, Quat, Vec3 } from '../../../engine/scene/types';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { BONES, REST } from '../kit/rig';
import { retargetFor } from '../rig/retarget';
import type { OptionalBuilt } from '../view';
import { fromSaved, type SavedPose } from './saved';

export type RigKind = 'humanoid' | 'custom';

export interface RigInfo {
  id: string;
  built: OptionalBuilt;
  root: THREE.Object3D;
  bones: readonly THREE.Bone[];
  byName: ReadonlyMap<string, THREE.Bone>;
  byKey: ReadonlyMap<string, THREE.Bone>;
  hips: THREE.Bone | null;
  anchor: THREE.Bone | null;
  kind: RigKind;
  restQuats: readonly THREE.Quaternion[];
  restAnchor: THREE.Vector3 | null;
}

export type Capture = { ok: true; pose: Pose | null } | { ok: false; reason: 'no-hips' };

type RigEvents = {
  rig: [id: string, rig: RigInfo | null];
  gone: [id: string];
  reset: [];
};

const HIPS_KEYS: ReadonlySet<string> = new Set(['hips', 'hip', 'pelvis']);
const REST_ANGLE = 1e-4;
const REST_SHIFT = 1e-5;
const DIGITS = 1e6;

const round = (v: number): number => Math.round(v * DIGITS) / DIGITS;

function findHips(bones: readonly THREE.Bone[]): THREE.Bone | null {
  const exact = bones.find((b) => HIPS_KEYS.has(boneKey(b.name)));
  if (exact) return exact;
  return bones.find((b) => /hips|pelvis/.test(boneKey(b.name))) ?? null;
}

function findRoot(bones: readonly THREE.Bone[]): THREE.Bone | null {
  return bones.find((b) => !(b.parent as THREE.Bone | null)?.isBone) ?? null;
}

export function makeRig(id: string, built: OptionalBuilt): RigInfo | null {
  const skinned = built.skinned;
  if (!skinned || skinned.bones.length === 0) return null;
  const bones = skinned.bones;
  const byName = new Map<string, THREE.Bone>();
  const byKey = new Map<string, THREE.Bone>();
  for (const b of bones) {
    if (!byName.has(b.name)) byName.set(b.name, b);
    const key = boneKey(b.name);
    if (!byKey.has(key)) byKey.set(key, b);
  }
  const hips = skinned.rig?.bones.get('Hips') ?? findHips(bones);
  const anchor = hips ?? findRoot(bones);
  return {
    id,
    built,
    root: skinned.root,
    bones,
    byName,
    byKey,
    hips,
    anchor,
    kind: skinned.humanoid ? 'humanoid' : 'custom',
    restQuats: bones.map((b) => b.quaternion.clone()),
    restAnchor: anchor ? anchor.position.clone() : null,
  };
}

export function anchorUnit(rig: RigInfo): number {
  const a = rig.restAnchor;
  if (!a) return 1;
  const h = Math.abs(a.y);
  if (h > 1e-6) return h;
  const len = a.length();
  return len > 1e-6 ? len : 1;
}

export function resetRig(rig: RigInfo): void {
  rig.bones.forEach((b, i) => b.quaternion.copy(rig.restQuats[i]));
  if (rig.anchor && rig.restAnchor) rig.anchor.position.copy(rig.restAnchor);
}

export function applyPoseTo(rig: RigInfo, pose: Pose | null): number {
  resetRig(rig);
  if (!pose) return 0;
  let count = 0;
  for (const [name, q] of Object.entries(pose.bones)) {
    const bone = rig.byName.get(name) ?? rig.byKey.get(boneKey(name));
    if (!bone) continue;
    bone.quaternion.set(q[0], q[1], q[2], q[3]).normalize();
    count++;
  }
  if (pose.hips && rig.anchor) rig.anchor.position.set(pose.hips[0], pose.hips[1], pose.hips[2]);
  rig.root.updateMatrixWorld(true);
  return count;
}

export function capturePoseOf(rig: RigInfo, isCharacter: boolean): Capture {
  const anchor = isCharacter ? rig.hips : rig.anchor;
  if (!anchor) return { ok: false, reason: 'no-hips' };
  const bones: Record<string, Quat> = {};
  let moved = 0;
  rig.bones.forEach((b, i) => {
    const q = b.quaternion;
    const dot = Math.min(1, Math.abs(q.dot(rig.restQuats[i])));
    if (2 * Math.acos(dot) <= REST_ANGLE) return;
    bones[b.name] = [round(q.x), round(q.y), round(q.z), round(q.w)];
    moved++;
  });
  const rest = rig.restAnchor;
  const shifted = !!rest && anchor === rig.anchor && anchor.position.distanceTo(rest) > REST_SHIFT * Math.max(1, anchorUnit(rig));
  if (moved === 0 && !shifted) return { ok: true, pose: null };
  const p = anchor.position;
  const hips: Vec3 = [round(p.x), round(p.y), round(p.z)];
  return { ok: true, pose: { rig: rig.built.skinned?.rig?.id ?? rig.kind, bones, hips } };
}

const KIT_HIPS = REST.Hips[1];

export function kitPoseFor(rig: RigInfo, bones: Pose['bones'], hips: Vec3 | null): Pose {
  const fit = rig.built.skinned ? retargetFor(rig.built.skinned) : null;
  if (fit) return { rig: rig.built.skinned?.rig?.id ?? rig.kind, ...fit.solve({ bones, hips }) };
  const k = anchorUnit(rig) / KIT_HIPS;
  return { rig: 'humanoid', bones, ...(hips ? { hips: [hips[0] * k, hips[1] * k, hips[2] * k] as Vec3 } : {}) };
}

export function savedPoseFor(rig: RigInfo, saved: Pick<SavedPose, 'rig' | 'bones' | 'hips'>): Pose | null {
  const own = rig.built.skinned?.rig?.id ?? null;
  const native = Object.keys(saved.bones).some((k) => rig.byKey.has(boneKey(k)));
  const kitKeys = new Map(BONES.map((b) => [boneKey(b.name), b.name]));
  const fromKit = saved.rig === 'humanoid' && Object.keys(saved.bones).every((k) => kitKeys.has(boneKey(k)));
  if (own && fromKit) {
    const bones = Object.fromEntries(Object.entries(saved.bones).map(([k, q]) => [kitKeys.get(boneKey(k)) as string, q]));
    return kitPoseFor(rig, bones, saved.hips ? [saved.hips[0] * KIT_HIPS, saved.hips[1] * KIT_HIPS, saved.hips[2] * KIT_HIPS] : null);
  }
  if (!native || (saved.rig === 'humanoid' && rig.kind !== 'humanoid') || (saved.rig.startsWith('form3d-') && saved.rig !== own)) return null;
  return fromSaved(saved, anchorUnit(rig));
}

export class Rigs {
  readonly events = new Emitter<RigEvents>();
  private readonly map = new Map<string, RigInfo>();
  private readonly warned = new Set<string>();
  private writing = 0;
  private readonly offs: Array<() => void> = [];

  constructor(private readonly ctx: SceneContext) {
    const { store, view } = ctx;
    this.offs.push(
      view.events.on('built', (id, built) => this.adopt(id, built)),
      view.events.on('gone', (id) => this.drop(id)),
      store.on('reset', () => this.clear()),
      store.on('changed', (id, keys) => {
        if (keys.includes('pose') && this.writing === 0) this.restore(id);
      }),
    );
    for (const o of store.objects) {
      const built = view.builtFor(o.id);
      if (built) this.adopt(o.id, built);
    }
  }

  get(id: string): RigInfo | null {
    const rig = this.map.get(id);
    if (!rig) return null;
    return this.ctx.view.builtFor(id) === rig.built ? rig : null;
  }

  private adopt(id: string, built: OptionalBuilt): void {
    const { editor, store } = this.ctx;
    if (editor.poseTarget === id) editor.setPoseTarget(null);
    const rig = makeRig(id, built);
    this.warned.delete(id);
    if (rig) this.map.set(id, rig);
    else this.map.delete(id);
    editor.setRigged(id, rig !== null);
    const pose = store.object(id)?.pose ?? null;
    if (rig && pose) {
      applyPoseTo(rig, pose);
      this.ctx.view.requestRender();
    }
    this.events.emit('rig', id, rig);
  }

  private drop(id: string): void {
    this.map.delete(id);
    this.warned.delete(id);
    this.events.emit('gone', id);
  }

  private clear(): void {
    this.map.clear();
    this.warned.clear();
    this.events.emit('reset');
  }

  private restore(id: string): void {
    const rig = this.get(id);
    if (!rig) return;
    applyPoseTo(rig, this.ctx.store.object(id)?.pose ?? null);
    this.ctx.view.requestRender();
  }

  write(id: string, pose: Pose | null): boolean {
    this.writing++;
    try {
      return this.ctx.store.setPose(id, pose);
    } finally {
      this.writing--;
    }
  }

  save(id: string): boolean {
    const rig = this.get(id);
    const obj = this.ctx.store.object(id);
    if (!rig || !obj) return false;
    const result = capturePoseOf(rig, obj.role === 'character');
    if (!result.ok) {
      this.complain(id);
      return false;
    }
    this.write(id, result.pose);
    return true;
  }

  apply(id: string, pose: Pose | null): boolean {
    const rig = this.get(id);
    if (!rig) return false;
    this.ctx.view.keepInSight(id, () => applyPoseTo(rig, pose));
    this.ctx.view.requestRender();
    return this.save(id);
  }

  reset(id: string): boolean {
    const rig = this.get(id);
    if (!rig) return false;
    resetRig(rig);
    rig.root.updateMatrixWorld(true);
    this.write(id, null);
    this.ctx.view.requestRender();
    return true;
  }

  private complain(id: string): void {
    if (this.warned.has(id)) return;
    this.warned.add(id);
    console.error('[pose] no hips bone found on', id, 'so its pose was not saved');
    this.ctx.toast(t('This model has no hips bone, so its pose cannot be saved.'), 'warning', { key: `pose-hips:${id}` });
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs.length = 0;
  }
}
