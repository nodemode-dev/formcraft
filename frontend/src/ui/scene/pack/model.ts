import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { download } from '../../viewers/download';
import { instantiate } from '../kit/util';
import { fileUrl } from './api';
import { normaliseCharacter } from './normalise';
import type { PackItem, PackKind } from './types';

const templates = new Map<string, Promise<THREE.Object3D>>();

async function parse(item: PackItem): Promise<THREE.Object3D> {
  const bytes = await download(fileUrl(item.id), () => undefined, new AbortController().signal);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const gltf = await loader.parseAsync(buffer, '');
  return gltf.scene;
}

function setUp(scene: THREE.Object3D, item: PackItem): THREE.Object3D {
  const holder = new THREE.Group();
  holder.name = 'PackSet';
  holder.add(scene);
  if (item.scale) scene.scale.multiplyScalar(item.scale);
  holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(holder);
  const centre = box.getCenter(new THREE.Vector3());
  scene.position.set(-centre.x, item.ground === 'min' ? -box.min.y : 0, -centre.z);
  scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh) mesh.frustumCulled = true;
  });
  holder.userData.keepMaterials = true;
  holder.updateMatrixWorld(true);
  return holder;
}

function build(item: PackItem): Promise<THREE.Object3D> {
  return parse(item).then((scene) => {
    if (item.kind === 'character') {
      const out = normaliseCharacter(scene, { rig: item.rig, facing: item.facing, height: item.height, scale: item.scale, hideNodes: item.hideNodes });
      out.root.userData.keepMaterials = true;
      return out.root;
    }
    return setUp(scene, item);
  });
}

export function packTemplate(item: PackItem): Promise<THREE.Object3D> {
  let got = templates.get(item.id);
  if (!got) {
    got = build(item);
    templates.set(item.id, got);
    got.catch(() => templates.delete(item.id));
  }
  return got;
}

export async function packModel(item: PackItem): Promise<THREE.Object3D> {
  return instantiate(await packTemplate(item));
}

export function forgetTemplates(): void {
  templates.clear();
}

const SIZE: Record<PackKind, [number, number, number]> = { character: [0.7, 1.75, 0.5], set: [8, 3, 8], sky: [1, 1, 1] };
const TEXT = 'Install the starter pack';

export function missingModel(kind: PackKind, name: string): THREE.Object3D {
  const [w, h, d] = SIZE[kind];
  const group = new THREE.Group();
  group.name = 'PackMissing';
  group.userData.packMissing = true;
  group.userData.keepMaterials = true;
  const geo = new THREE.BoxGeometry(w, h, d);
  geo.translate(0, h / 2, 0);
  const fill = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x8a94a8, transparent: true, opacity: 0.12, depthWrite: false }));
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: 0xaab4c8 }));
  group.add(fill, edges);
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 112;
  const g = canvas.getContext('2d');
  if (g) {
    g.fillStyle = 'rgba(24,28,38,0.86)';
    g.fillRect(0, 0, 512, 112);
    g.strokeStyle = 'rgba(170,180,200,0.8)';
    g.lineWidth = 3;
    g.strokeRect(2, 2, 508, 108);
    g.fillStyle = '#e8ecf4';
    g.textAlign = 'center';
    g.font = '600 38px system-ui, sans-serif';
    g.fillText(TEXT, 256, 50);
    g.font = '400 28px system-ui, sans-serif';
    g.fillStyle = '#aab4c8';
    g.fillText(name.length > 28 ? `${name.slice(0, 27)}...` : name, 256, 90);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, toneMapped: false }));
  const lift = Math.min(h, 3);
  sprite.scale.set(Math.min(w * 1.6, 2.4) * (kind === 'set' ? 1.8 : 1), (Math.min(w * 1.6, 2.4) * (kind === 'set' ? 1.8 : 1) * 112) / 512, 1);
  sprite.position.set(0, lift * 0.55, 0);
  sprite.renderOrder = 999;
  group.add(sprite);
  return group;
}
