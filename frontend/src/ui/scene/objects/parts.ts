import * as THREE from 'three';
import { MAX_PARTS, type MorphWeights, type PartLook, type PartLooks } from '../../../engine/scene/character';
import type { ModelPart, MorphSet } from '../contract';
import { asStrands } from './strands';

type Mat = THREE.Material & Partial<Pick<THREE.MeshStandardMaterial, 'color' | 'metalness' | 'roughness' | 'metalnessMap' | 'roughnessMap'>>;

const LOOK_KEYS = ['color', 'metalness', 'roughness', 'opacity'] as const;

export const REST_MORPHS = 'restMorphs';

const listOf = (mesh: THREE.Mesh): THREE.Material[] => (Array.isArray(mesh.material) ? mesh.material : [mesh.material]);
const wears = (look: PartLook | undefined): boolean => !!look && LOOK_KEYS.some((k) => look[k] !== undefined);

function label(mesh: THREE.Mesh, model: THREE.Object3D): string {
  if (listOf(mesh).every((m) => m?.name.toLowerCase() === 'skin')) return 'Skin';
  const own = typeof mesh.userData.name === 'string' ? mesh.userData.name : mesh.name;
  if (own) return own.replace(/_/g, ' ').trim();
  const parent = mesh.parent && mesh.parent !== model ? mesh.parent.name : '';
  return parent.replace(/_/g, ' ').trim();
}

export function collectParts(model: THREE.Object3D, meshes: readonly THREE.Mesh[]): ModelPart[] {
  const out: ModelPart[] = [];
  const taken = new Set<string>();
  for (const mesh of meshes) {
    if (out.length >= MAX_PARTS) break;
    const stem = mesh.name || mesh.parent?.name || 'part';
    let key = stem;
    for (let n = 2; taken.has(key); n++) key = `${stem}#${n}`;
    taken.add(key);
    out.push({ key, label: label(mesh, model) || `Part ${out.length + 1}`, meshes: [mesh] });
  }
  return out;
}

export class PartBinder {
  private readonly base = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
  private readonly own = new Map<THREE.Mesh, THREE.Material[]>();
  private looks: PartLooks = {};

  constructor(private readonly parts: readonly ModelPart[]) {
    for (const part of parts) for (const mesh of part.meshes) this.base.set(mesh, mesh.material);
  }

  apply(looks: PartLooks): void {
    this.looks = looks;
    for (const part of this.parts) {
      const look = looks[part.key];
      for (const mesh of part.meshes) {
        mesh.visible = look?.visible !== false;
        if (wears(look)) this.dress(mesh, look as PartLook);
        else this.strip(mesh);
      }
    }
  }

  sync(): void {
    if (this.own.size) this.apply(this.looks);
  }

  private dress(mesh: THREE.Mesh, look: PartLook): void {
    const base = this.base.get(mesh);
    if (!base) return;
    const from = Array.isArray(base) ? base : [base];
    let own = this.own.get(mesh);
    if (!own) {
      own = from.map((m) => m.clone());
      this.own.set(mesh, own);
      mesh.material = Array.isArray(base) ? own : own[0];
    }
    own.forEach((m, i) => {
      const mat = m as Mat;
      mat.copy(from[i]);
      asStrands(mat);
      if (look.color !== undefined && mat.color) mat.color.set(look.color);
      if (look.metalness !== undefined && mat.metalness !== undefined) {
        mat.metalness = look.metalness;
        mat.metalnessMap = null;
      }
      if (look.roughness !== undefined && mat.roughness !== undefined) {
        mat.roughness = look.roughness;
        mat.roughnessMap = null;
      }
      if (look.opacity !== undefined) {
        mat.opacity = look.opacity;
        mat.transparent = look.opacity < 1 || from[i].transparent;
        mat.depthWrite = look.opacity > 0.98 ? from[i].depthWrite : false;
      }
      mat.needsUpdate = true;
    });
  }

  private strip(mesh: THREE.Mesh): void {
    const own = this.own.get(mesh);
    if (!own) return;
    mesh.material = this.base.get(mesh) as THREE.Material | THREE.Material[];
    this.own.delete(mesh);
    for (const m of own) m.dispose();
  }

  dispose(): void {
    for (const mesh of Array.from(this.own.keys())) this.strip(mesh);
    this.base.clear();
  }
}

export function baseColour(part: ModelPart): string {
  for (const mesh of part.meshes) for (const m of listOf(mesh)) {
    const color = (m as Mat).color;
    if (color) return `#${color.getHexString()}`;
  }
  return '#ffffff';
}

export function collectMorphs(meshes: readonly THREE.Mesh[]): MorphSet | null {
  const names = new Set<string>();
  for (const mesh of meshes) for (const name of Object.keys(mesh.morphTargetDictionary ?? {})) names.add(name);
  return names.size ? { names: Array.from(names) } : null;
}

export function applyMorphs(meshes: readonly THREE.Mesh[], weights: MorphWeights): void {
  for (const mesh of meshes) {
    const { morphTargetDictionary: at, morphTargetInfluences: values } = mesh;
    if (!at || !values) continue;
    const file = (mesh.userData.fileMorphs ??= values.slice()) as number[];
    for (let i = 0; i < values.length; i++) values[i] = file[i] ?? 0;
    for (const [name, w] of Object.entries(weights)) if (at[name] !== undefined) values[at[name]] = w;
    mesh.userData[REST_MORPHS] = values.slice();
  }
}
