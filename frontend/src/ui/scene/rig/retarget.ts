import * as THREE from 'three';
import type { Quat, Vec3 } from '../../../engine/scene/types';
import type { SkinnedInfo } from '../contract';
import { BONES, REST } from '../kit/rig';

const ALIGNED = /^(Left|Right)(Arm|ForeArm|UpLeg|Leg)$/;
const FOLLOWS = /^(Left|Right)Hand/;
const NEXT: Readonly<Record<string, string>> = { Arm: 'ForeArm', ForeArm: 'Hand', UpLeg: 'Leg', Leg: 'Foot' };
const KIT_HIPS_Y = REST.Hips[1];
const MOVED = 1e-6;

export interface KitFrame {
  bones: Readonly<Record<string, readonly number[] | undefined>>;
  hips?: readonly number[] | null;
}

interface Slot {
  bone: THREE.Bone;
  kit: string | null;
  parent: number;
  outer: THREE.Quaternion;
  local: THREE.Quaternion;
  aligned: THREE.Quaternion;
  world: THREE.Quaternion;
}

export class KitRetarget {
  private readonly slots: Slot[] = [];
  private readonly hipsOuter = new THREE.Matrix4();
  private readonly hipsRest = new THREE.Vector3();
  private readonly ratio: number;
  readonly hips: THREE.Bone;

  constructor(info: SkinnedInfo) {
    const rig = info.rig;
    const hips = rig?.bones.get('Hips');
    if (!rig || !hips) throw new Error('This skeleton has no bone table.');
    this.hips = hips;
    const bind = bindWorlds(info);
    const kitOf = new Map(Array.from(rig.bones, ([kit, bone]) => [bone, kit]));
    const at = (kit: string): THREE.Vector3 | null => {
      const bone = rig.bones.get(kit);
      const m = bone ? bind.get(bone) : undefined;
      return m ? new THREE.Vector3().setFromMatrixPosition(m) : null;
    };
    const align = new Map<string, THREE.Quaternion>();
    for (const def of BONES) {
      const q = new THREE.Quaternion();
      if (ALIGNED.test(def.name)) {
        const side = def.name.startsWith('Left') ? 'Left' : 'Right';
        const next = `${side}${NEXT[def.name.slice(side.length)]}`;
        const from = at(def.name);
        const to = at(next);
        if (from && to) {
          const want = new THREE.Vector3(...REST[next]).sub(new THREE.Vector3(...REST[def.name])).normalize();
          q.setFromUnitVectors(to.sub(from).normalize(), want);
        }
      } else if (FOLLOWS.test(def.name)) {
        const forearm = align.get(`${def.name.startsWith('Left') ? 'Left' : 'Right'}ForeArm`);
        if (forearm) q.copy(forearm);
      }
      align.set(def.name, q);
    }
    const index = new Map<THREE.Object3D, number>();
    const ordered = [...info.bones].sort((a, b) => depth(a) - depth(b));
    const outerWorld = new THREE.Matrix4();
    for (const bone of ordered) {
      const world = bind.get(bone) ?? new THREE.Matrix4();
      const parent = bone.parent ? (index.get(bone.parent) ?? -1) : -1;
      const parentWorld = parent >= 0 ? (bind.get(this.slots[parent].bone) as THREE.Matrix4) : relativeTo(info.root, bone.parent, outerWorld);
      const local = rotationOf(new THREE.Matrix4().copy(parentWorld).invert().multiply(world));
      const kit = kitOf.get(bone) ?? null;
      const aligned = rotationOf(world);
      if (kit) aligned.premultiply(align.get(kit) ?? new THREE.Quaternion());
      if (bone === hips) {
        this.hipsOuter.copy(parentWorld).invert();
        this.hipsRest.setFromMatrixPosition(world);
      }
      index.set(bone, this.slots.length);
      this.slots.push({ bone, kit, parent, outer: rotationOf(parentWorld), local, aligned, world: new THREE.Quaternion() });
    }
    const low = ['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot'].map(at).reduce((y, p) => (p ? Math.min(y, p.y) : y), 0);
    this.ratio = Math.max(1e-6, this.hipsRest.y - Math.min(0, low)) / KIT_HIPS_Y;
  }

  solve(frame: KitFrame): { bones: Record<string, Quat>; hips: Vec3 } {
    const turned = new Map<string, THREE.Quaternion>();
    for (const def of BONES) {
      const q = frame.bones[def.name];
      const own = q ? new THREE.Quaternion(q[0], q[1], q[2], q[3]).normalize() : new THREE.Quaternion();
      const parent = def.parent ? turned.get(def.parent) : undefined;
      turned.set(def.name, parent ? own.premultiply(parent) : own);
    }
    const bones: Record<string, Quat> = {};
    const local = new THREE.Quaternion();
    for (const s of this.slots) {
      const above = s.parent >= 0 ? this.slots[s.parent].world : s.outer;
      const g = s.kit ? turned.get(s.kit) : undefined;
      if (g) s.world.multiplyQuaternions(g, s.aligned);
      else s.world.multiplyQuaternions(above, s.local);
      if (!g) continue;
      local.copy(above).invert().multiply(s.world).normalize();
      bones[s.bone.name] = [local.x, local.y, local.z, local.w];
    }
    const h = frame.hips ?? REST.Hips;
    const at = new THREE.Vector3(h[0] - REST.Hips[0], h[1] - REST.Hips[1], h[2] - REST.Hips[2]).multiplyScalar(this.ratio).add(this.hipsRest).applyMatrix4(this.hipsOuter);
    return { bones, hips: [at.x, at.y, at.z] };
  }
}

function depth(bone: THREE.Object3D): number {
  let n = 0;
  for (let p = bone.parent; p; p = p.parent) n++;
  return n;
}

function rotationOf(m: THREE.Matrix4): THREE.Quaternion {
  const q = new THREE.Quaternion();
  m.decompose(new THREE.Vector3(), q, new THREE.Vector3());
  return q;
}

function relativeTo(root: THREE.Object3D, node: THREE.Object3D | null, out: THREE.Matrix4): THREE.Matrix4 {
  out.identity();
  for (let p = node; p && p !== root; p = p.parent) {
    p.updateMatrix();
    out.premultiply(p.matrix);
  }
  return out;
}

function bindWorlds(info: SkinnedInfo): Map<THREE.Bone, THREE.Matrix4> {
  const out = new Map<THREE.Bone, THREE.Matrix4>();
  info.root.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.skeleton) return;
    mesh.skeleton.bones.forEach((bone, i) => {
      if (!out.has(bone)) out.set(bone, new THREE.Matrix4().copy(mesh.skeleton.boneInverses[i]).invert());
    });
  });
  return out;
}

const made = new WeakMap<SkinnedInfo, KitRetarget>();

export function retargetFor(info: SkinnedInfo): KitRetarget | null {
  if (!info.rig) return null;
  let got = made.get(info);
  if (!got) {
    got = new KitRetarget(info);
    made.set(info, got);
  }
  return got;
}

export function kitClipFor(raw: THREE.AnimationClip, info: SkinnedInfo): THREE.AnimationClip | null {
  const fit = retargetFor(info);
  if (!fit) return null;
  const turns = new Map<string, THREE.Interpolant>();
  let hips: THREE.Interpolant | null = null;
  let times: Float32Array | null = null;
  for (const track of raw.tracks) {
    const cut = track.name.lastIndexOf('.');
    const node = track.name.slice(0, cut);
    const property = track.name.slice(cut + 1);
    if (property === 'quaternion') turns.set(node, new THREE.QuaternionLinearInterpolant(track.times, track.values, 4));
    else if (property === 'position' && node === 'Hips') hips = new THREE.LinearInterpolant(track.times, track.values, 3);
    else continue;
    if (!times || track.times.length > times.length) times = track.times as Float32Array;
  }
  if (!times || !times.length) return null;
  const count = times.length;
  const rows = new Map<string, Float32Array>();
  const place = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const bones: Record<string, readonly number[]> = {};
    for (const [node, it] of turns) bones[node] = Array.from(it.evaluate(times[i]) as ArrayLike<number>).slice(0, 4);
    const at = hips ? Array.from(hips.evaluate(times[i]) as ArrayLike<number>).slice(0, 3) : null;
    const out = fit.solve({ bones, hips: at });
    for (const [name, q] of Object.entries(out.bones)) {
      let row = rows.get(name);
      if (!row) {
        row = new Float32Array(count * 4);
        rows.set(name, row);
      }
      if (i > 0) {
        const b = (i - 1) * 4;
        if (row[b] * q[0] + row[b + 1] * q[1] + row[b + 2] * q[2] + row[b + 3] * q[3] < 0) for (let k = 0; k < 4; k++) q[k] = -q[k];
      }
      row.set(q, i * 4);
    }
    place.set(out.hips, i * 3);
  }
  const tracks: THREE.KeyframeTrack[] = [];
  for (const [name, row] of rows) {
    const held = still(row, 4);
    tracks.push(new THREE.QuaternionKeyframeTrack(`${name}.quaternion`, held ? [0] : times, held ? row.slice(0, 4) : row));
  }
  tracks.push(new THREE.VectorKeyframeTrack(`${fit.hips.name}.position`, times, place));
  const clip = new THREE.AnimationClip(raw.name, raw.duration, tracks);
  clip.userData = { ...raw.userData };
  return clip;
}

function still(row: Float32Array, size: number): boolean {
  for (let i = size; i < row.length; i++) if (Math.abs(row[i] - row[i % size]) > MOVED) return false;
  return true;
}
