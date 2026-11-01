import * as THREE from 'three';
import type { BuildEnv } from '../contract';
import type { SceneObject } from '../../../engine/scene/types';
import { boundsOf, type ObjectBuilt, once, releaseTexture } from './common';
import { advance, createEntrance, type Entrance } from './entrance';
import { applyChroma, createPlaneMaterial } from './plane-material';

export interface TickHook {
  active(): boolean;
  step(dt: number, time: number): void;
}

export interface PlaneParts {
  built: ObjectBuilt;
  material: THREE.ShaderMaterial;
  mesh: THREE.Mesh;
  release(fn: () => void): void;
  hook(hook: TickHook): void;
  refresh(): void;
}

export function assemblePlane(obj: Readonly<SceneObject>, env: BuildEnv, texture: THREE.Texture, aspect: number): PlaneParts {
  const geometry = new THREE.PlaneGeometry(aspect, 1);
  geometry.computeBoundingBox();
  const material = createPlaneMaterial(texture, obj.plane);
  const mesh = new THREE.Mesh(geometry, material);
  const node = new THREE.Object3D();
  node.add(mesh);
  const root = new THREE.Object3D();
  root.add(node);
  root.userData.aspect = aspect;
  const local = geometry.boundingBox!.clone();
  let entrance: Entrance | null = createEntrance(env, { node, kind: 'pop', box: local });
  let extra: TickHook | null = null;
  const extras: Array<() => void> = [];
  const built: ObjectBuilt = {
    root,
    pickTargets: [mesh],
    bounds: boundsOf(root, local),
    localBounds: () => local.clone(),
    update(next, keys) {
      if (keys.has('plane')) applyChroma(material, next.plane);
      env.requestRender();
    },
    dispose: once(() => {
      entrance?.finish();
      for (const fn of extras) fn();
      built.tick = undefined;
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
      releaseTexture(texture);
    }),
  };
  const run = (dt: number, time: number): void => {
    entrance = advance(entrance, dt, env);
    extra?.step(dt, time);
    refresh();
  };
  const refresh = (): void => {
    built.tick = entrance !== null || (extra?.active() ?? false) ? run : undefined;
  };
  refresh();
  return {
    built,
    material,
    mesh,
    release: (fn) => extras.push(fn),
    hook: (hook) => {
      extra = hook;
      refresh();
    },
    refresh,
  };
}

export function mediaId(obj: Readonly<SceneObject>): string | null {
  const ref = obj.asset;
  return ref && '$media' in ref ? ref.$media : null;
}
