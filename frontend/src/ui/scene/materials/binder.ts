import * as THREE from 'three';
import { MAP_ROLES, type MapRole, type ObjectMaterial } from '../../../engine/scene/material';
import { acquireTexture, type TexHandle } from './textures';

type Std = THREE.MeshStandardMaterial;

const SLOT: Record<MapRole, 'map' | 'normalMap' | 'roughnessMap' | 'metalnessMap'> = { colorMap: 'map', normalMap: 'normalMap', roughnessMap: 'roughnessMap', metalnessMap: 'metalnessMap' };

interface Original {
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  roughnessMap: THREE.Texture | null;
  metalnessMap: THREE.Texture | null;
  emissive: THREE.Color;
  emissiveIntensity: number;
  opacity: number;
  transparent: boolean;
  depthWrite: boolean;
}

interface Slot {
  id: string;
  handle: TexHandle | null;
  run: number;
}

export interface BinderEnv {
  mediaUrl(id: string): string;
  requestRender(): void;
}

export class MaterialBinder {
  private readonly originals = new Map<Std, Original>();
  private readonly slots = new Map<MapRole, Slot>();
  private repeat: [number, number] = [1, 1];
  private dead = false;

  constructor(private readonly env: BinderEnv, private readonly targets: readonly Std[]) {
    for (const mat of targets) {
      this.originals.set(mat, {
        map: mat.map, normalMap: mat.normalMap, roughnessMap: mat.roughnessMap, metalnessMap: mat.metalnessMap,
        emissive: mat.emissive.clone(), emissiveIntensity: mat.emissiveIntensity,
        opacity: mat.opacity, transparent: mat.transparent, depthWrite: mat.depthWrite,
      });
    }
  }

  apply(spec: Readonly<ObjectMaterial> | undefined): void {
    if (this.dead) return;
    this.repeat = spec?.repeat ? [spec.repeat[0], spec.repeat[1]] : [1, 1];
    for (const [mat, o] of this.originals) {
      if (spec?.emissive && spec.emissiveStrength) {
        mat.emissive.set(spec.emissive);
        mat.emissiveIntensity = spec.emissiveStrength;
      } else {
        mat.emissive.copy(o.emissive);
        mat.emissiveIntensity = o.emissiveIntensity;
      }
      const opacity = spec?.opacity ?? null;
      const transparent = opacity !== null ? true : o.transparent;
      if (transparent !== mat.transparent) mat.needsUpdate = true;
      mat.opacity = opacity ?? o.opacity;
      mat.transparent = transparent;
      mat.depthWrite = opacity !== null ? opacity > 0.98 : o.depthWrite;
    }
    for (const role of MAP_ROLES) this.want(role, spec?.[role]?.$media ?? null);
    for (const [role, slot] of this.slots) {
      if (!slot.handle) continue;
      slot.handle.texture.repeat.set(this.repeat[0], this.repeat[1]);
      this.put(role, slot.handle.texture);
    }
    this.env.requestRender();
  }

  private want(role: MapRole, id: string | null): void {
    const slot = this.slots.get(role);
    if ((slot?.id ?? null) === id) return;
    if (!id) {
      if (slot) {
        slot.run++;
        this.put(role, null);
        slot.handle?.release();
        this.slots.delete(role);
      }
      return;
    }
    const next: Slot = slot ?? { id, handle: null, run: 0 };
    next.id = id;
    const run = ++next.run;
    this.slots.set(role, next);
    acquireTexture(this.env.mediaUrl(id), role === 'colorMap' ? 'color' : 'data').then(
      (handle) => {
        if (this.dead || next.run !== run || this.slots.get(role) !== next) {
          handle.release();
          return;
        }
        handle.texture.repeat.set(this.repeat[0], this.repeat[1]);
        const old = next.handle;
        next.handle = handle;
        this.put(role, handle.texture);
        old?.release();
        this.env.requestRender();
      },
      (err) => console.error('[scene] material map', id, err),
    );
  }

  private put(role: MapRole, texture: THREE.Texture | null): void {
    const key = SLOT[role];
    for (const [mat, o] of this.originals) {
      const value = texture ?? o[key];
      if ((mat[key] === null) !== (value === null)) mat.needsUpdate = true;
      mat[key] = value;
    }
  }

  dispose(): void {
    if (this.dead) return;
    this.dead = true;
    for (const [role, slot] of this.slots) {
      this.put(role, null);
      slot.handle?.release();
    }
    this.slots.clear();
  }
}
