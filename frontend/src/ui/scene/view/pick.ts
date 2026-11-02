import * as THREE from 'three';
import type { SceneSource } from '../../../engine/scene/types';
import { CONTENT_LAYER, EDITOR_LAYER } from '../contract';
import type { ObjectSync } from './objects';

export interface Hit {
  id: string | null;
  point: THREE.Vector3;
  kind: 'object' | 'ground' | 'origin';
  distance: number;
}

const FAR_GROUND = 400;

export class Picker {
  private readonly ray = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();

  constructor(
    private readonly camera: THREE.Camera,
    private readonly canvas: HTMLElement,
    private readonly sync: ObjectSync,
    private readonly source: SceneSource,
    private readonly ground: THREE.Object3D,
  ) {
    this.ray.params.Line = { threshold: 0.06 };
    this.ray.params.Points = { threshold: 0.06 };
  }

  private aim(clientX: number, clientY: number): boolean {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return false;
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.camera.updateMatrixWorld();
    this.ray.setFromCamera(this.ndc, this.camera);
    return true;
  }

  private shown(node: THREE.Object3D, stop: THREE.Object3D): boolean {
    let at: THREE.Object3D | null = node;
    while (at) {
      if (!at.visible) return false;
      if (at === stop) return true;
      at = at.parent;
    }
    return true;
  }

  private cast(content: boolean): Array<{ id: string; point: THREE.Vector3; distance: number }> {
    const out: Array<{ id: string; point: THREE.Vector3; distance: number }> = [];
    this.ray.layers.set(CONTENT_LAYER);
    if (!content) this.ray.layers.enable(EDITOR_LAYER);
    for (const id of this.sync.ids()) {
      const built = this.sync.builtOf(id);
      if (!built) continue;
      const obj = this.source.object(id);
      if (!obj || !obj.visible) continue;
      if (!this.shown(built.root, this.sync.content)) continue;
      const targets = built.pickTargets && built.pickTargets.length ? built.pickTargets : [built.root];
      for (const target of targets) {
        for (const hit of this.ray.intersectObject(target, true)) {
          if (!this.shown(hit.object, target)) continue;
          out.push({ id, point: hit.point.clone(), distance: hit.distance });
          break;
        }
      }
    }
    return out;
  }

  readonly surfaces = new Set<THREE.Object3D>();

  private castSurfaces(ray: THREE.Raycaster = this.ray): { point: THREE.Vector3; distance: number } | null {
    if (!this.surfaces.size) return null;
    ray.layers.set(CONTENT_LAYER);
    let best: { point: THREE.Vector3; distance: number } | null = null;
    for (const surface of this.surfaces) {
      for (const hit of ray.intersectObject(surface, true)) {
        if (!best || hit.distance < best.distance) best = { point: hit.point.clone(), distance: hit.distance };
        break;
      }
    }
    return best;
  }

  private floorBelow(x: number, y: number, z: number): THREE.Vector3 | null {
    const down = new THREE.Raycaster(new THREE.Vector3(x, y, z), new THREE.Vector3(0, -1, 0), 0, 60);
    return this.castSurfaces(down)?.point ?? null;
  }

  top(id: string): string {
    let at = id;
    for (let guard = 0; guard < 64; guard++) {
      const parent = this.source.object(at)?.parent;
      if (!parent || !this.source.object(parent)) break;
      at = parent;
    }
    return at;
  }

  pick(clientX: number, clientY: number): string | null {
    if (!this.aim(clientX, clientY)) return null;
    let best: { id: string; distance: number } | null = null;
    for (const hit of this.cast(false)) if (!best || hit.distance < best.distance) best = hit;
    return best ? this.top(best.id) : null;
  }

  hitAt(clientX: number, clientY: number): Hit {
    if (!this.aim(clientX, clientY)) return { id: null, point: new THREE.Vector3(), kind: 'origin', distance: 0 };
    let best: { id: string; point: THREE.Vector3; distance: number } | null = null;
    for (const hit of this.cast(true)) if (!best || hit.distance < best.distance) best = hit;
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.ground.position.y);
    const flat = this.ray.ray.intersectPlane(plane, new THREE.Vector3());
    const solid = this.castSurfaces();
    const floor = solid ? solid.point : flat && flat.distanceTo(this.ray.ray.origin) <= FAR_GROUND ? flat : null;
    if (best && (!floor || best.distance <= floor.distanceTo(this.ray.ray.origin))) {
      return { id: this.top(best.id), point: best.point, kind: 'object', distance: best.distance };
    }
    if (floor) return { id: null, point: floor, kind: 'ground', distance: floor.distanceTo(this.ray.ray.origin) };
    return { id: null, point: new THREE.Vector3(), kind: 'origin', distance: 0 };
  }

  lookPoint(distance: number): THREE.Vector3 {
    const origin = new THREE.Vector3().setFromMatrixPosition(this.camera.matrixWorld);
    const dir = this.camera.getWorldDirection(new THREE.Vector3());
    if (this.surfaces.size) {
      const flatDir = new THREE.Vector3(dir.x, 0, dir.z);
      if (flatDir.lengthSq() > 1e-6) {
        flatDir.normalize();
        const ahead = origin.clone().addScaledVector(flatDir, distance);
        const floor = this.floorBelow(ahead.x, origin.y, ahead.z) ?? this.floorBelow(origin.x, origin.y, origin.z);
        if (floor) return floor;
      }
    }
    if (dir.y < -0.02) {
      const t = -origin.y / dir.y;
      if (t > 0 && t <= FAR_GROUND) {
        const hit = origin.clone().addScaledVector(dir, Math.min(t, distance * 3));
        hit.y = 0;
        return hit;
      }
    }
    const flat = origin.clone().addScaledVector(dir, distance);
    flat.y = 0;
    return flat;
  }
}
