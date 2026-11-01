import * as THREE from 'three';
import { EDITOR_LAYER } from '../contract';

export const LINE_ORDER = 996;

export class BoneLines {
  readonly object: THREE.LineSegments;

  private readonly pairs: ReadonlyArray<readonly [THREE.Object3D, THREE.Object3D]>;
  private readonly attr: THREE.BufferAttribute;

  constructor(private readonly root: THREE.Object3D, pairs: ReadonlyArray<readonly [THREE.Object3D, THREE.Object3D]>, color: THREE.Color, opacity: number) {
    this.pairs = pairs;
    this.attr = new THREE.BufferAttribute(new Float32Array(pairs.length * 6), 3);
    this.attr.setUsage(THREE.DynamicDrawUsage);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', this.attr);
    const material = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false });
    this.object = new THREE.LineSegments(geometry, material);
    this.object.frustumCulled = false;
    this.object.renderOrder = LINE_ORDER;
    this.object.matrixAutoUpdate = false;
    this.object.layers.set(EDITOR_LAYER);
    this.object.name = 'bone-lines';
    this.update();
  }

  update(): void {
    this.root.updateWorldMatrix(true, true);
    const out = this.attr.array as Float32Array;
    let at = 0;
    for (const [from, to] of this.pairs) {
      const a = from.matrixWorld.elements;
      const b = to.matrixWorld.elements;
      out[at++] = a[12];
      out[at++] = a[13];
      out[at++] = a[14];
      out[at++] = b[12];
      out[at++] = b[13];
      out[at++] = b[14];
    }
    this.attr.needsUpdate = true;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.object.geometry.dispose();
    (this.object.material as THREE.Material).dispose();
  }
}

export function allPairs(bones: readonly THREE.Bone[]): Array<[THREE.Object3D, THREE.Object3D]> {
  const out: Array<[THREE.Object3D, THREE.Object3D]> = [];
  for (const b of bones) {
    const parent = b.parent as THREE.Bone | null;
    if (parent?.isBone) out.push([parent, b]);
  }
  return out;
}

export function mainPairs(main: readonly THREE.Bone[]): Array<[THREE.Object3D, THREE.Object3D]> {
  const set = new Set<THREE.Object3D>(main);
  const out: Array<[THREE.Object3D, THREE.Object3D]> = [];
  for (const b of main) {
    let at = b.parent;
    while (at && !set.has(at)) at = at.parent;
    if (at) out.push([at, b]);
  }
  return out;
}
