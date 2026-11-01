import * as THREE from 'three';
import { DEG, type Quat4, type V3 } from './util';

export interface BoneDef {
  name: string;
  parent: string | null;
  offset: V3;
}

export const HUMANOID_RIG = 'humanoid';

const BODY_CORE: BoneDef[] = [
  { name: 'Hips', parent: null, offset: [0, 0.95, 0] },
  { name: 'Spine', parent: 'Hips', offset: [0, 0.09, 0] },
  { name: 'Spine1', parent: 'Spine', offset: [0, 0.12, 0] },
  { name: 'Spine2', parent: 'Spine1', offset: [0, 0.12, 0] },
  { name: 'Neck', parent: 'Spine2', offset: [0, 0.19, 0.005] },
  { name: 'Head', parent: 'Neck', offset: [0, 0.09, 0] },
];

const FINGER_LAYOUT: { name: string; base: V3; next: V3; tip: V3 }[] = [
  { name: 'Thumb', base: [0.03, -0.006, 0.03], next: [0.026, 0, 0.026], tip: [0.02, 0, 0.02] },
  { name: 'Index', base: [0.082, -0.002, 0.026], next: [0.038, 0, 0], tip: [0.03, 0, 0] },
  { name: 'Middle', base: [0.086, -0.002, 0.008], next: [0.042, 0, 0], tip: [0.032, 0, 0] },
  { name: 'Ring', base: [0.082, -0.002, -0.01], next: [0.038, 0, 0], tip: [0.03, 0, 0] },
  { name: 'Pinky', base: [0.074, -0.002, -0.027], next: [0.03, 0, 0], tip: [0.025, 0, 0] },
];

export const FINGER_NAMES = FINGER_LAYOUT.map((f) => f.name);

function sideBones(side: 'Left' | 'Right'): BoneDef[] {
  const sx = side === 'Left' ? 1 : -1;
  const m = (v: V3): V3 => [v[0] * sx, v[1], v[2]];
  const out: BoneDef[] = [
    { name: `${side}Shoulder`, parent: 'Spine2', offset: m([0.035, 0.155, 0]) },
    { name: `${side}Arm`, parent: `${side}Shoulder`, offset: m([0.125, 0, 0]) },
    { name: `${side}ForeArm`, parent: `${side}Arm`, offset: m([0.285, 0, 0]) },
    { name: `${side}Hand`, parent: `${side}ForeArm`, offset: m([0.255, 0, 0]) },
  ];
  for (const f of FINGER_LAYOUT) {
    out.push({ name: `${side}Hand${f.name}1`, parent: `${side}Hand`, offset: m(f.base) });
    out.push({ name: `${side}Hand${f.name}2`, parent: `${side}Hand${f.name}1`, offset: m(f.next) });
  }
  out.push(
    { name: `${side}UpLeg`, parent: 'Hips', offset: m([0.088, -0.045, 0]) },
    { name: `${side}Leg`, parent: `${side}UpLeg`, offset: [0, -0.415, 0] },
    { name: `${side}Foot`, parent: `${side}Leg`, offset: [0, -0.4, 0] },
    { name: `${side}ToeBase`, parent: `${side}Foot`, offset: [0, -0.055, 0.14] },
  );
  return out;
}

export const BONES: BoneDef[] = [...BODY_CORE, ...sideBones('Left'), ...sideBones('Right')];
export const BONE_NAMES: string[] = BONES.map((b) => b.name);
export const BONE_INDEX: Record<string, number> = Object.fromEntries(BONE_NAMES.map((n, i) => [n, i]));
export const FINGER_TIPS: Record<string, V3> = Object.fromEntries(
  FINGER_LAYOUT.flatMap((f) => [
    [`Left${f.name}`, f.tip],
    [`Right${f.name}`, [-f.tip[0], f.tip[1], f.tip[2]]],
  ]),
);

export const REST: Record<string, V3> = (() => {
  const out: Record<string, V3> = {};
  for (const b of BONES) {
    const p = b.parent ? (out[b.parent] as V3) : ([0, 0, 0] as V3);
    out[b.name] = [p[0] + b.offset[0], p[1] + b.offset[1], p[2] + b.offset[2]];
  }
  return out;
})();

export function pos(name: string): V3 {
  return REST[name] as V3;
}

export interface BoneSet {
  root: THREE.Bone;
  bones: THREE.Bone[];
  byName: Record<string, THREE.Bone>;
}

export function createBones(): BoneSet {
  const bones: THREE.Bone[] = [];
  const byName: Record<string, THREE.Bone> = {};
  for (const def of BONES) {
    const bone = new THREE.Bone();
    bone.name = def.name;
    bone.position.set(def.offset[0], def.offset[1], def.offset[2]);
    bones.push(bone);
    byName[def.name] = bone;
    if (def.parent) (byName[def.parent] as THREE.Bone).add(bone);
  }
  return { root: bones[0] as THREE.Bone, bones, byName };
}

const ARM_ORDER: THREE.EulerOrder = 'ZYX';
const TORSO_ORDER: THREE.EulerOrder = 'YXZ';

export function eulerOrderOf(bone: string): THREE.EulerOrder {
  if (/Shoulder|Arm|Hand/.test(bone)) return ARM_ORDER;
  if (/UpLeg|Foot/.test(bone)) return 'XZY';
  if (/Leg|ToeBase/.test(bone)) return 'XYZ';
  return TORSO_ORDER;
}

const eul = new THREE.Euler();
const quat = new THREE.Quaternion();

export function eulerToQuat(bone: string, e: V3): Quat4 {
  eul.set(e[0] * DEG, e[1] * DEG, e[2] * DEG, eulerOrderOf(bone));
  quat.setFromEuler(eul);
  return [quat.x, quat.y, quat.z, quat.w];
}

export function normalBoneName(name: string): string {
  const i = name.lastIndexOf(':');
  let n = i >= 0 ? name.slice(i + 1) : name;
  if (n.toLowerCase().startsWith('mixamorig')) n = n.slice(9);
  return n.toLowerCase();
}

interface Contact {
  bone: string;
  at: V3;
  r: number;
}

const CONTACTS: Contact[] = ['Left', 'Right'].flatMap((s) => [
  { bone: `${s}Foot`, at: [0, -0.06, -0.04] as V3, r: 0.03 },
  { bone: `${s}ToeBase`, at: [0, 0, 0] as V3, r: 0.035 },
  { bone: `${s}ToeBase`, at: [0, 0, 0.07] as V3, r: 0.034 },
  { bone: `${s}Leg`, at: [0, 0, 0.035] as V3, r: 0.05 },
]);

export class Ghost {
  readonly set = createBones();
  private tmp = new THREE.Vector3();

  constructor() {
    this.set.root.updateMatrixWorld(true);
  }

  pose(quats: Record<string, Quat4>, hips: V3): void {
    for (const bone of this.set.bones) {
      const q = quats[bone.name];
      if (q) bone.quaternion.set(q[0], q[1], q[2], q[3]);
      else bone.quaternion.identity();
    }
    this.set.root.position.set(hips[0], hips[1], hips[2]);
    this.set.root.updateMatrixWorld(true);
  }

  lowest(): number {
    let low = Infinity;
    for (const c of CONTACTS) {
      const bone = this.set.byName[c.bone] as THREE.Bone;
      this.tmp.set(c.at[0], c.at[1], c.at[2]);
      bone.localToWorld(this.tmp);
      low = Math.min(low, this.tmp.y - c.r);
    }
    return low;
  }

  grounded(quats: Record<string, Quat4>, hipsX: number, hipsZ: number): number {
    this.pose(quats, [hipsX, 0.95, hipsZ]);
    return 0.95 - this.lowest();
  }
}
