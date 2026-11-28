import type { Color, Group, LoadingManager, Material, Mesh, Object3D, SkinnedMesh, Texture } from 'three';
import type { ClipMeta, RigKind } from '../../io/api-media-meta';

export interface ModelProbe { clips: ClipMeta[]; skinned: boolean; meshes: number; humanoid: boolean; rig: RigKind; bones: number }
export interface Converted extends ModelProbe { glb: Blob }

const DOT = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
const TEXTURE_WAIT_MS = 12000;
const MAX_TEXTURE = 4096;
const CM_TO_M = 0.01;

const wait = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));
const round = (n: number): number => (Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : 0);

export function normaliseBone(name: string): string {
  return name.replace(/^.*:/, '').replace(/^mixamorig/i, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function rigOf(names: readonly string[], skinned: boolean): { humanoid: boolean; rig: RigKind } {
  const unique = Array.from(new Set(names.filter((n) => n !== '')));
  if (!unique.length) return { humanoid: false, rig: 'none' };
  const norm = unique.map(normaliseBone);
  const has = (re: RegExp): boolean => norm.some((n) => re.test(n));
  const hits = [/hips|pelvis/, /spine|chest|torso/, /neck|head/, /arm|shoulder|clavicle/, /hand|wrist/, /leg|thigh|knee|calf|shin/, /foot|ankle|toe/].filter(has).length;
  const humanoid = unique.length >= 12 && hits >= 6;
  const mixamo = unique.some((n) => /mixamorig/i.test(n));
  const rigify = unique.some((n) => /^(def|org|mch)-/i.test(n));
  if (mixamo) return { humanoid, rig: 'mixamo' };
  if (rigify) return { humanoid, rig: 'rigify' };
  if (humanoid) return { humanoid, rig: 'humanoid' };
  return { humanoid, rig: skinned || unique.length > 1 ? 'custom' : 'none' };
}

interface GltfNode { name?: string; mesh?: number; skin?: number }
interface GltfJson {
  nodes?: GltfNode[];
  meshes?: unknown[];
  skins?: Array<{ joints?: number[] }>;
  accessors?: Array<{ max?: number[] }>;
  animations?: Array<{ name?: string; samplers?: Array<{ input: number }>; channels?: Array<{ target?: { node?: number } }> }>;
}

function probeJson(json: GltfJson): ModelProbe {
  const nodes = json.nodes ?? [];
  const meshes = nodes.length ? nodes.filter((n) => n.mesh !== undefined).length : (json.meshes?.length ?? 0);
  const skinned = nodes.some((n) => n.skin !== undefined && n.mesh !== undefined);
  const names = new Set<string>();
  let bones = 0;
  for (const skin of json.skins ?? []) {
    for (const j of skin.joints ?? []) {
      bones++;
      const name = nodes[j]?.name;
      if (name) names.add(name);
    }
  }
  const clips: ClipMeta[] = (json.animations ?? []).map((a, i) => {
    let seconds = 0;
    for (const s of a.samplers ?? []) seconds = Math.max(seconds, json.accessors?.[s.input]?.max?.[0] ?? 0);
    for (const c of a.channels ?? []) {
      const name = c.target?.node === undefined ? undefined : nodes[c.target.node]?.name;
      if (name && !(json.skins?.length)) names.add(name);
    }
    return { name: a.name && a.name !== '' ? a.name : `Clip ${i + 1}`, seconds: round(seconds) };
  });
  const found = rigOf(Array.from(names), skinned);
  return { clips, skinned, meshes, humanoid: found.humanoid, rig: found.rig, bones };
}

export async function probeGltf(file: Blob): Promise<ModelProbe> {
  const head = new DataView(await file.slice(0, 20).arrayBuffer());
  let text: string;
  if (head.byteLength >= 20 && head.getUint32(0, true) === 0x46546c67) {
    const length = head.getUint32(12, true);
    if (head.getUint32(16, true) !== 0x4e4f534a || length <= 0 || length > file.size) throw new Error('This file is not a readable GLB.');
    text = await file.slice(20, 20 + length).text();
  } else {
    text = await file.text();
  }
  let json: GltfJson;
  try {
    json = JSON.parse(text) as GltfJson;
  } catch {
    throw new Error('This file is not a readable glTF.');
  }
  return probeJson(json);
}

async function toBuffer(input: Blob | ArrayBuffer | Uint8Array): Promise<ArrayBuffer> {
  if (input instanceof Blob) return input.arrayBuffer();
  if (input instanceof Uint8Array) return input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength) as ArrayBuffer;
  return input;
}

const BINARY_HEAD = 'Kaydara FBX Binary';
const SPACED_PROPERTY = /^([ \t]*P:[^\n"]*(?:"[^"\n]*"[ \t]*,[ \t]*){4})([^"\n]*)$/gm;

function tidyAscii(buffer: ArrayBuffer): ArrayBuffer {
  const head = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, BINARY_HEAD.length));
  if (String.fromCharCode(...head) === BINARY_HEAD) return buffer;
  const text = new TextDecoder().decode(buffer);
  const tidy = text.replace(SPACED_PROPERTY, (_whole, lead: string, tail: string) => lead + tail.replace(/[ \t]+/g, ''));
  return tidy === text ? buffer : (new TextEncoder().encode(tidy).buffer as ArrayBuffer);
}

function texturesOf(root: Object3D): Set<Texture> {
  const found = new Set<Texture>();
  root.traverse((node) => {
    const mat = (node as Mesh).material as Material | Material[] | undefined;
    for (const m of Array.isArray(mat) ? mat : mat ? [mat] : []) {
      for (const value of Object.values(m)) {
        if (value && (value as Texture).isTexture === true) found.add(value as Texture);
      }
    }
  });
  return found;
}

function sourceOf(tex: Texture): string {
  const image = tex.image as { src?: string } | undefined;
  return typeof image?.src === 'string' ? image.src : '';
}

function usable(tex: Texture): boolean {
  const image = tex.image as HTMLImageElement | ImageBitmap | undefined;
  if (!image) return false;
  if (!(image instanceof HTMLImageElement)) return true;
  return image.src !== DOT && image.complete && image.naturalWidth > 0;
}

function textureWait(manager: LoadingManager, started: () => number): Promise<void> {
  if (started() === 0) return Promise.resolve();
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(resolve, TEXTURE_WAIT_MS);
    manager.onLoad = () => {
      window.clearTimeout(timer);
      resolve();
    };
  });
}

function keepLoaded(root: Object3D): void {
  const ok = new Map<Texture, boolean>();
  for (const tex of texturesOf(root)) ok.set(tex, usable(tex));
  root.traverse((node) => {
    const mat = (node as Mesh).material as Material | Material[] | undefined;
    for (const m of Array.isArray(mat) ? mat : mat ? [mat] : []) {
      const holder = m as unknown as Record<string, unknown>;
      for (const [key, value] of Object.entries(holder)) {
        if (value && (value as Texture).isTexture === true && ok.get(value as Texture) === false) holder[key] = null;
      }
    }
  });
}

function release(root: Object3D | null, blobs: Set<string>): void {
  if (!root) return;
  const seen = new Set<Texture>();
  root.traverse((node) => {
    const mesh = node as Mesh;
    mesh.geometry?.dispose();
    const skin = node as SkinnedMesh;
    skin.skeleton?.dispose();
    const mat = mesh.material as Material | Material[] | undefined;
    for (const m of Array.isArray(mat) ? mat : mat ? [mat] : []) {
      for (const value of Object.values(m)) if (value && (value as Texture).isTexture === true) seen.add(value as Texture);
      m.dispose();
    }
  });
  for (const tex of seen) {
    const src = sourceOf(tex);
    if (src.startsWith('blob:')) blobs.add(src);
    tex.dispose();
  }
  for (const url of blobs) URL.revokeObjectURL(url);
}

type Three = typeof import('three');

function standardise(three: Three, root: Object3D): void {
  const done = new Map<Material, Material>();
  const swap = (m: Material): Material => {
    if ((m as { isMeshStandardMaterial?: boolean }).isMeshStandardMaterial) return m;
    const old = m as Material & Partial<Record<'color' | 'emissive' | 'map' | 'emissiveMap' | 'normalMap' | 'aoMap' | 'alphaMap', unknown>>;
    if (!old.color) return m;
    let next = done.get(m);
    if (!next) {
      const made = new three.MeshStandardMaterial({ name: m.name ?? '', color: old.color as Color, map: (old.map as Texture | null) ?? null, opacity: m.opacity, transparent: m.transparent, side: m.side, alphaTest: m.alphaTest, roughness: 1, metalness: 0 });
      if (old.emissive) made.emissive.copy(old.emissive as Color);
      made.emissiveMap = (old.emissiveMap as Texture | null) ?? null;
      made.normalMap = (old.normalMap as Texture | null) ?? null;
      made.aoMap = (old.aoMap as Texture | null) ?? null;
      made.alphaMap = (old.alphaMap as Texture | null) ?? null;
      if (made.emissiveMap) made.emissive.set(0xffffff);
      done.set(m, made);
      next = made;
    }
    return next;
  };
  root.traverse((node) => {
    const mesh = node as Mesh;
    if (!mesh.isMesh) return;
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
  });
}

export async function fbxToGlb(input: Blob | ArrayBuffer | Uint8Array): Promise<Converted> {
  const buffer = tidyAscii(await toBuffer(input));
  await wait(0);
  const [three, loaders, exporters] = await Promise.all([import('three'), import('three/addons/loaders/FBXLoader.js'), import('three/addons/exporters/GLTFExporter.js')]);
  const blobs = new Set<string>();
  let started = 0;
  const manager = new three.LoadingManager();
  manager.setURLModifier((url) => {
    started++;
    if (url.startsWith('blob:')) blobs.add(url);
    return url.startsWith('blob:') || url.startsWith('data:') ? url : DOT;
  });
  const loader = new loaders.FBXLoader(manager);
  let group: Group | null = null;
  try {
    let loaded: Promise<void>;
    try {
      group = loader.parse(buffer, '');
      loaded = textureWait(manager, () => started);
    } catch {
      throw new Error('This FBX file could not be read.');
    }
    const root = group;
    let meshes = 0;
    let skinned = false;
    const bones: string[] = [];
    root.traverse((node) => {
      if ((node as Mesh).isMesh) meshes++;
      if ((node as SkinnedMesh).isSkinnedMesh) skinned = true;
      if ((node as { isBone?: boolean }).isBone) bones.push(node.name);
    });
    const clips: ClipMeta[] = root.animations.map((c, i) => ({ name: c.name && c.name !== '' ? c.name : `Clip ${i + 1}`, seconds: round(c.duration) }));
    if (meshes === 0 && bones.length === 0 && clips.length === 0) throw new Error('This FBX file has no model or animation in it.');
    const names = bones.length ? bones : Array.from(new Set(root.animations.flatMap((c) => c.tracks.map((t) => t.name.split('.')[0]))));
    const found = rigOf(names, skinned);
    const unit = Number((root.userData as { unitScaleFactor?: unknown }).unitScaleFactor) * CM_TO_M;
    if (Number.isFinite(unit) && unit > 0 && Math.abs(unit - 1) > 1e-6) root.scale.multiplyScalar(unit);
    root.updateMatrixWorld(true);
    root.traverse((node) => {
      node.userData = {};
    });
    await loaded;
    keepLoaded(root);
    standardise(three, root);
    for (const tex of texturesOf(root)) {
      const src = sourceOf(tex);
      if (src.startsWith('blob:')) blobs.add(src);
    }
    await wait(0);
    const exporter = new exporters.GLTFExporter();
    let out: ArrayBuffer;
    try {
      out = (await exporter.parseAsync(root, { binary: true, animations: root.animations, maxTextureSize: MAX_TEXTURE })) as ArrayBuffer;
    } catch {
      throw new Error('This FBX file could not be converted to GLB.');
    }
    return { glb: new Blob([out], { type: 'model/gltf-binary' }), clips, skinned, meshes, humanoid: found.humanoid, rig: found.rig, bones: bones.length };
  } finally {
    release(group, blobs);
  }
}

const NEUTRAL = 0xb4b4b4;
const NEUTRAL_ROUGHNESS = 0.8;

function neutral(three: Three, root: Object3D): void {
  const made = new Map<boolean, Material>();
  const pick = (painted: boolean): Material => {
    let m = made.get(painted);
    if (!m) {
      m = new three.MeshStandardMaterial({ color: painted ? 0xffffff : NEUTRAL, vertexColors: painted, roughness: NEUTRAL_ROUGHNESS, metalness: 0 });
      made.set(painted, m);
    }
    return m;
  };
  root.traverse((node) => {
    const mesh = node as Mesh;
    if (mesh.isMesh) mesh.material = pick(mesh.geometry.hasAttribute('color'));
  });
}

async function exportGlb(root: Object3D, fail: string): Promise<Blob> {
  const exporters = await import('three/addons/exporters/GLTFExporter.js');
  await wait(0);
  let out: ArrayBuffer;
  try {
    out = (await new exporters.GLTFExporter().parseAsync(root, { binary: true, maxTextureSize: MAX_TEXTURE })) as ArrayBuffer;
  } catch {
    throw new Error(fail);
  }
  return new Blob([out], { type: 'model/gltf-binary' });
}

const still = (meshes: number): ModelProbe => ({ clips: [], skinned: false, meshes, humanoid: false, rig: 'none', bones: 0 });

export async function objToGlb(input: Blob | ArrayBuffer | Uint8Array, mtl: string | null = null): Promise<Converted> {
  const text = new TextDecoder().decode(await toBuffer(input));
  await wait(0);
  const [three, loaders, materials] = await Promise.all([import('three'), import('three/addons/loaders/OBJLoader.js'), mtl === null ? null : import('three/addons/loaders/MTLLoader.js')]);
  const blobs = new Set<string>();
  let started = 0;
  const manager = new three.LoadingManager();
  manager.setURLModifier((url) => {
    started++;
    if (url.startsWith('blob:')) blobs.add(url);
    return url.startsWith('blob:') || url.startsWith('data:') ? url : DOT;
  });
  const loader = new loaders.OBJLoader(manager);
  let group: Group | null = null;
  try {
    let loaded: Promise<void>;
    try {
      if (materials && mtl !== null) {
        const creator = new materials.MTLLoader(manager).parse(mtl, '');
        creator.preload();
        loader.setMaterials(creator);
      }
      group = loader.parse(text);
      loaded = textureWait(manager, () => started);
    } catch {
      throw new Error('This OBJ file could not be read.');
    }
    const root = group;
    let meshes = 0;
    root.traverse((node) => {
      if ((node as Mesh).isMesh) meshes++;
    });
    if (meshes === 0) throw new Error('This OBJ file has no model in it.');
    await loaded;
    keepLoaded(root);
    if (mtl === null) neutral(three, root);
    else standardise(three, root);
    root.updateMatrixWorld(true);
    for (const tex of texturesOf(root)) {
      const src = sourceOf(tex);
      if (src.startsWith('blob:')) blobs.add(src);
    }
    return { glb: await exportGlb(root, 'This OBJ file could not be converted to GLB.'), ...still(meshes) };
  } finally {
    release(group, blobs);
  }
}

export async function stlToGlb(input: Blob | ArrayBuffer | Uint8Array): Promise<Converted> {
  const buffer = await toBuffer(input);
  await wait(0);
  const [three, loaders] = await Promise.all([import('three'), import('three/addons/loaders/STLLoader.js')]);
  let group: Group | null = null;
  try {
    let geometry;
    try {
      geometry = new loaders.STLLoader().parse(buffer);
    } catch {
      throw new Error('This STL file could not be read.');
    }
    group = new three.Group();
    group.add(new three.Mesh(geometry));
    if (!geometry.getAttribute('position')?.count) throw new Error('This STL file has no model in it.');
    neutral(three, group);
    group.updateMatrixWorld(true);
    return { glb: await exportGlb(group, 'This STL file could not be converted to GLB.'), ...still(1) };
  } finally {
    release(group, new Set());
  }
}

export type Convertible = 'fbx' | 'obj' | 'stl';

export function convertToGlb(input: Blob | ArrayBuffer | Uint8Array, format: Convertible): Promise<Converted> {
  return format === 'obj' ? objToGlb(input) : format === 'stl' ? stlToGlb(input) : fbxToGlb(input);
}
