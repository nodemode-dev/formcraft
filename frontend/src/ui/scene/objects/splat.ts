import * as THREE from 'three';
import type { SplatFileType, SplatMesh } from '@sparkjsdev/spark';
import { EDITOR_LAYER, type Builder } from '../contract';
import type { SceneObject } from '../../../engine/scene/types';
import { download } from '../../viewers/download';
import { boundsOf, checkAbort, hitMesh, loadError, MESSAGES, type ObjectBuilt, once, SELECTION_ONLY, unpickable } from './common';
import { advance, createEntrance } from './entrance';
import { LOAD_GUARD_MS, SELECT_COLOR } from './palette';
import { mediaId } from './plane';

type Spark = typeof import('@sparkjsdev/spark');
type Kind = 'spz' | 'ply' | 'splat' | 'ksplat' | 'sog';

const SAMPLES = 80000;
const TRIM = 0.02;
const KINDS: readonly Kind[] = ['spz', 'ply', 'splat', 'ksplat', 'sog'];

function typeOf(spark: Spark, kind: Kind): SplatFileType {
  const table: Record<Kind, SplatFileType> = {
    spz: spark.SplatFileType.SPZ,
    ply: spark.SplatFileType.PLY,
    splat: spark.SplatFileType.SPLAT,
    ksplat: spark.SplatFileType.KSPLAT,
    sog: spark.SplatFileType.PCSOGSZIP,
  };
  return table[kind];
}

function hinted(obj: Readonly<SceneObject>): Kind | null {
  const raw = obj.data?.format ?? obj.data?.fileName;
  if (typeof raw !== 'string') return null;
  const text = raw.toLowerCase();
  const ext = text.includes('.') ? text.slice(text.lastIndexOf('.') + 1) : text;
  return KINDS.find((k) => k === ext) ?? null;
}

function sniffed(bytes: Uint8Array): Kind {
  if (bytes.length > 3 && bytes[0] === 0x70 && bytes[1] === 0x6c && bytes[2] === 0x79) return 'ply';
  if (bytes.length > 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) return 'spz';
  if (bytes.length > 3 && bytes[0] === 0x50 && bytes[1] === 0x4b) return 'sog';
  return bytes.length % 32 === 0 ? 'splat' : 'ksplat';
}

function trimmedBounds(mesh: SplatMesh, count: number): THREE.Box3 {
  const stride = Math.max(1, Math.ceil(count / SAMPLES));
  const size = Math.ceil(count / stride);
  const xs = new Float32Array(size);
  const ys = new Float32Array(size);
  const zs = new Float32Array(size);
  let used = 0;
  mesh.forEachSplat((index, centre) => {
    if (index % stride !== 0 || used >= size) return;
    xs[used] = centre.x;
    ys[used] = centre.y;
    zs[used] = centre.z;
    used++;
  });
  const cut = used > 60 ? Math.floor(used * TRIM) : 0;
  const span = (values: Float32Array): [number, number] => {
    const sorted = values.subarray(0, used).sort();
    return [sorted[cut], sorted[used - 1 - cut]];
  };
  const [x0, x1] = span(xs);
  const [y0, y1] = span(ys);
  const [z0, z1] = span(zs);
  return new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));
}

async function create(spark: Spark, obj: Readonly<SceneObject>, bytes: Uint8Array): Promise<SplatMesh> {
  const kind = hinted(obj) ?? sniffed(bytes);
  const name = typeof obj.data?.fileName === 'string' ? obj.data.fileName : obj.name;
  const mesh = new spark.SplatMesh({ fileBytes: bytes, fileType: typeOf(spark, kind), fileName: name, editable: false, raycastable: false });
  let timer = 0;
  const guard = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => reject(new Error('timeout')), LOAD_GUARD_MS);
  });
  try {
    await Promise.race([mesh.initialized, guard]);
  } catch (err) {
    mesh.dispose();
    throw err;
  } finally {
    window.clearTimeout(timer);
  }
  return mesh;
}

export const splatBuilder: Builder = {
  kind: 'splat',
  async build(obj, env) {
    const id = mediaId(obj);
    if (!id) throw new Error(MESSAGES.world);
    let mesh: SplatMesh;
    let count = 0;
    try {
      const spark = await import('@sparkjsdev/spark');
      const bytes = await download(env.mediaUrl(id), () => undefined, env.signal);
      checkAbort(env.signal);
      mesh = await create(spark, obj, bytes);
      count = mesh.packedSplats?.numSplats ?? mesh.extSplats?.numSplats ?? 0;
      if (count <= 0) {
        mesh.dispose();
        throw new Error(MESSAGES.world);
      }
    } catch {
      throw loadError(env.signal, MESSAGES.world);
    }
    if (env.signal.aborted) {
      mesh.dispose();
      checkAbort(env.signal);
    }
    const holder = new THREE.Object3D();
    holder.quaternion.set(0, 0, 1, 0);
    holder.updateMatrix();
    holder.add(mesh);
    const node = new THREE.Object3D();
    node.add(holder);
    const root = new THREE.Object3D();
    root.add(node);
    const local = trimmedBounds(mesh, count).applyMatrix4(holder.matrix);
    const size = local.getSize(new THREE.Vector3());
    const centre = local.getCenter(new THREE.Vector3());
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1));
    const outline = new THREE.LineSegments(edges, new THREE.LineBasicMaterial({ color: SELECT_COLOR, transparent: true, depthTest: false, toneMapped: false }));
    outline.renderOrder = 10;
    outline.visible = false;
    outline.userData[SELECTION_ONLY] = true;
    unpickable(outline);
    const proxy = hitMesh(new THREE.BoxGeometry(1, 1, 1), THREE.BackSide);
    for (const part of [outline, proxy]) {
      part.layers.set(EDITOR_LAYER);
      part.position.copy(centre);
      part.scale.set(Math.max(size.x, 1e-3), Math.max(size.y, 1e-3), Math.max(size.z, 1e-3));
      node.add(part);
    }
    let entrance = createEntrance(env, {
      node,
      kind: 'settle',
      box: local,
      fade: (alpha) => {
        mesh.opacity = alpha;
      },
    });
    const built: ObjectBuilt = {
      root,
      helpers: [outline],
      pickTargets: [proxy],
      bounds: boundsOf(root, local),
      localBounds: () => local.clone(),
      dispose: once(() => {
        entrance?.finish();
        built.tick = undefined;
        holder.remove(mesh);
        mesh.dispose();
        edges.dispose();
        (outline.material as THREE.Material).dispose();
        proxy.geometry.dispose();
        (proxy.material as THREE.Material).dispose();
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
