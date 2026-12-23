import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { Builder, BuildEnv } from '../contract';
import { morphsOf, partsOf } from '../../../engine/scene/character';
import type { SceneObject } from '../../../engine/scene/types';
import { download } from '../../viewers/download';
import { disposeTree } from '../../viewers/stage';
import { letGo } from '../hand/held';
import { describeSkinned } from './bones';
import { applyMorphs, collectMorphs, collectParts, PartBinder } from './parts';
import { wearClothes } from './cloth';
import { fourInfluences } from './skin';
import { layStrands, strandKind } from './strands';
import { boundsOf, checkAbort, loadError, localBox, MESSAGES, type ObjectBuilt, once, releaseTexture } from './common';
import { advance, createEntrance } from './entrance';
import { MaterialBinder } from '../materials/binder';
import { CENTIMETRE_MAX, FIT_SIZE, SANE_MAX, SANE_MIN, TEXTURE_ANISOTROPY } from './palette';

interface Loaded {
  model: THREE.Object3D;
  clips: THREE.AnimationClip[];
}

function materialsOf(mesh: THREE.Mesh): THREE.Material[] {
  return Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
}

function freeShared(root: THREE.Object3D): void {
  root.traverse((node) => {
    const mesh = node as THREE.Mesh & { skeleton?: THREE.Skeleton };
    mesh.geometry?.dispose();
    for (const mat of materialsOf(mesh)) {
      for (const value of Object.values(mat)) if (value && (value as THREE.Texture).isTexture) (value as THREE.Texture).dispose();
      mat.dispose();
    }
    mesh.skeleton?.dispose();
  });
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

interface Own {
  mat: THREE.MeshStandardMaterial;
  metalness: number;
  roughness: number;
  metalnessMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
}

function own(mat: THREE.Material): Own | null {
  const std = mat as THREE.MeshStandardMaterial;
  if (!std.isMeshStandardMaterial) return null;
  return { mat: std, metalness: std.metalness, roughness: std.roughness, metalnessMap: std.metalnessMap, roughnessMap: std.roughnessMap };
}

function apply(item: Own, spec: { metalness: number; roughness: number } | null): void {
  const { mat } = item;
  if (spec) {
    mat.metalness = spec.metalness;
    mat.roughness = spec.roughness;
    mat.metalnessMap = null;
    mat.roughnessMap = null;
  } else {
    mat.metalness = item.metalness;
    mat.roughness = item.roughness;
    mat.metalnessMap = item.metalnessMap;
    mat.roughnessMap = item.roughnessMap;
  }
  mat.needsUpdate = true;
}

function fitFactor(size: number[]): number {
  const largest = Math.max(...size);
  if (!Number.isFinite(largest) || largest <= 0) return 1;
  if (largest >= SANE_MIN && largest <= SANE_MAX) return 1;
  if (largest > SANE_MAX && largest <= CENTIMETRE_MAX) return 0.01;
  return FIT_SIZE / largest;
}

function specOf(obj: Readonly<SceneObject>): { metalness: number; roughness: number } | null {
  return obj.material ? { metalness: obj.material.metalness, roughness: obj.material.roughness } : null;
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
    const shared = Boolean(ref && 'kit' in ref);
    if (env.signal.aborted) {
      if (shared) freeShared(model);
      else disposeTree(model);
      checkAbort(env.signal);
    }
    const owns = new Map<THREE.Material, Own>();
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
      if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) fourInfluences(mesh as THREE.SkinnedMesh);
      for (const mat of materialsOf(mesh)) {
        if (materials.has(mat)) continue;
        materials.add(mat);
        if (strandKind(mat)) continue;
        const item = own(mat);
        if (!item) continue;
        owns.set(mat, item);
        for (const tex of [item.mat.map, item.mat.normalMap, item.mat.emissiveMap, item.mat.aoMap, item.metalnessMap, item.roughnessMap]) if (tex) tex.anisotropy = TEXTURE_ANISOTROPY;
        if (spec) apply(item, spec);
      }
    });
    for (const node of strip) node.removeFromParent();
    for (const mesh of meshes) layStrands(mesh);
    wearClothes(model, meshes);
    const parts = collectParts(model, meshes);
    const dress = new PartBinder(parts);
    const binderEnv = {
      mediaUrl: env.mediaUrl,
      requestRender: () => {
        dress.sync();
        env.requestRender();
      },
    };
    const binder = new MaterialBinder(binderEnv, Array.from(owns.keys()) as THREE.MeshStandardMaterial[]);
    binder.apply(obj.material);
    dress.apply(partsOf(obj));
    applyMorphs(meshes, morphsOf(obj));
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
      parts,
      morphs: collectMorphs(meshes),
      bounds: boundsOf(root, local),
      localBounds: () => local.clone(),
      update(next, keys) {
        if (keys.has('material')) {
          const now = specOf(next);
          for (const item of owns.values()) apply(item, now);
          binder.apply(next.material);
        }
        if (keys.has('data')) {
          dress.apply(partsOf(next));
          applyMorphs(meshes, morphsOf(next));
        }
        env.requestRender();
      },
      dispose: once(() => {
        entrance?.finish();
        built.tick = undefined;
        node.removeFromParent();
        letGo(model);
        model.removeFromParent();
        dress.dispose();
        binder.dispose();
        if (shared) freeShared(model);
        else disposeTree(model);
        for (const item of owns.values()) {
          for (const tex of [item.metalnessMap, item.roughnessMap]) {
            if (!tex || item.mat.metalnessMap === tex || item.mat.roughnessMap === tex) continue;
            if (shared) tex.dispose();
            else releaseTexture(tex);
          }
        }
        owns.clear();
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
