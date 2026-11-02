import * as THREE from 'three';
import { BONES, REST } from '../kit/rig';
import type { Facing } from './types';
import { classify, tableFor, type Side } from './rigtables';

export interface NormaliseOptions {
  rig: string | null;
  facing: Facing;
  height: number | null;
  scale: number | null;
  hideNodes?: readonly string[];
}

export interface Normalised {
  root: THREE.Group;
  mapped: number;
  made: string[];
  height: number;
}

const HIPS_Y = REST.Hips[1];
const AIM_MIN = (1.5 * Math.PI) / 180;
const REQUIRED = ['Hips', 'Head', 'LeftArm', 'RightArm', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg'];
const FACING_YAW: Record<Facing, number> = { '+z': 0, '-z': Math.PI, '+x': -Math.PI / 2, '-x': Math.PI / 2 };

const MAIN_CHILD = new Map<string, string>([
  ['Hips', 'Spine'],
  ['Spine', 'Spine1'],
  ['Spine1', 'Spine2'],
  ['Spine2', 'Neck'],
  ['Neck', 'Head'],
]);
for (const side of ['Left', 'Right']) {
  MAIN_CHILD.set(`${side}Shoulder`, `${side}Arm`);
  MAIN_CHILD.set(`${side}Arm`, `${side}ForeArm`);
  MAIN_CHILD.set(`${side}ForeArm`, `${side}Hand`);
  MAIN_CHILD.set(`${side}Hand`, `${side}HandMiddle1`);
  MAIN_CHILD.set(`${side}UpLeg`, `${side}Leg`);
  MAIN_CHILD.set(`${side}Leg`, `${side}Foot`);
  MAIN_CHILD.set(`${side}Foot`, `${side}ToeBase`);
  for (const f of ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']) MAIN_CHILD.set(`${side}Hand${f}1`, `${side}Hand${f}2`);
}

function depthOf(bone: THREE.Bone): number {
  let n = 0;
  for (let p = bone.parent as THREE.Bone | null; p && p.isBone; p = p.parent as THREE.Bone | null) n++;
  return n;
}

function mapBones(bones: readonly THREE.Bone[], rig: string | null): Map<string, THREE.Bone> {
  const table = tableFor(rig);
  const out = new Map<string, THREE.Bone>();
  const spine: { bone: THREE.Bone; depth: number; order: number }[] = [];
  const byName = new Map(bones.map((b) => [b.name, b]));
  for (const [kitName, boneName] of Object.entries(table.overrides)) {
    const bone = byName.get(boneName);
    if (bone) out.set(kitName, bone);
  }
  const taken = new Set(out.values());
  const later: { key: string; bone: THREE.Bone }[] = [];
  for (const bone of bones) {
    if (taken.has(bone)) continue;
    const found = classify(bone.name);
    if (!found) continue;
    if (found.part.startsWith('spine:')) {
      spine.push({ bone, depth: depthOf(bone), order: Number(found.part.split(':')[2]) });
      continue;
    }
    const weak = found.part.endsWith('~');
    const key = (found.side ? `${found.side}${found.part}` : found.part).replace('~', '');
    if (weak) {
      later.push({ key, bone });
      continue;
    }
    const have = out.get(key);
    if (!have || depthOf(bone) < depthOf(have)) out.set(key, bone);
  }
  for (const { key, bone } of later) if (!out.has(key)) out.set(key, bone);
  spine.sort((a, b) => a.depth - b.depth || a.order - b.order);
  const chain = spine.map((s) => s.bone);
  if (chain.length === 1) out.set('Spine', chain[0]);
  else if (chain.length === 2) {
    out.set('Spine', chain[0]);
    out.set('Spine2', chain[1]);
  } else if (chain.length >= 3) {
    out.set('Spine', chain[0]);
    out.set('Spine1', chain[1]);
    out.set('Spine2', chain[chain.length - 1]);
  }
  return out;
}

const otherSide = (name: string): string => (name.startsWith('Left') ? `Right${name.slice(4)}` : name.startsWith('Right') ? `Left${name.slice(5)}` : name);

export function normaliseCharacter(source: THREE.Object3D, opts: NormaliseOptions): Normalised {
  source.updateMatrixWorld(true);
  const skinned: THREE.SkinnedMesh[] = [];
  source.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh && mesh.skeleton) skinned.push(mesh);
  });
  if (skinned.length === 0) throw new Error('This character has no skeleton.');
  const hide = tableFor(opts.rig).hide;
  const named = new Set(opts.hideNodes ?? []);
  if (hide.length || named.size) {
    const drop: THREE.Object3D[] = [];
    source.traverse((node) => {
      if (!(node as THREE.Bone).isBone && (named.has(node.name) || hide.some((re) => re.test(node.name)))) drop.push(node);
    });
    for (const node of drop) node.removeFromParent();
  }

  const bones: THREE.Bone[] = [];
  const bind = new Map<THREE.Bone, THREE.Vector3>();
  for (const mesh of skinned) {
    mesh.skeleton.bones.forEach((bone, i) => {
      if (bind.has(bone)) return;
      const inv = mesh.skeleton.boneInverses[i];
      const world = inv ? inv.clone().invert() : bone.matrixWorld.clone();
      bind.set(bone, new THREE.Vector3().setFromMatrixPosition(world));
      bones.push(bone);
    });
  }
  bones.sort((a, b) => depthOf(a) - depthOf(b));

  const map = mapBones(bones, opts.rig);
  const missing = REQUIRED.filter((n) => !map.has(n));
  if (missing.length) throw new Error(`The skeleton could not be matched to the humanoid bones (${missing.join(', ')}).`);
  const P = (name: string): THREE.Vector3 | null => {
    const bone = map.get(name);
    return bone ? (bind.get(bone) ?? null) : null;
  };

  let yaw = FACING_YAW[opts.facing];
  const forward = new THREE.Vector3();
  for (const side of ['Left', 'Right']) {
    const foot = P(`${side}Foot`);
    const toe = P(`${side}ToeBase`);
    if (foot && toe) forward.add(toe.clone().sub(foot).setY(0));
  }
  if (forward.lengthSq() > 1e-8) {
    const snapped = Math.round(-Math.atan2(forward.x, forward.z) / (Math.PI / 2)) * (Math.PI / 2);
    yaw = snapped;
  }
  const Y = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  const turned = (name: string): THREE.Vector3 | null => P(name)?.clone().applyQuaternion(Y) ?? null;
  const la = turned('LeftArm');
  const ra = turned('RightArm');
  if (la && ra && la.x < ra.x) {
    const swap = new Map<string, THREE.Bone>();
    for (const [k, v] of map) swap.set(otherSide(k), v);
    map.clear();
    for (const [k, v] of swap) map.set(k, v);
  }

  const kitOf = new Map<THREE.Bone, string>();
  for (const [k, v] of map) kitOf.set(v, k);

  const chainTarget = (kit: string): string | null => {
    let next = MAIN_CHILD.get(kit) ?? null;
    while (next && !map.has(next)) next = MAIN_CHILD.get(next) ?? null;
    return next;
  };

  const Q = new Map<THREE.Bone, THREE.Quaternion>();
  const Pn = new Map<THREE.Bone, THREE.Vector3>();
  const parentBone = (b: THREE.Bone): THREE.Bone | null => (b.parent && (b.parent as THREE.Bone).isBone ? (b.parent as THREE.Bone) : null);
  for (const bone of bones) {
    const par = parentBone(bone);
    const mine = bind.get(bone) as THREE.Vector3;
    let q: THREE.Quaternion;
    const kit = kitOf.get(bone);
    const targetKit = kit ? chainTarget(kit) : null;
    if (kit && targetKit) {
      const to = P(targetKit) as THREE.Vector3;
      const was = to.clone().sub(mine).applyQuaternion(Y);
      const want = new THREE.Vector3(...REST[targetKit]).sub(new THREE.Vector3(...REST[kit]));
      q = Y.clone();
      if (was.lengthSq() > 1e-10 && want.lengthSq() > 1e-10) {
        const aim = new THREE.Quaternion().setFromUnitVectors(was.normalize(), want.normalize());
        if (2 * Math.acos(Math.min(1, Math.abs(aim.w))) > AIM_MIN) q = aim.multiply(Y);
      }
    } else {
      q = par ? (Q.get(par) as THREE.Quaternion).clone() : Y.clone();
    }
    Q.set(bone, q);
    if (par) {
      const pp = Pn.get(par) as THREE.Vector3;
      const was = mine.clone().sub(bind.get(par) as THREE.Vector3).applyQuaternion(Q.get(par) as THREE.Quaternion);
      Pn.set(bone, pp.clone().add(was));
    } else {
      Pn.set(bone, mine.clone().applyQuaternion(Y));
    }
  }

  const hipsBone = map.get('Hips') as THREE.Bone;
  const world = new Map<THREE.Bone, THREE.Matrix4>();
  const one = new THREE.Vector3(1, 1, 1);
  for (const bone of bones) {
    const q = Q.get(bone) as THREE.Quaternion;
    world.set(bone, new THREE.Matrix4().compose(
      (Pn.get(bone) as THREE.Vector3).clone().sub((bind.get(bone) as THREE.Vector3).clone().applyQuaternion(q)),
      q,
      one,
    ));
  }
  let low = Infinity;
  let high = -Infinity;
  const v = new THREE.Vector3();
  const acc = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  for (const mesh of skinned) {
    const pos = mesh.geometry.getAttribute('position');
    const idx = mesh.geometry.getAttribute('skinIndex');
    const wgt = mesh.geometry.getAttribute('skinWeight');
    if (!pos || !idx || !wgt) continue;
    const list = mesh.skeleton.bones;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      acc.set(0, 0, 0);
      let total = 0;
      for (let k = 0; k < 4; k++) {
        const w = wgt.getComponent(i, k);
        if (w <= 0) continue;
        const m = world.get(list[idx.getComponent(i, k)]);
        if (!m) continue;
        acc.addScaledVector(tmp.copy(v).applyMatrix4(m), w);
        total += w;
      }
      if (total <= 0) acc.copy(v);
      else acc.divideScalar(total);
      if (acc.y < low) low = acc.y;
      if (acc.y > high) high = acc.y;
    }
  }
  if (!Number.isFinite(low)) throw new Error('This character has no usable mesh.');
  const hipsAt = Pn.get(hipsBone) as THREE.Vector3;
  const hipsHeight = hipsAt.y - low;
  if (!(hipsHeight > 1e-4)) throw new Error('The hips of this character are not above its feet.');
  const s = HIPS_Y / hipsHeight;
  const tr = new THREE.Vector3(-hipsAt.x, -low, -hipsAt.z);
  const kitPos = new Map<THREE.Bone, THREE.Vector3>();
  for (const bone of bones) kitPos.set(bone, (Pn.get(bone) as THREE.Vector3).clone().add(tr).multiplyScalar(s));
  const inverses = new Map<THREE.Bone, THREE.Matrix4>();
  const scale = new THREE.Vector3(s, s, s);
  for (const bone of bones) {
    const q = Q.get(bone) as THREE.Quaternion;
    const at = (bind.get(bone) as THREE.Vector3).clone().applyQuaternion(q).multiplyScalar(-s);
    inverses.set(bone, new THREE.Matrix4().compose(at, q, scale));
  }

  const kids = new Map<THREE.Bone, { node: THREE.Object3D; world: THREE.Matrix4 }[]>();
  const statics: { node: THREE.Object3D; world: THREE.Matrix4 }[] = [];
  const isSkin = (n: THREE.Object3D): boolean => (n as THREE.SkinnedMesh).isSkinnedMesh === true;
  const hasBones = (n: THREE.Object3D): boolean => {
    let found = false;
    n.traverse((x) => {
      if ((x as THREE.Bone).isBone) found = true;
    });
    return found;
  };
  for (const bone of bones) {
    for (const child of bone.children) {
      if ((child as THREE.Bone).isBone) continue;
      const list = kids.get(bone) ?? [];
      list.push({ node: child, world: child.matrixWorld.clone() });
      kids.set(bone, list);
    }
  }
  const underBone = (n: THREE.Object3D): boolean => {
    for (let p = n.parent; p; p = p.parent) if ((p as THREE.Bone).isBone) return true;
    return false;
  };
  source.traverse((node) => {
    if (node === source || (node as THREE.Bone).isBone || isSkin(node) || underBone(node) || hasBones(node)) return;
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) statics.push({ node, world: node.matrixWorld.clone() });
  });

  const rigNode = new THREE.Object3D();
  rigNode.name = 'PackRig';
  const used = new Set<string>(BONES.map((b) => b.name));
  const roots: THREE.Bone[] = [];
  for (const bone of bones) {
    const kit = kitOf.get(bone);
    if (kit) bone.name = kit;
    else {
      let name = bone.name.replace(/[^A-Za-z0-9_-]/g, '_') || 'Bone';
      while (used.has(name)) name += '_x';
      bone.name = name;
      used.add(name);
    }
  }
  const held = new Set(bones);
  for (const bone of bones) {
    const par = parentBone(bone);
    bone.removeFromParent();
    bone.quaternion.identity();
    bone.scale.set(1, 1, 1);
    const at = kitPos.get(bone) as THREE.Vector3;
    if (par && held.has(par)) {
      bone.position.copy(at).sub(kitPos.get(par) as THREE.Vector3);
      par.add(bone);
    } else {
      bone.position.copy(at);
      rigNode.add(bone);
      roots.push(bone);
    }
  }
  const place = new THREE.Matrix4();
  for (const [bone, list] of kids) {
    for (const { node, world: w } of list) {
      place.multiplyMatrices(inverses.get(bone) as THREE.Matrix4, w);
      node.removeFromParent();
      place.decompose(node.position, node.quaternion, node.scale);
      bone.add(node);
    }
  }
  const global = new THREE.Matrix4().compose(tr.clone().multiplyScalar(s), Y, scale);
  for (const { node, world: w } of statics) {
    place.multiplyMatrices(global, w);
    node.removeFromParent();
    place.decompose(node.position, node.quaternion, node.scale);
    rigNode.add(node);
  }

  const made: string[] = [];
  const byKit = new Map<string, THREE.Bone>(map);
  for (const def of BONES) {
    if (byKit.has(def.name)) continue;
    const parentKit = def.parent;
    const parent = parentKit ? byKit.get(parentKit) : null;
    if (!parent) continue;
    const bone = new THREE.Bone();
    bone.name = def.name;
    const target = chainTarget(def.name);
    const child = target ? (byKit.get(target) ?? null) : null;
    const from = kitPos.get(parent) as THREE.Vector3;
    let at: THREE.Vector3;
    if (child && child.parent === parent) {
      const full = new THREE.Vector3(...REST[target as string]).sub(new THREE.Vector3(...REST[parentKit as string])).length();
      const part = new THREE.Vector3(...REST[def.name]).sub(new THREE.Vector3(...REST[parentKit as string])).length();
      const t = full > 1e-6 ? Math.min(0.9, Math.max(0.1, part / full)) : 0.5;
      at = from.clone().lerp(kitPos.get(child) as THREE.Vector3, t);
      bone.position.copy(at).sub(from);
      parent.add(bone);
      child.removeFromParent();
      child.position.copy(kitPos.get(child) as THREE.Vector3).sub(at);
      bone.add(child);
    } else {
      at = from.clone().add(new THREE.Vector3(...def.offset));
      bone.position.copy(at).sub(from);
      parent.add(bone);
    }
    byKit.set(def.name, bone);
    kitPos.set(bone, at);
    inverses.set(bone, new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z));
    bones.push(bone);
    made.push(def.name);
  }
  const extras = bones.filter((b) => made.includes(b.name));

  for (const mesh of skinned) {
    const list = [...mesh.skeleton.bones, ...extras];
    const invs = list.map((b) => (inverses.get(b) as THREE.Matrix4).clone());
    const skeleton = new THREE.Skeleton(list, invs);
    mesh.bind(skeleton, new THREE.Matrix4());
    mesh.frustumCulled = false;
  }

  const realHeight = (high - low) * (opts.scale ?? 1);
  let outer = (1 / s) * (opts.scale ?? 1);
  if (opts.height && realHeight > 1e-4) outer *= opts.height / realHeight;
  const root = new THREE.Group();
  root.name = 'PackCharacter';
  root.scale.setScalar(outer);
  root.add(source, rigNode);
  root.animations = [];
  source.animations = [];
  root.updateMatrixWorld(true);
  return { root, mapped: map.size, made, height: (high - low) * outer * s };
}
