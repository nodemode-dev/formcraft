import * as THREE from 'three';
import type { Builder } from '../contract';

export const groupBuilder: Builder = {
  kind: 'group',
  async build() {
    return { root: new THREE.Object3D(), dispose() {} };
  },
};
