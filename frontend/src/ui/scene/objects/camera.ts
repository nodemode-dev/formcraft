import * as THREE from 'three';
import type { Builder } from '../contract';
import { boundsOf, hitMesh, markEditor, type ObjectBuilt, once, unpickable } from './common';
import { CAMERA_ACTIVE_COLOR, CAMERA_DEPTH, CAMERA_HALF_HEIGHT, CAMERA_HALF_WIDTH, CAMERA_IDLE_COLOR } from './palette';

type Corner = [number, number, number];

const Z = -CAMERA_DEPTH;
const CORNERS: Corner[] = [
  [-CAMERA_HALF_WIDTH, CAMERA_HALF_HEIGHT, Z],
  [CAMERA_HALF_WIDTH, CAMERA_HALF_HEIGHT, Z],
  [CAMERA_HALF_WIDTH, -CAMERA_HALF_HEIGHT, Z],
  [-CAMERA_HALF_WIDTH, -CAMERA_HALF_HEIGHT, Z],
];
const APEX: Corner = [0, 0, 0];
const TAB_Y = CAMERA_HALF_HEIGHT + 0.04;
const TAB_TOP = CAMERA_HALF_HEIGHT + 0.16;
const TAB: Corner[] = [
  [-0.15, TAB_Y, Z],
  [0.15, TAB_Y, Z],
  [0, TAB_TOP, Z],
];

function wire(): THREE.BufferGeometry {
  const pairs: Corner[] = [];
  for (const c of CORNERS) pairs.push(APEX, c);
  for (let i = 0; i < 4; i++) pairs.push(CORNERS[i], CORNERS[(i + 1) % 4]);
  for (let i = 0; i < 3; i++) pairs.push(TAB[i], TAB[(i + 1) % 3]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pairs.flat(), 3));
  return geometry;
}

function solid(): THREE.BufferGeometry {
  const [a, b, c, d] = CORNERS;
  const tris: Corner[] = [APEX, a, b, APEX, b, c, APEX, c, d, APEX, d, a, a, c, b, a, d, c, ...TAB];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  geometry.computeBoundingBox();
  return geometry;
}

export const cameraBuilder: Builder = {
  kind: 'camera',
  async build(_obj, env) {
    const lineGeometry = wire();
    const lineMaterial = new THREE.LineBasicMaterial({ color: CAMERA_IDLE_COLOR, toneMapped: false });
    const lines = new THREE.LineSegments(lineGeometry, lineMaterial);
    unpickable(lines);
    const hit = hitMesh(solid());
    const editor = new THREE.Object3D();
    editor.add(lines, hit);
    markEditor(editor);
    const root = new THREE.Object3D();
    root.add(editor);
    const local = hit.geometry.boundingBox!.clone();
    let active = false;
    const paint = (on: boolean): void => {
      active = on;
      lineMaterial.color.setHex(on ? CAMERA_ACTIVE_COLOR : CAMERA_IDLE_COLOR);
      env.requestRender();
    };
    Object.defineProperty(root.userData, 'active', {
      enumerable: true,
      configurable: true,
      get: () => active,
      set: (on: unknown) => paint(Boolean(on)),
    });
    const built: ObjectBuilt = {
      root,
      helpers: [editor],
      pickTargets: [hit],
      bounds: boundsOf(root, local),
      localBounds: () => local.clone(),
      setActive: paint,
      dispose: once(() => {
        root.remove(editor);
        lineGeometry.dispose();
        lineMaterial.dispose();
        hit.geometry.dispose();
        (hit.material as THREE.Material).dispose();
      }),
    };
    return built;
  },
};
