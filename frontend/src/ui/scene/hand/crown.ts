import * as THREE from 'three';
import type { SkinnedInfo } from '../contract';
import { SOFT } from '../objects/strands';

const MOSTLY = 0.5;
const BROW = 0.34;
const SNUG = 1.08;
const NEAR = 0.6;
const WIDE = 2.1;

/** How the pose has turned the head about its joint, away from how the character was bound. */
export function headTurn(info: SkinnedInfo, head: THREE.Bone): THREE.Matrix4 {
  const turn = new THREE.Matrix4();
  info.root.traverse((node) => {
    const { skeleton } = node as THREE.SkinnedMesh;
    const at = skeleton?.bones.indexOf(head) ?? -1;
    if (at < 0) return;
    const bound = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(new THREE.Matrix4().copy(skeleton.boneInverses[at]).invert()));
    const now = head.getWorldQuaternion(new THREE.Quaternion());
    turn.makeRotationFromQuaternion(now.multiply(info.root.getWorldQuaternion(new THREE.Quaternion()).multiply(bound).invert()));
  });
  const joint = head.getWorldPosition(new THREE.Vector3());
  return new THREE.Matrix4().makeTranslation(joint).multiply(turn).multiply(new THREE.Matrix4().makeTranslation(joint.negate()));
}

/** The head's box as if the pose had not turned it. */
export function headBounds(info: SkinnedInfo, head: THREE.Bone, turn: THREE.Matrix4): THREE.Box3 | null {
  const back = new THREE.Matrix4().copy(turn).invert();
  const under = new Set<THREE.Object3D>();
  head.traverse((node) => under.add(node));
  const all = new THREE.Box3();
  const skin = new THREE.Box3();
  const p = new THREE.Vector3();
  info.root.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.visible || mesh.userData[SOFT]) return;
    const own = new Set(mesh.skeleton.bones.flatMap((bone, i) => (under.has(bone) ? [i] : [])));
    const joints = mesh.geometry.getAttribute('skinIndex');
    const weights = mesh.geometry.getAttribute('skinWeight');
    if (!own.size || !joints || !weights) return;
    const made = !Array.isArray(mesh.material) && mesh.material.userData.formcraft === 'skin';
    for (let i = 0; i < joints.count; i++) {
      let held = 0;
      for (let k = 0; k < 4; k++) if (own.has(joints.getComponent(i, k))) held += weights.getComponent(i, k);
      if (held < MOSTLY) continue;
      mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld).applyMatrix4(back);
      all.expandByPoint(p);
      if (made) skin.expandByPoint(p);
    }
  });
  if (!skin.isEmpty()) return skin;
  return all.isEmpty() ? null : all;
}

/** Sets something worn on the head down on the crown, at the head's width, whatever the bone's own origin is. */
export function crown(root: THREE.Object3D, box: () => THREE.Box3 | null, head: THREE.Box3, turn: THREE.Matrix4): void {
  const size = head.getSize(new THREE.Vector3());
  const worn = box()?.getSize(new THREE.Vector3());
  if (worn) {
    const across = Math.min(worn.x, worn.z);
    const k = across > size.x * WIDE ? (size.x * WIDE) / across : across > size.x * NEAR && across < size.x * SNUG ? (size.x * SNUG) / across : 1;
    if (k !== 1) {
      root.scale.multiplyScalar(k);
      root.updateMatrixWorld(true);
    }
  }
  const now = box();
  if (!now) return;
  const middle = head.getCenter(new THREE.Vector3());
  const from = now.getCenter(new THREE.Vector3()).setY(now.min.y);
  const to = new THREE.Vector3(middle.x, head.max.y - size.y * BROW, middle.z);
  const at = root.getWorldPosition(new THREE.Vector3()).add(to.sub(from));
  root.position.copy(root.parent ? root.parent.worldToLocal(at) : at);
  root.updateMatrixWorld(true);
  const turned = new THREE.Matrix4().multiplyMatrices(turn, root.matrixWorld);
  if (root.parent) turned.premultiply(new THREE.Matrix4().copy(root.parent.matrixWorld).invert());
  turned.decompose(root.position, root.quaternion, root.scale);
  root.updateMatrixWorld(true);
}
