import * as THREE from 'three';
import type { Builder } from '../contract';
import type { SceneObject, ShapeKey } from '../../../engine/scene/types';
import { boundsOf, type ObjectBuilt, once, parseColor } from './common';
import { advance, createEntrance } from './entrance';
import { MATTE_METALNESS, MATTE_ROUGHNESS, SHAPE_DEFAULT_COLOR } from './palette';
import { MaterialBinder } from '../materials/binder';

const GEOMETRY: Record<ShapeKey, () => THREE.BufferGeometry> = {
  cube: () => new THREE.BoxGeometry(1, 1, 1),
  sphere: () => new THREE.SphereGeometry(0.5, 24, 16),
  cylinder: () => new THREE.CylinderGeometry(0.5, 0.5, 2, 24),
  torus: () => new THREE.TorusGeometry(0.5, 0.25, 12, 32),
  cone: () => new THREE.ConeGeometry(0.5, 1, 24),
  capsule: () => new THREE.CapsuleGeometry(0.5, 1, 6, 16),
};

function geometryFor(key: ShapeKey | undefined): THREE.BufferGeometry {
  const make = key && GEOMETRY[key] ? GEOMETRY[key] : GEOMETRY.cube;
  const geometry = make();
  geometry.computeBoundingBox();
  return geometry;
}

function paint(material: THREE.MeshStandardMaterial, obj: Readonly<SceneObject>): void {
  material.color.copy(parseColor(obj.color, SHAPE_DEFAULT_COLOR));
  material.metalness = obj.material?.metalness ?? MATTE_METALNESS;
  material.roughness = obj.material?.roughness ?? MATTE_ROUGHNESS;
}

export const shapeBuilder: Builder = {
  kind: 'shape',
  async build(obj, env) {
    let key = obj.shape ?? 'cube';
    let geometry = geometryFor(key);
    const material = new THREE.MeshStandardMaterial();
    paint(material, obj);
    const binder = new MaterialBinder(env, [material]);
    binder.apply(obj.material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const node = new THREE.Object3D();
    node.add(mesh);
    const root = new THREE.Object3D();
    root.add(node);
    const local = geometry.boundingBox!.clone();
    let entrance = createEntrance(env, { node, kind: 'pop', box: local });
    const built: ObjectBuilt = {
      root,
      pickTargets: [mesh],
      bounds: boundsOf(root, local),
      localBounds: () => local.clone(),
      update(next, keys) {
        if (keys.has('color') || keys.has('material')) paint(material, next);
        if (keys.has('material')) binder.apply(next.material);
        if (keys.has('shape') && (next.shape ?? 'cube') !== key) {
          key = next.shape ?? 'cube';
          const old = geometry;
          geometry = geometryFor(key);
          mesh.geometry = geometry;
          local.copy(geometry.boundingBox!);
          old.dispose();
        }
        env.requestRender();
      },
      dispose: once(() => {
        entrance?.finish();
        built.tick = undefined;
        mesh.removeFromParent();
        geometry.dispose();
        binder.dispose();
        material.dispose();
      }),
    };
    if (entrance) {
      built.tick = (dt) => {
        entrance = advance(entrance, dt, env);
        if (!entrance) built.tick = undefined;
      };
    }
    return built;
  },
};
