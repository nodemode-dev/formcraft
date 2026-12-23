import type * as THREE from 'three';

export function release(root: THREE.Object3D, keepWorld: boolean): void {
  const home = root.userData.handHome as THREE.Object3D | undefined;
  delete root.userData.handBone;
  delete root.userData.handKey;
  delete root.userData.handHome;
  if (!home) return;
  if (keepWorld) home.attach(root);
  else home.add(root);
}

export function letGo(model: THREE.Object3D): void {
  const held: THREE.Object3D[] = [];
  model.traverse((node) => {
    if (node.userData.handBone) held.push(node);
  });
  for (const node of held) release(node, true);
}
