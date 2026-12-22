import * as THREE from 'three';
import { ARM, FORE, LEG, SHIN, TRUNK, Wardrobe, type Garment, type Settled, type Skinned } from '../../../engine/scene/wardrobe';

const SAME = 1e-6;
const CLEARANCE_UNIT = 1e-4;

interface Dressed {
  body: THREE.SkinnedMesh;
  cloth: THREE.SkinnedMesh[];
  rest: Garment[];
  wardrobe: Wardrobe;
  bones: Float32Array;
  last: Float32Array;
}

const dressed = new WeakMap<THREE.Object3D, Dressed>();

const extras = (mesh: THREE.Mesh): Record<string, unknown> => (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material)?.userData ?? {};

function plain(geometry: THREE.BufferGeometry, name: string, size: number): Float32Array {
  const from = geometry.getAttribute(name);
  const out = new Float32Array(from.count * size);
  for (let i = 0; i < from.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = from.getComponent(i, k);
  return out;
}

function skinnedOf(mesh: THREE.SkinnedMesh): Skinned {
  const g = mesh.geometry;
  return { positions: plain(g, 'position', 3), normals: plain(g, 'normal', 3), joints: Uint16Array.from(plain(g, 'skinIndex', 4)), weights: plain(g, 'skinWeight', 4), faces: Uint32Array.from(g.getIndex()?.array ?? []) };
}

const LIMBS: ReadonlyArray<readonly [string, number]> = [
  ['LeftUpperArm', ARM[0]], ['RightUpperArm', ARM[1]], ['LeftLowerArm', FORE[0]], ['RightLowerArm', FORE[1]],
  ['LeftUpperLeg', LEG[0]], ['RightUpperLeg', LEG[1]], ['LeftLowerLeg', SHIN[0]], ['RightLowerLeg', SHIN[1]],
];

function zonesOf(bones: readonly THREE.Bone[]): Uint16Array {
  const limbs = new Map(LIMBS);
  return Uint16Array.from(bones, (bone) => {
    for (let at: THREE.Object3D | null = bone; at; at = at.parent) {
      const zone = limbs.get(at.name);
      if (zone) return zone;
    }
    return TRUNK;
  });
}

const TURN = new THREE.Matrix4();
const BACK = new THREE.Matrix4();

function readBones(it: Dressed): void {
  const { body, bones } = it;
  BACK.copy(body.matrixWorld).invert();
  body.skeleton.bones.forEach((bone, i) => {
    const e = TURN.multiplyMatrices(BACK, bone.matrixWorld).multiply(body.skeleton.boneInverses[i]).multiply(body.bindMatrix).elements;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) bones[i * 12 + r * 4 + c] = e[c * 4 + r];
  });
}

function put(mesh: THREE.Mesh, positions: Float32Array, normals: Float32Array): void {
  for (const [name, from] of [['position', positions], ['normal', normals]] as const) {
    const at = mesh.geometry.getAttribute(name) as THREE.BufferAttribute;
    (at.array as Float32Array).set(from);
    at.needsUpdate = true;
  }
}

function settle(it: Dressed): void {
  readBones(it);
  const { bones, last } = it;
  let moved = false;
  for (let i = 0; i < bones.length && !moved; i++) moved = !(Math.abs(bones[i] - last[i]) < SAME);
  if (!moved) return;
  last.set(bones);
  it.wardrobe.settle(bones).forEach((s, i) => put(it.cloth[i], s.positions, s.normals));
}

/** Keeps clothes outside the body whenever the bones move: called by three for every picture, still and video frame. */
export function wearClothes(root: THREE.Object3D, meshes: readonly THREE.Mesh[]): void {
  const skinned = meshes.filter((m): m is THREE.SkinnedMesh => (m as THREE.SkinnedMesh).isSkinnedMesh);
  const body = skinned.find((m) => extras(m).formcraft === 'skin');
  const cloth = skinned.filter((m) => extras(m).formcraft === 'cloth').sort((a, b) => Number(extras(a).layer) - Number(extras(b).layer));
  if (!body || !cloth.length) return;
  const rest = cloth.map((mesh): Garment => {
    const about = extras(mesh);
    const part = skinnedOf(mesh);
    mesh.geometry.setAttribute('position', new THREE.BufferAttribute(part.positions.slice(), 3).setUsage(THREE.DynamicDrawUsage));
    mesh.geometry.setAttribute('normal', new THREE.BufferAttribute(part.normals.slice(), 3).setUsage(THREE.DynamicDrawUsage));
    return { ...part, points: Number(about.points), thickness: Number(about.thickness), spare: Number(about.spare ?? 0), clearance: Float32Array.from(about.clearance as number[], (c) => c * CLEARANCE_UNIT) };
  });
  const size = body.skeleton.bones.length * 12;
  const it: Dressed = { body, cloth, rest, wardrobe: new Wardrobe(skinnedOf(body), rest, zonesOf(body.skeleton.bones)), bones: new Float32Array(size), last: new Float32Array(size).fill(NaN) };
  dressed.set(root, it);
  const cover = covering(body, cloth);
  root.updateMatrixWorld = function follow(force?: boolean): void {
    THREE.Object3D.prototype.updateMatrixWorld.call(this, force);
    cover();
    settle(it);
  };
}

/** Leaves out the skin that the worn garments cover in every pose; it stays in the wardrobe as the surface they meet. */
function covering(body: THREE.SkinnedMesh, cloth: readonly THREE.SkinnedMesh[]): () => void {
  const all = Uint32Array.from(body.geometry.getIndex()?.array ?? []);
  const hides = cloth.map((mesh) => (extras(mesh).hide ?? []) as Array<[number, number]>);
  let shown = '';
  return () => {
    const now = cloth.map((mesh) => (mesh.visible ? '1' : '0')).join('');
    if (now === shown || !hides.some((h) => h.length)) return;
    shown = now;
    const gone = new Uint8Array(all.length / 3);
    hides.forEach((runs, i) => {
      if (cloth[i].visible) for (const [first, count] of runs) gone.fill(1, first, first + count);
    });
    body.geometry.setIndex(new THREE.BufferAttribute(all.filter((_, i) => !gone[(i / 3) | 0]), 1));
  };
}

export interface Fitting {
  names: string[];
  rest: readonly Garment[];
  at(copy: THREE.Object3D): Array<Pick<Settled, 'positions' | 'normals'>>;
}

/** The same collision for a copy of a dressed figure, so that an export can keep it frame by frame. */
export function fittingOf(root: THREE.Object3D): Fitting | null {
  const it = dressed.get(root);
  if (!it) return null;
  return {
    names: it.cloth.map((m) => m.name),
    rest: it.rest,
    at(copy) {
      copy.updateMatrixWorld(true);
      const body = copy.getObjectByName(it.body.name) as THREE.SkinnedMesh;
      const bones = new Float32Array(it.bones.length);
      readBones({ ...it, body, bones });
      const made = it.wardrobe.settle(bones).map((s) => ({ positions: s.positions.slice(), normals: s.normals.slice() }));
      it.last.fill(NaN);
      return made;
    },
  };
}
