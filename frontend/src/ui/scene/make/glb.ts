import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { mediaFileUrl, type Media } from '../../../io/api';
import { importModelFile, patchMediaMeta, type MediaMeta, type MediaRole, type MetaMedia } from '../../../io/api-media-meta';
import { download } from '../../viewers/download';
import { disposeTree } from '../../viewers/stage';
import { fitHumanoid } from './autorig';
import { applyRemap, planRemap } from './names';

export interface Loaded {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
  skinned: THREE.SkinnedMesh[];
  bones: THREE.Bone[];
}

const SANE_MIN = 0.05;
const SANE_MAX = 60;
const CENTIMETRE_MAX = 600;
const FIT_SIZE = 2;

export function fitFactor(largest: number): number {
  if (!Number.isFinite(largest) || largest <= 0) return 1;
  if (largest >= SANE_MIN && largest <= SANE_MAX) return 1;
  if (largest > SANE_MAX && largest <= CENTIMETRE_MAX) return 0.01;
  return FIT_SIZE / largest;
}

export async function loadGlb(media: Pick<Media, 'id'>, signal: AbortSignal): Promise<Loaded> {
  const url = mediaFileUrl(media.id);
  const bytes = await download(url, () => undefined, signal);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(bytes.buffer as ArrayBuffer, THREE.LoaderUtils.extractUrlBase(url));
  const skinned: THREE.SkinnedMesh[] = [];
  const set = new Set<THREE.Bone>();
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((node) => {
    const mesh = node as THREE.SkinnedMesh;
    if (mesh.isSkinnedMesh) {
      skinned.push(mesh);
      for (const b of mesh.skeleton.bones) set.add(b);
    }
  });
  return { scene: gltf.scene, animations: gltf.animations ?? [], skinned, bones: [...set] };
}

export function measure(loaded: Loaded): THREE.Box3 {
  loaded.scene.updateMatrixWorld(true);
  const box = new THREE.Box3();
  loaded.scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!mesh.isMesh) return;
    const sk = mesh as THREE.SkinnedMesh;
    if (sk.isSkinnedMesh) {
      sk.skeleton.update();
      sk.computeBoundingBox();
      if (sk.boundingBox) box.union(sk.boundingBox.clone().applyMatrix4(sk.matrixWorld));
      return;
    }
    mesh.geometry.computeBoundingBox();
    if (mesh.geometry.boundingBox) box.union(mesh.geometry.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
  });
  return box;
}

export async function exportGlb(root: THREE.Object3D, animations: THREE.AnimationClip[] = []): Promise<Blob> {
  const out = await new GLTFExporter().parseAsync(root, { binary: true, onlyVisible: false, animations });
  return new Blob([out as ArrayBuffer], { type: 'model/gltf-binary' });
}

export async function saveCharacter(blob: Blob, name: string, rig: 'humanoid' | 'custom', clips: MediaMeta['clips'] = []): Promise<MetaMedia> {
  const item = await importModelFile(blob, name, { hidden: false });
  const role: MediaRole = 'character';
  const meta: MediaMeta = { rig, clips };
  return patchMediaMeta(item.id, { role, meta }).catch(() => ({ ...item, role, meta }));
}

export type RigPlan =
  | { kind: 'provider'; media: Media; renamed: number }
  | { kind: 'fitted'; media: Media; turned: boolean; armsFound: boolean }
  | { kind: 'failed'; reason: string };

export async function readyCharacter(source: MetaMedia, loaded: Loaded, height: number, label: string, forceFit: boolean): Promise<RigPlan> {
  if (!forceFit && loaded.skinned.length > 0) {
    const remap = planRemap(loaded.bones);
    if (!remap.complete) return { kind: 'provider', media: source, renamed: 0 };
    {
      if (remap.changes === 0) return { kind: 'provider', media: source, renamed: 0 };
      const clips = applyRemap(loaded.scene, loaded.animations, remap);
      loaded.scene.updateMatrixWorld(true);
      const blob = await exportGlb(loaded.scene, clips);
      const saved = await saveCharacter(blob, `${label}.glb`, 'humanoid', clips.map((c) => ({ name: c.name, seconds: c.duration })));
      return { kind: 'provider', media: saved, renamed: remap.changes };
    }
  }
  const fit = fitHumanoid(loaded.scene, { height });
  if (!fit) return { kind: 'failed', reason: 'The model does not look like a figure standing upright.' };
  try {
    const blob = await exportGlb(fit.root);
    const saved = await saveCharacter(blob, `${label}.glb`, 'humanoid');
    return { kind: 'fitted', media: saved, turned: fit.turned, armsFound: fit.armsFound };
  } finally {
    disposeTree(fit.root);
  }
}
