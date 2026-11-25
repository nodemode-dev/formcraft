import * as THREE from 'three';

export interface BoneSpec {
  name: string;
  parent: string | null;
  at: [number, number, number];
}

export interface Rigged {
  source: THREE.Group;
  bones: Map<string, THREE.Bone>;
  mesh: THREE.SkinnedMesh;
}

export function humanoidSpecs(prefix = '', mirror = false, toes = true): BoneSpec[] {
  const m = mirror ? -1 : 1;
  const specs: BoneSpec[] = [
    { name: 'Hips', parent: null, at: [0, 1, 0] },
    { name: 'Spine', parent: 'Hips', at: [0, 1.1, 0] },
    { name: 'Spine1', parent: 'Spine', at: [0, 1.25, 0] },
    { name: 'Spine2', parent: 'Spine1', at: [0, 1.4, 0] },
    { name: 'Neck', parent: 'Spine2', at: [0, 1.55, 0] },
    { name: 'Head', parent: 'Neck', at: [0, 1.65, 0] },
  ];
  for (const [side, sx] of [['Left', m], ['Right', -m]] as const) {
    specs.push(
      { name: `${side}Shoulder`, parent: 'Spine2', at: [0.05 * sx, 1.5, 0] },
      { name: `${side}Arm`, parent: `${side}Shoulder`, at: [0.2 * sx, 1.5, 0] },
      { name: `${side}ForeArm`, parent: `${side}Arm`, at: [0.5 * sx, 1.5, 0] },
      { name: `${side}Hand`, parent: `${side}ForeArm`, at: [0.75 * sx, 1.5, 0] },
      { name: `${side}UpLeg`, parent: 'Hips', at: [0.1 * sx, 0.95, 0] },
      { name: `${side}Leg`, parent: `${side}UpLeg`, at: [0.1 * sx, 0.5, 0] },
      { name: `${side}Foot`, parent: `${side}Leg`, at: [0.1 * sx, 0.1, 0] },
    );
    if (toes) specs.push({ name: `${side}ToeBase`, parent: `${side}Foot`, at: [0.1 * sx, 0.02, 0.15] });
  }
  return specs.map((s) => ({ ...s, name: prefix + s.name, parent: s.parent === null ? null : prefix + s.parent }));
}

export function buildRig(specs: BoneSpec[], scale = 1, withWeights = true): Rigged {
  const bones = new Map<string, THREE.Bone>();
  const world = new Map<string, THREE.Vector3>();
  for (const s of specs) {
    const bone = new THREE.Bone();
    bone.name = s.name;
    const here = new THREE.Vector3(...s.at).multiplyScalar(scale);
    world.set(s.name, here);
    const parent = s.parent ? world.get(s.parent) : null;
    bone.position.copy(parent ? here.clone().sub(parent) : here);
    if (s.parent) (bones.get(s.parent) as THREE.Bone).add(bone);
    bones.set(s.name, bone);
  }
  const source = new THREE.Group();
  const rootBone = bones.get(specs[0].name) as THREE.Bone;
  source.add(rootBone);
  const list = specs.map((s) => bones.get(s.name) as THREE.Bone);
  const foot = specs.findIndex((s) => s.name.endsWith('LeftFoot'));
  const head = specs.findIndex((s) => s.name.endsWith('Head'));
  const geometry = new THREE.BufferGeometry();
  const pts = [
    [0, 0, 0, foot],
    [0, 1.8, 0, head],
    [0.3, 0.9, 0.1, 0],
  ];
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pts.flatMap((p) => [p[0] * scale, p[1] * scale, p[2] * scale]), 3));
  if (withWeights) {
    geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(pts.flatMap((p) => [p[3], 0, 0, 0]), 4));
    geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(pts.flatMap(() => [1, 0, 0, 0]), 4));
  }
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  source.add(mesh);
  source.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(list));
  return { source, bones, mesh };
}

export function kitPosition(bone: THREE.Object3D, stop: THREE.Object3D): THREE.Vector3 {
  const out = new THREE.Vector3();
  for (let n: THREE.Object3D | null = bone; n && n !== stop; n = n.parent) out.add(n.position);
  return out;
}
