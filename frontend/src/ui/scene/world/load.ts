import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { newObject } from '../../../engine/scene/objects';
import type { SceneEnvironment } from '../../../engine/scene/types';
import { mediaFileUrl } from '../../../io/api';
import { download } from '../../viewers/download';
import { CONTENT_LAYER, type Built, type KitApi } from '../contract';
import { splatBuilder } from '../objects/splat';

const FLIP = new THREE.Quaternion(0, 0, 1, 0);
const MAX_PANO_EDGE = 4096;

export interface Loaded {
  group: THREE.Group;
  splat: Built;
  collider: THREE.Group | null;
  pano: THREE.Texture | null;
  light: THREE.Texture | null;
}

function place(node: THREE.Object3D, env: SceneEnvironment): void {
  node.position.set(0, env.groundOffset, 0);
  node.scale.setScalar(env.scale);
}

function orient(node: THREE.Object3D, turn: boolean): void {
  node.quaternion.copy(turn ? FLIP : new THREE.Quaternion());
}

async function collider(env: SceneEnvironment, signal: AbortSignal): Promise<THREE.Group | null> {
  if (!env.collider) return null;
  const bytes = await download(mediaFileUrl(env.collider.$media), () => undefined, signal);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const gltf = await loader.parseAsync(buffer, '');
  const solid = new THREE.MeshBasicMaterial({ visible: false, side: THREE.DoubleSide });
  const root = new THREE.Group();
  root.name = 'collider';
  root.add(gltf.scene);
  gltf.scene.traverse((node) => {
    node.layers.set(CONTENT_LAYER);
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      for (const value of Object.values(mat)) if ((value as THREE.Texture | null)?.isTexture) (value as THREE.Texture).dispose();
      mat.dispose();
    }
    mesh.material = solid;
  });
  place(root, env);
  const lowest = (turn: boolean): number => {
    orient(root, turn);
    root.updateMatrixWorld(true);
    return Math.abs(new THREE.Box3().setFromObject(root).min.y);
  };
  const keep = lowest(true) <= lowest(false);
  orient(root, keep);
  root.updateMatrixWorld(true);
  return root;
}

async function panorama(
  env: SceneEnvironment,
  renderer: THREE.WebGLRenderer,
  signal: AbortSignal,
): Promise<{ pano: THREE.Texture; light: THREE.Texture } | null> {
  if (!env.pano) return null;
  const res = await fetch(mediaFileUrl(env.pano.$media), { signal });
  if (!res.ok) throw new Error('panorama');
  const blob = await res.blob();
  const opts = { imageOrientation: 'flipY', premultiplyAlpha: 'none' } as const;
  let bitmap = await createImageBitmap(blob, opts);
  if (bitmap.width > MAX_PANO_EDGE) {
    const k = MAX_PANO_EDGE / bitmap.width;
    const small = await createImageBitmap(blob, { ...opts, resizeWidth: MAX_PANO_EDGE, resizeHeight: Math.max(1, Math.round(bitmap.height * k)), resizeQuality: 'high' });
    bitmap.close();
    bitmap = small;
  }
  const pano = new THREE.Texture(bitmap);
  pano.flipY = false;
  pano.mapping = THREE.EquirectangularReflectionMapping;
  pano.colorSpace = THREE.SRGBColorSpace;
  pano.minFilter = THREE.LinearFilter;
  pano.generateMipmaps = false;
  pano.needsUpdate = true;
  const maker = new THREE.PMREMGenerator(renderer);
  const target = maker.fromEquirectangular(pano);
  maker.dispose();
  return { pano, light: target.texture };
}

export async function loadWorld(
  env: SceneEnvironment,
  parts: { renderer: THREE.WebGLRenderer; kit: KitApi; requestRender(): void; prepare(): Promise<void> },
  signal: AbortSignal,
): Promise<Loaded> {
  await parts.prepare();
  const fake = newObject('splat', { name: env.name, asset: env.asset, data: { fileName: env.name } });
  const splat = await splatBuilder.build(fake, { mediaUrl: mediaFileUrl, kit: parts.kit, signal, entrance: false, requestRender: parts.requestRender });
  const group = new THREE.Group();
  group.name = 'environment';
  place(splat.root, env);
  group.add(splat.root);
  let solid: THREE.Group | null = null;
  let sky: { pano: THREE.Texture; light: THREE.Texture } | null = null;
  try {
    solid = await collider(env, signal).catch((err) => {
      if (signal.aborted) throw err;
      console.error('[scene] collider', err);
      return null;
    });
    sky = await panorama(env, parts.renderer, signal).catch((err) => {
      if (signal.aborted) throw err;
      console.error('[scene] panorama', err);
      return null;
    });
  } catch (err) {
    splat.dispose();
    throw err;
  }
  if (solid) group.add(solid);
  return { group, splat, collider: solid, pano: sky?.pano ?? null, light: sky?.light ?? null };
}

export function disposeLoaded(loaded: Loaded): void {
  loaded.splat.dispose();
  loaded.pano?.dispose();
  loaded.light?.dispose();
  loaded.collider?.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) mesh.geometry.dispose();
  });
  loaded.group.removeFromParent();
}
