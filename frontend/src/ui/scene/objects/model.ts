import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { Builder, BuildEnv } from '../contract';
import type { SceneObject } from '../../../engine/scene/types';
import { download } from '../../viewers/download';
import { disposeTree } from '../../viewers/stage';
import { describeSkinned } from './bones';
import { boundsOf, checkAbort, loadError, localBox, MESSAGES, type ObjectBuilt, once, releaseTexture } from './common';
import { advance, createEntrance } from './entrance';
import { CENTIMETRE_MAX, FIT_SIZE, MATTE_METALNESS, MATTE_ROUGHNESS, SANE_MAX, SANE_MIN } from './palette';

type MapKey = 'metalnessMap' | 'roughnessMap';

interface Loaded {
  model: THREE.Object3D;
  clips: THREE.AnimationClip[];
}

function materialsOf(mesh: THREE.Mesh): THREE.Material[] {
  return Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
}

function ownTree(source: THREE.Object3D): THREE.Object3D {
  const copy = SkeletonUtils.clone(source);
  copy.animations = source.animations.map((clip) => clip.clone());
  const cloned = new Map<THREE.Material, THREE.Material>();
  copy.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry = mesh.geometry.clone();
    const own = materialsOf(mesh).map((mat) => {
      let next = cloned.get(mat);
      if (!next) {
        next = mat.clone();
        for (const [key, value] of Object.entries(next)) {
          const tex = value as THREE.Texture | null;
          if (tex && tex.isTexture) {
            const fresh = tex.clone();
            fresh.needsUpdate = true;
            (next as unknown as Record<string, unknown>)[key] = fresh;
          }
        }
        cloned.set(mat, next);
      }
      return next;
    });
    mesh.material = Array.isArray(mesh.material) ? own : own[0];
  });
  return copy;
}

function dropMap(mat: THREE.MeshStandardMaterial, key: MapKey, dropped: THREE.Texture[]): void {
  const tex = mat[key];
  if (!tex) return;
  mat[key] = null;
  mat.needsUpdate = true;
  if (Object.values(mat).some((value) => value === tex)) return;
  tex.dispose();
  dropped.push(tex);
}

function matte(mat: THREE.Material, spec: { metalness: number; roughness: number }, dropped: THREE.Texture[]): void {
  const std = mat as THREE.MeshStandardMaterial;
  if (!std.isMeshStandardMaterial) return;
  std.metalness = spec.metalness;
  std.roughness = spec.roughness;
  dropMap(std, 'metalnessMap', dropped);
  dropMap(std, 'roughnessMap', dropped);
  const phys = mat as THREE.MeshPhysicalMaterial;
  if (phys.isMeshPhysicalMaterial) {
    phys.clearcoat = 0;
    phys.iridescence = 0;
  }
}

function fitFactor(size: number[]): number {
  const largest = Math.max(...size);
  if (!Number.isFinite(largest) || largest <= 0) return 1;
  if (largest >= SANE_MIN && largest <= SANE_MAX) return 1;
  if (largest > SANE_MAX && largest <= CENTIMETRE_MAX) return 0.01;
  return FIT_SIZE / largest;
}

function specOf(obj: Readonly<SceneObject>): { metalness: number; roughness: number } {
  return {
    metalness: obj.material?.metalness ?? MATTE_METALNESS,
    roughness: obj.material?.roughness ?? MATTE_ROUGHNESS,
  };
}

async function fetchGlb(env: BuildEnv, id: string): Promise<Loaded> {
  const url = env.mediaUrl(id);
  const bytes = await download(url, () => undefined, env.signal);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(bytes.buffer as ArrayBuffer, THREE.LoaderUtils.extractUrlBase(url));
  return { model: gltf.scene, clips: gltf.animations ?? [] };
}

async function fetchKit(env: BuildEnv, id: string): Promise<Loaded> {
  const raw = await env.kit.model(id);
  const model = ownTree(raw);
  return { model, clips: model.animations };
}

export const modelBuilder: Builder = {
  kind: 'model',
  async build(obj, env) {
    const ref = obj.asset;
    let loaded: Loaded;
    try {
      if (ref && 'kit' in ref) loaded = await fetchKit(env, ref.kit);
      else if (ref && '$media' in ref) loaded = await fetchGlb(env, ref.$media);
      else throw new Error(MESSAGES.model);
    } catch {
      throw loadError(env.signal, MESSAGES.model);
    }
    const { model, clips } = loaded;
    if (env.signal.aborted) {
      disposeTree(model);
      checkAbort(env.signal);
    }
    const dropped: THREE.Texture[] = [];
    const materials = new Set<THREE.Material>();
    const meshes: THREE.Mesh[] = [];
    const strip: THREE.Object3D[] = [];
    const spec = specOf(obj);
    model.traverse((node) => {
      node.frustumCulled = false;
      if ((node as THREE.Light).isLight || (node as THREE.Camera).isCamera) {
        strip.push(node);
        return;
      }
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      meshes.push(mesh);
      for (const mat of materialsOf(mesh)) {
        if (materials.has(mat)) continue;
        materials.add(mat);
        matte(mat, spec, dropped);
      }
    });
    for (const node of strip) node.removeFromParent();
    let fit = 1;
    if (!(ref && 'kit' in ref)) {
      fit = fitFactor(localBox(model).getSize(new THREE.Vector3()).toArray());
      if (fit !== 1) model.scale.multiplyScalar(fit);
    }
    const node = new THREE.Object3D();
    node.add(model);
    const root = new THREE.Object3D();
    root.add(node);
    root.userData.fitScale = fit;
    const skinned = describeSkinned(model, clips);
    const local = localBox(root);
    let entrance = createEntrance(env, { node, kind: 'pop', box: local });
    const built: ObjectBuilt = {
      root,
      pickTargets: meshes,
      skinned,
      bounds: boundsOf(root, local),
      localBounds: () => local.clone(),
      update(next, keys) {
        if (keys.has('material')) {
          const now = specOf(next);
          for (const mat of materials) {
            const std = mat as THREE.MeshStandardMaterial;
            if (!std.isMeshStandardMaterial) continue;
            std.metalness = now.metalness;
            std.roughness = now.roughness;
          }
        }
        env.requestRender();
      },
      dispose: once(() => {
        entrance?.finish();
        built.tick = undefined;
        node.removeFromParent();
        model.removeFromParent();
        disposeTree(model);
        for (const tex of dropped) releaseTexture(tex);
        meshes.length = 0;
        materials.clear();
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
