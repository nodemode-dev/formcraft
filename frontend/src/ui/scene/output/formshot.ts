import * as THREE from 'three';
import { characterOf } from '../../../engine/scene/character';
import type { ObjectKind, SceneObject } from '../../../engine/scene/types';
import { sendToShot, type ShotReport } from '../../../io/api-bodies';
import { t } from '../../i18n';
import { filesFor } from '../chrome/files';
import type { SceneContext } from '../context';
import { CONTENT_LAYER } from '../contract';
import { SOFT } from '../objects/strands';

const SKIP: ReadonlySet<ObjectKind> = new Set<ObjectKind>(['light', 'camera', 'group', 'water', 'splat']);
const MAX_TEXTURE = 2048;
const SENSOR_MM = 36;
const CHUNK = 0x8000;
const SAME_COLOR = 2e-3;

interface Part {
  key: string;
  name: string;
  matrix: number[];
  mesh: Record<string, string>;
  material: Record<string, unknown>;
}

function base64(data: Float32Array | Uint32Array): string {
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  let text = '';
  for (let at = 0; at < bytes.length; at += CHUNK) text += String.fromCharCode(...bytes.subarray(at, at + CHUNK));
  return btoa(text);
}

function shown(node: THREE.Object3D): boolean {
  for (let at: THREE.Object3D | null = node; at; at = at.parent) if (!at.visible) return false;
  return true;
}

function pngOf(map: THREE.Texture): string | null {
  const image = map.image as (CanvasImageSource & { width?: number; height?: number }) | null;
  if (!image?.width || !image.height) return null;
  const k = Math.min(1, MAX_TEXTURE / Math.max(image.width, image.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.width * k));
  canvas.height = Math.max(1, Math.round(image.height * k));
  try {
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png').split(',')[1] ?? null;
  } catch {
    return null;
  }
}

const unit = (v: number): number => Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));

/** Tells the triangles of a body's base layer, which FormShot gets as a part of its own: it takes one colour a part. */
function layerOf(mesh: THREE.Mesh): ((corners: readonly number[]) => boolean) | null {
  const layer = (mesh.material as THREE.MeshStandardMaterial).userData.layer as unknown;
  const color = mesh.geometry.getAttribute('color');
  if (!Array.isArray(layer) || !color) return null;
  return (corners) => corners.every((v) => layer.every((c, k) => Math.abs(color.getComponent(v, k) - Number(c)) < SAME_COLOR));
}

function shapeOf(mesh: THREE.Mesh, origin: THREE.Vector3, map: THREE.Texture | null, keep: ((corners: readonly number[]) => boolean) | null): { mesh: Record<string, string>; tint: [number, number, number] } | null {
  const { geometry } = mesh;
  const position = geometry.getAttribute('position');
  if (!position) return null;
  const index = geometry.getIndex();
  const all = index ? Array.from(index.array) : Array.from({ length: position.count }, (_, i) => i);
  const corners = keep ? all.filter((_, i) => keep(all.slice(i - (i % 3), i - (i % 3) + 3))) : all;
  const usable = corners.length - (corners.length % 3);
  if (!usable) return null;
  const flipped = mesh.matrixWorld.determinant() < 0;
  const at = new Int32Array(position.count).fill(-1);
  const order: number[] = [];
  const indices = new Uint32Array(usable);
  for (let i = 0; i < usable; i++) {
    const from = flipped && i % 3 !== 0 ? corners[i + (i % 3 === 1 ? 1 : -1)] : corners[i];
    if (at[from] < 0) {
      at[from] = order.length;
      order.push(from);
    }
    indices[i] = at[from];
  }
  const skinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh ? (mesh as THREE.SkinnedMesh) : null;
  const normal = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  const color = (mesh.material as THREE.MeshStandardMaterial).vertexColors ? geometry.getAttribute('color') : undefined;
  const points = new Float32Array(order.length * 3);
  const normals = normal ? new Float32Array(order.length * 3) : null;
  const uvs = uv ? new Float32Array(order.length * 2) : null;
  const tint: [number, number, number] = [0, 0, 0];
  const p = new THREE.Vector3();
  const n = new THREE.Vector4();
  const w = new THREE.Vector2();
  const turn = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  map?.updateMatrix();
  order.forEach((from, to) => {
    mesh.getVertexPosition(from, p);
    p.applyMatrix4(mesh.matrixWorld).sub(origin).toArray(points, to * 3);
    if (normal && normals) {
      n.set(normal.getX(from), normal.getY(from), normal.getZ(from), 0);
      if (skinned) skinned.applyBoneTransform(from, n);
      p.set(n.x, n.y, n.z).applyMatrix3(turn).normalize();
      if (p.lengthSq() < 0.5) p.set(0, 1, 0);
      p.toArray(normals, to * 3);
    }
    if (uv && uvs) {
      w.set(uv.getX(from), uv.getY(from));
      if (map) w.applyMatrix3(map.matrix);
      if (map?.flipY) w.y = 1 - w.y;
      w.toArray(uvs, to * 2);
    }
    if (color) {
      tint[0] += color.getX(from);
      tint[1] += color.getY(from);
      tint[2] += color.getZ(from);
    }
  });
  const share = color ? order.length : 0;
  const out: Record<string, string> = { positions: base64(points), indices: base64(indices) };
  if (normals) out.normals = base64(normals);
  if (uvs) out.uvs = base64(uvs);
  return { mesh: out, tint: share ? [tint[0] / share, tint[1] / share, tint[2] / share] : [1, 1, 1] };
}

function lookOf(mesh: THREE.Mesh, name: string, tint: readonly [number, number, number], skin: boolean, map: string | null): Record<string, unknown> {
  const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
  const color = mat.color ?? new THREE.Color(1, 1, 1);
  const base = [unit(color.r * tint[0]), unit(color.g * tint[1]), unit(color.b * tint[2])];
  const roughness = unit(mat.roughness ?? 0.6);
  const out: Record<string, unknown> = skin
    ? { name, type: 'skin', base_color: base, roughness, surface: { subsurface_color: base, subsurface_weight: 0 } }
    : { name, base_color: base, metallic: unit(mat.metalness ?? 0), roughness, opacity: unit(mat.opacity ?? 1) };
  const glow = mat.emissive ? mat.emissive.clone().multiplyScalar(mat.emissiveIntensity ?? 1) : null;
  if (!skin && glow && glow.r + glow.g + glow.b > 1e-4) out.emission = [glow.r, glow.g, glow.b];
  if (map) out.textures = { base_color: { data: map } };
  return out;
}

function gather(ctx: SceneContext, o: Readonly<SceneObject>, pictures: Map<THREE.Texture, string | null>, box: THREE.Box3): Part[] {
  const root = ctx.view.builtFor(o.id)?.root;
  if (!root || !shown(root)) return [];
  root.updateWorldMatrix(true, true);
  const others = new Set(ctx.store.doc.objects.filter((x) => x.id !== o.id).map((x) => ctx.view.sync.rootOf(x.id)));
  const origin = new THREE.Vector3().setFromMatrixPosition(root.matrixWorld);
  const made = characterOf(o) !== null;
  const out: Part[] = [];
  const taken = new Set<string>();
  const walk = (node: THREE.Object3D): void => {
    if (node !== root && others.has(node)) return;
    const mesh = node as THREE.Mesh;
    if (mesh.isMesh && !mesh.userData[SOFT] && !Array.isArray(mesh.material) && mesh.layers.isEnabled(CONTENT_LAYER) && shown(mesh)) {
      const mat = mesh.material as THREE.MeshStandardMaterial;
      const map = mat.map ?? null;
      if (map && !pictures.has(map)) pictures.set(map, pngOf(map));
      const picture = map ? (pictures.get(map) ?? null) : null;
      const layer = layerOf(mesh);
      const shape = shapeOf(mesh, origin, map, layer && ((corners) => !layer(corners)));
      const worn = layer && shapeOf(mesh, origin, map, layer);
      if (worn) {
        const name = `${o.name} base layer`;
        out.push({ key: `${o.id}:${mesh.name || 'mesh'}:layer`, name, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, origin.x, origin.y, origin.z, 1], mesh: worn.mesh, material: lookOf(mesh, name, worn.tint, false, null) });
      }
      if (shape) {
        const stem = mesh.name || 'mesh';
        let key = stem;
        for (let n = 2; taken.has(key); n++) key = `${stem}#${n}`;
        taken.add(key);
        const skin = made && mat.name.toLowerCase() === 'skin';
        const name = skin ? `${o.name} skin` : out.length || mesh.name ? `${o.name} ${key}` : o.name;
        out.push({ key: `${o.id}:${key}`, name, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, origin.x, origin.y, origin.z, 1], mesh: shape.mesh, material: lookOf(mesh, name, shape.tint, skin, picture) });
        box.expandByPoint(origin);
      }
    }
    for (const child of node.children) walk(child);
  };
  walk(root);
  return out;
}

function cameraOf(ctx: SceneContext, box: THREE.Box3): Record<string, unknown> {
  const { camera } = ctx.view;
  camera.updateWorldMatrix(true, false);
  const at = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const ahead = camera.getWorldDirection(new THREE.Vector3());
  const depth = Math.max(0.5, box.isEmpty() ? 3 : box.getCenter(new THREE.Vector3()).sub(at).dot(ahead));
  const half = Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV()) / 2) * camera.aspect;
  return { position: at.toArray(), target: at.clone().addScaledVector(ahead, depth).toArray(), focal_length_mm: Math.min(1000, Math.max(4, SENSOR_MM / (2 * half))), sensor_width_mm: SENSOR_MM };
}

export async function sendScene(ctx: SceneContext, only: string | null): Promise<ShotReport> {
  await ctx.view.settled();
  const { store } = ctx;
  const carried = (id: string): boolean => {
    const link = store.object(id)?.data?.attach as { of?: unknown } | undefined;
    const hand = store.object(id)?.data?.hand as { of?: unknown } | undefined;
    return link?.of === only || hand?.of === only;
  };
  const inside = only ? new Set([only, ...store.descendants(only).map((o) => o.id)]) : null;
  const objects = store.doc.objects.filter((o) => !SKIP.has(o.kind) && (!inside || inside.has(o.id) || carried(o.id)));
  const pictures = new Map<THREE.Texture, string | null>();
  const box = new THREE.Box3();
  const parts = objects.flatMap((o) => gather(ctx, o, pictures, box));
  if (!parts.length) throw new Error(t('There is nothing visible to send.'));
  const files = filesFor(ctx);
  return sendToShot({ source: files.id ?? 'unsaved', label: `${t('From formcraft')}: ${files.name}`.slice(0, 200), parts, camera: cameraOf(ctx, box), complete: only === null });
}

let sending = false;

export async function sendFromWindow(ctx: SceneContext, only: string | null): Promise<void> {
  if (sending) return;
  sending = true;
  ctx.toast(t('Sending to FormShot. It may ask you to allow this.'), 'info', { key: 'scene-formshot', ms: 0 });
  try {
    const done = await sendScene(ctx, only);
    ctx.toast(t('FormShot has the scene as you see it here.'), 'success', { key: 'scene-formshot' });
    if (done.warnings.length) console.info('[scene] FormShot', done.warnings);
  } catch (err) {
    ctx.toast(err instanceof Error ? err.message : t('The scene could not be sent.'), 'warning', { key: 'scene-formshot', ms: 9000 });
  } finally {
    sending = false;
  }
}
