import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { getMedia, type Media } from '../../../io/api';
import { metaOf, patchMediaMeta, type MetaMedia } from '../../../io/api-media-meta';
import { importBlob } from '../../tools/hidden-import';
import { disposeTree } from '../../viewers/stage';
import type { SceneContext } from '../context';
import { loadGlb, measure } from './glb';

const WIDTH = 768;
const HEIGHT = 1024;
const FOV = 24;
const HEAD_SPAN = 0.32;
const HEAD_DROP = 0.15;
const HEAD_PAD = 1.5;
const HEAD_MID = 0.45;
const STORE = 'formcraft.portraits';

function headBoneY(root: THREE.Object3D): number | null {
  root.updateMatrixWorld(true);
  let y: number | null = null;
  const at = new THREE.Vector3();
  root.traverse((o) => {
    if (y === null && (o as THREE.Bone).isBone && /head/i.test(o.name) && !/end|top|neck/i.test(o.name)) y = o.getWorldPosition(at).y;
  });
  return y;
}

const flying = new Map<string, Promise<string>>();
const watched = new WeakSet<SceneContext>();

function remembered(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(STORE);
    const data = raw ? (JSON.parse(raw) as unknown) : null;
    return data && typeof data === 'object' ? (data as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function remember(key: string, id: string): void {
  try {
    window.localStorage.setItem(STORE, JSON.stringify({ ...remembered(), [key]: id }));
  } catch {
    return;
  }
}

async function exists(id: string): Promise<boolean> {
  try {
    return (await getMedia(id)).kind === 'image';
  } catch {
    return false;
  }
}

export function shoot(root: THREE.Object3D): Promise<Blob> {
  const scene = new THREE.Scene();
  scene.add(root);
  scene.add(new THREE.AmbientLight(0xffffff, 1.4));
  scene.add(new THREE.HemisphereLight(0xffffff, 0xd8d8d8, 1.6));
  const key = new THREE.DirectionalLight(0xffffff, 1.2);
  key.position.set(0.3, 0.6, 2);
  scene.add(key);
  const box = measure({ scene: root as THREE.Group, animations: [], skinned: [], bones: [] });
  if (box.isEmpty()) return Promise.reject(new Error('empty'));
  const size = box.getSize(new THREE.Vector3());
  const headY = headBoneY(root);
  const above = headY === null ? 0 : box.max.y - headY;
  const bounded = above > size.y * 0.04 && above < size.y * 0.7;
  const span = Math.max(1e-6, bounded ? above * HEAD_PAD : size.y * HEAD_SPAN);
  const dist = span / 2 / Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
  const centreY = bounded && headY !== null ? headY + above * HEAD_MID : box.max.y - size.y * HEAD_DROP;
  const centre = new THREE.Vector3((box.min.x + box.max.x) / 2, centreY, (box.min.z + box.max.z) / 2);
  const camera = new THREE.PerspectiveCamera(FOV, WIDTH / HEIGHT, dist / 50, dist * 20);
  camera.position.set(centre.x, centre.y, centre.z + dist + size.z / 2);
  camera.lookAt(centre);
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setSize(WIDTH, HEIGHT, false);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.render(scene, camera);
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      scene.remove(root);
      renderer.dispose();
      renderer.forceContextLoss();
      if (blob) resolve(blob);
      else reject(new Error('portrait'));
    }, 'image/png');
  });
}

async function fromMedia(media: MetaMedia): Promise<string> {
  const have = metaOf(media).referenceImageId;
  if (typeof have === 'string' && have && (await exists(have))) return have;
  const loaded = await loadGlb(media, new AbortController().signal);
  let blob: Blob;
  try {
    blob = await shoot(loaded.scene);
  } finally {
    disposeTree(loaded.scene);
  }
  const image = await importBlob(blob, `${media.name.replace(/\.[a-z0-9]{1,8}$/i, '')}-portrait.png`, { hidden: true });
  await setReference(media, image.id);
  return image.id;
}

export async function setReference(media: Pick<Media, 'id'>, imageId: string): Promise<void> {
  const fresh = (await getMedia(media.id)) as MetaMedia;
  await patchMediaMeta(media.id, { meta: { ...metaOf(fresh), referenceImageId: imageId } });
}

async function fromKit(ctx: SceneContext, kitId: string): Promise<string> {
  const saved = remembered()[kitId];
  if (saved && (await exists(saved))) return saved;
  const template = await ctx.kit.model(kitId);
  const copy = cloneSkinned(template);
  const blob = await shoot(copy);
  const image = await importBlob(blob, `${kitId.replace(/[^\w-]+/g, '-')}-portrait.png`, { hidden: true });
  remember(kitId, image.id);
  return image.id;
}

export function portraitFor(ctx: SceneContext, objectId: string): Promise<string> {
  const o = ctx.store.object(objectId);
  const asset = o?.asset;
  if (!o || !asset) return Promise.resolve('');
  const key = '$media' in asset ? asset.$media : asset.kit;
  let job = flying.get(key);
  if (!job) {
    job = (async () => {
      try {
        if ('$media' in asset) return await fromMedia((await getMedia(asset.$media)) as MetaMedia);
        return await fromKit(ctx, asset.kit);
      } catch {
        return '';
      }
    })();
    flying.set(key, job);
    void job.then((id) => {
      if (!id) flying.delete(key);
    });
  }
  return job;
}

export function watchPortraits(ctx: SceneContext): void {
  if (watched.has(ctx)) return;
  watched.add(ctx);
  const consider = async (id: string): Promise<void> => {
    const o = ctx.store.object(id);
    if (!o || o.kind !== 'model' || o.role !== 'character' || !o.asset) return;
    if (typeof o.data?.referenceImageId === 'string' && o.data.referenceImageId) return;
    if (!(await ctx.view.whenBuilt(id))) return;
    const image = await portraitFor(ctx, id);
    const now = ctx.store.object(id);
    if (image && now && !('$media' in (now.asset ?? { kit: '' })) && now.data?.referenceImageId !== image) {
      ctx.store.update(id, { data: { referenceImageId: image } }, { history: false });
    }
  };
  ctx.store.on('added', (id) => void consider(id));
  ctx.store.on('reset', () => {
    for (const o of ctx.store.doc.objects) void consider(o.id);
  });
}
