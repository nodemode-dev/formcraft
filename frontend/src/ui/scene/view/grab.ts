import * as THREE from 'three';
import type { Transform } from '../../../engine/scene/types';
import { t } from '../../i18n';
import { SNAP_STEP, type Gestures } from './gizmo';

export type GrabAxis = 'x' | 'y' | 'z';

export interface GrabState {
  axis: GrabAxis | null;
  exclude: boolean;
}

export interface GrabDeps {
  canvas: HTMLElement;
  camera: THREE.Camera;
  gestures: Gestures;
  snapping(): boolean;
  nodeOf(id: string): THREE.Object3D | null;
  transformOf(id: string): Transform | null;
  hold(id: string | null): void;
  changed(): void;
  active(on: boolean): void;
  state(state: GrabState): void;
}

const AXES: Record<GrabAxis, THREE.Vector3> = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };
const CODES: Record<string, GrabAxis> = { KeyX: 'x', KeyY: 'y', KeyZ: 'z' };

export class Grab {
  private id: string | null = null;
  private node: THREE.Object3D | null = null;
  private begin0: Transform | null = null;
  private startWorld = new THREE.Vector3();
  private plane = new THREE.Plane();
  private ref: THREE.Vector3 | null = null;
  private axis: GrabAxis | null = null;
  private exclude = false;
  private pointer: { x: number; y: number } | null = null;
  private readonly ray = new THREE.Raycaster();
  private readonly hit = new THREE.Vector3();
  private readonly world = new THREE.Vector3();

  constructor(private readonly deps: GrabDeps) {
    window.addEventListener('pointermove', this.move, true);
  }

  get running(): boolean {
    return this.id !== null;
  }

  begin(id: string): boolean {
    if (this.id) return false;
    const node = this.deps.nodeOf(id);
    const start = this.deps.transformOf(id);
    if (!node || !start) return false;
    this.id = id;
    this.node = node;
    this.begin0 = start;
    node.updateWorldMatrix(true, false);
    this.startWorld.setFromMatrixPosition(node.matrixWorld);
    const dir = this.deps.camera.getWorldDirection(new THREE.Vector3());
    this.plane.setFromNormalAndCoplanarPoint(dir, this.startWorld);
    this.ref = null;
    this.axis = null;
    this.exclude = false;
    this.deps.hold(id);
    this.deps.gestures.begin(t('Move'));
    window.addEventListener('keydown', this.key, true);
    window.addEventListener('keyup', this.swallow, true);
    window.addEventListener('pointerdown', this.press, true);
    window.addEventListener('pointerup', this.swallow, true);
    window.addEventListener('contextmenu', this.menu, true);
    window.addEventListener('wheel', this.swallow, { capture: true, passive: false });
    this.deps.active(true);
    this.deps.state({ axis: null, exclude: false });
    if (this.pointer) this.sample(this.pointer.x, this.pointer.y, true);
    return true;
  }

  private sample(clientX: number, clientY: number, anchor: boolean): void {
    const rect = this.deps.canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    this.ray.setFromCamera(new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1), this.deps.camera);
    if (!this.ray.ray.intersectPlane(this.plane, this.hit)) return;
    if (!this.ref || anchor) {
      this.ref = this.hit.clone();
      return;
    }
    this.apply();
  }

  private readonly move = (e: PointerEvent): void => {
    this.pointer = { x: e.clientX, y: e.clientY };
    if (!this.id) return;
    this.sample(e.clientX, e.clientY, false);
  };

  private apply(): void {
    const id = this.id;
    const node = this.node;
    const ref = this.ref;
    const begin = this.begin0;
    if (!id || !node || !ref || !begin) return;
    const delta = this.hit.clone().sub(ref);
    if (this.axis) {
      const unit = AXES[this.axis];
      if (this.exclude) delta.addScaledVector(unit, -delta.dot(unit));
      else delta.copy(unit).multiplyScalar(delta.dot(unit));
    }
    this.world.copy(this.startWorld).add(delta);
    const parent = node.parent;
    const local = parent ? parent.worldToLocal(this.world.clone()) : this.world.clone();
    if (this.deps.snapping()) {
      local.x = Math.round(local.x / SNAP_STEP) * SNAP_STEP;
      local.y = Math.round(local.y / SNAP_STEP) * SNAP_STEP;
      local.z = Math.round(local.z / SNAP_STEP) * SNAP_STEP;
    }
    node.position.copy(local);
    node.updateMatrix();
    this.deps.gestures.preview(id, { position: [local.x, local.y, local.z], rotation: begin.rotation, scale: begin.scale });
    this.deps.changed();
  }

  private readonly key = (e: KeyboardEvent): void => {
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'ControlLeft' || e.code === 'ControlRight' || e.code === 'AltLeft' || e.code === 'AltRight' || e.code === 'MetaLeft' || e.code === 'MetaRight') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === 'Escape') {
      this.finish(false);
      return;
    }
    if (e.code === 'Enter' || e.code === 'NumpadEnter') {
      this.finish(true);
      return;
    }
    const axis = CODES[e.code];
    if (!axis) return;
    if (this.axis === axis && this.exclude === e.shiftKey) {
      this.axis = null;
      this.exclude = false;
    } else {
      this.axis = axis;
      this.exclude = e.shiftKey;
    }
    if (this.ref) this.ref = this.hit.clone();
    this.refresh();
    this.deps.state({ axis: this.axis, exclude: this.exclude });
  };

  private refresh(): void {
    const id = this.id;
    const begin = this.begin0;
    const node = this.node;
    if (!id || !begin || !node) return;
    node.position.set(begin.position[0], begin.position[1], begin.position[2]);
    node.updateMatrix();
    node.updateWorldMatrix(true, false);
    this.startWorld.setFromMatrixPosition(node.matrixWorld);
    this.deps.gestures.preview(id, begin);
    this.deps.changed();
  }

  private readonly press = (e: PointerEvent): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.button === 0) this.finish(true);
    else if (e.button === 2) this.finish(false);
  };

  private readonly swallow = (e: Event): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  private readonly menu = (e: Event): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  finish(confirm: boolean): void {
    const id = this.id;
    if (!id) return;
    const node = this.node;
    const begin = this.begin0;
    this.id = null;
    this.node = null;
    this.begin0 = null;
    window.removeEventListener('keydown', this.key, true);
    window.removeEventListener('keyup', this.swallow, true);
    window.removeEventListener('pointerdown', this.press, true);
    window.removeEventListener('pointerup', this.swallow, true);
    window.removeEventListener('wheel', this.swallow, true);
    window.setTimeout(() => window.removeEventListener('contextmenu', this.menu, true), 100);
    if (confirm) {
      this.deps.gestures.commit();
    } else {
      this.deps.gestures.cancel();
      if (node && begin) {
        node.position.set(begin.position[0], begin.position[1], begin.position[2]);
        node.updateMatrix();
      }
    }
    this.deps.hold(null);
    this.deps.state({ axis: null, exclude: false });
    this.deps.active(false);
    this.deps.changed();
  }

  dispose(): void {
    this.finish(false);
    window.removeEventListener('pointermove', this.move, true);
  }
}
