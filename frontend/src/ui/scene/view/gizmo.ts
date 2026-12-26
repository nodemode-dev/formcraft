import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import type { GizmoMode, GizmoSpace, SnapSteps, Transform } from '../../../engine/scene/types';
import { formFactor } from '../../android';
import { around, byFinger } from '../../finger';
import { t } from '../../i18n';

export interface Gestures {
  begin(label: string): void;
  preview(id: string, transform: Transform): void;
  commit(): void;
  cancel(): void;
}

export interface GizmoDeps {
  gestures: Gestures;
  grab(id: string | null): void;
  changed(): void;
  dragging(on: boolean): void;
}

export const GIZMO_SIZE = 0.5;
export const SNAP_STEP = 0.01;
export const GRID_CELL = 0.5;

const MODES: Record<GizmoMode, 'translate' | 'rotate' | 'scale'> = { move: 'translate', rotate: 'rotate', scale: 'scale' };
const LABELS: Record<GizmoMode, string> = { move: 'Move', rotate: 'Rotate', scale: 'Scale' };

export function fitFinger(controls: TransformControls, canvas: HTMLElement): void {
  const hover = controls.pointerHover.bind(controls);
  controls.pointerHover = (pointer) => {
    if (pointer === null || !byFinger()) {
      hover(pointer);
      return;
    }
    const box = canvas.getBoundingClientRect();
    const kx = 2 / Math.max(1, box.width);
    const ky = 2 / Math.max(1, box.height);
    const at = pointer as unknown as { x: number; y: number; button: number };
    around(at.x / kx, at.y / ky, (x, y) => {
      hover({ x: x * kx, y: y * ky, button: at.button } as unknown as typeof pointer);
      return controls.axis !== null;
    });
  };
}

export function readTransform(node: THREE.Object3D): Transform {
  return {
    position: [node.position.x, node.position.y, node.position.z],
    rotation: [node.rotation.x, node.rotation.y, node.rotation.z],
    scale: [node.scale.x, node.scale.y, node.scale.z],
  };
}

export function sameTransform(a: Transform, b: Transform): boolean {
  const eq = (x: readonly number[], y: readonly number[]): boolean => x.every((v, i) => Math.abs(v - y[i]) < 1e-9);
  return eq(a.position, b.position) && eq(a.rotation, b.rotation) && eq(a.scale, b.scale);
}

export class Gizmo {
  readonly controls: TransformControls;
  readonly helper: THREE.Object3D;

  private target: { id: string; node: THREE.Object3D } | null = null;
  private mode: GizmoMode = 'move';
  private begun: Transform | null = null;
  private moved = false;
  private forced = false;

  constructor(camera: THREE.Camera, canvas: HTMLElement, scene: THREE.Scene, private readonly deps: GizmoDeps) {
    this.controls = new TransformControls(camera, canvas);
    this.controls.size = formFactor() === 'desktop' ? GIZMO_SIZE : GIZMO_SIZE * 1.8;
    fitFinger(this.controls, canvas);
    this.helper = this.controls.getHelper();
    this.helper.name = 'gizmo';
    scene.add(this.helper);
    this.controls.addEventListener('mouseDown', this.onDown);
    this.controls.addEventListener('mouseUp', this.onUp);
    this.controls.addEventListener('objectChange', this.onChange);
    this.controls.addEventListener('change', this.onRedraw);
    this.setSnapping(true);
  }

  private readonly onRedraw = (): void => this.deps.changed();

  private readonly proxy = new THREE.Object3D();
  private many: Array<{ id: string; node: THREE.Object3D; start: THREE.Matrix4 }> | null = null;
  private readonly proxyStart = new THREE.Matrix4();

  private readonly onDown = (): void => {
    const target = this.target;
    if (!target) return;
    this.begun = readTransform(target.node);
    this.moved = false;
    if (this.many) {
      this.proxy.updateMatrixWorld(true);
      this.proxyStart.copy(this.proxy.matrixWorld).invert();
      for (const m of this.many) {
        m.node.updateMatrixWorld(true);
        m.start.copy(m.node.matrixWorld);
      }
    } else this.deps.grab(target.id);
    this.deps.gestures.begin(t(LABELS[this.mode]));
    this.deps.dragging(true);
  };

  private readonly onChange = (): void => {
    const target = this.target;
    if (!target) return;
    this.moved = true;
    if (!this.many) {
      this.deps.gestures.preview(target.id, readTransform(target.node));
      return;
    }
    this.proxy.updateMatrixWorld(true);
    const delta = new THREE.Matrix4().multiplyMatrices(this.proxy.matrixWorld, this.proxyStart);
    const world = new THREE.Matrix4();
    const parentInv = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const e = new THREE.Euler();
    for (const m of this.many) {
      world.multiplyMatrices(delta, m.start);
      if (m.node.parent) {
        m.node.parent.updateMatrixWorld(true);
        parentInv.copy(m.node.parent.matrixWorld).invert();
        world.premultiply(parentInv);
      }
      world.decompose(p, q, s);
      e.setFromQuaternion(q, m.node.rotation.order);
      this.deps.gestures.preview(m.id, { position: [p.x, p.y, p.z], rotation: [e.x, e.y, e.z], scale: [s.x, s.y, s.z] });
    }
  };

  attachMany(primary: string, entries: ReadonlyArray<{ id: string; node: THREE.Object3D }>, scene: THREE.Object3D): void {
    if (this.controls.dragging) return;
    const centre = new THREE.Vector3();
    const at = new THREE.Vector3();
    for (const en of entries) {
      en.node.updateMatrixWorld(true);
      centre.add(en.node.getWorldPosition(at));
    }
    centre.divideScalar(Math.max(1, entries.length));
    if (this.proxy.parent !== scene) scene.add(this.proxy);
    this.proxy.position.copy(centre);
    this.proxy.rotation.set(0, 0, 0);
    this.proxy.scale.set(1, 1, 1);
    this.many = entries.map((en) => ({ id: en.id, node: en.node, start: new THREE.Matrix4() }));
    if (this.target?.node !== this.proxy || this.controls.object !== this.proxy) {
      if (this.target) {
        this.target = null;
        this.controls.detach();
      }
      this.target = { id: primary, node: this.proxy };
      this.controls.attach(this.proxy);
    } else this.target.id = primary;
    this.helper.visible = !this.forced;
    this.deps.changed();
  }

  private readonly onUp = (): void => {
    const target = this.target;
    const begun = this.begun;
    this.begun = null;
    this.deps.dragging(false);
    this.deps.grab(null);
    if (!target || !begun) return;
    if (this.moved && !sameTransform(begun, readTransform(target.node))) this.deps.gestures.commit();
    else this.deps.gestures.cancel();
    this.moved = false;
  };

  get dragging(): boolean {
    return this.controls.dragging;
  }

  get hovering(): boolean {
    return this.controls.axis !== null;
  }

  get attachedId(): string | null {
    return this.target?.id ?? null;
  }

  attach(id: string, node: THREE.Object3D): void {
    if (this.target?.node === node && this.controls.object === node) return;
    this.detach();
    this.many = null;
    this.target = { id, node };
    this.controls.attach(node);
    this.helper.visible = !this.forced;
    this.deps.changed();
  }

  detach(): void {
    if (this.controls.dragging) {
      this.controls.dragging = false;
      if (this.begun) this.deps.gestures.cancel();
      this.begun = null;
      this.deps.dragging(false);
      this.deps.grab(null);
    }
    this.many = null;
    if (!this.target) return;
    this.target = null;
    this.controls.detach();
    this.deps.changed();
  }

  setMode(mode: GizmoMode, space: GizmoSpace): void {
    this.mode = mode;
    this.controls.setMode(MODES[mode]);
    this.controls.setSpace(mode === 'scale' ? 'local' : space);
    this.deps.changed();
  }

  setSnapping(on: boolean, steps?: Readonly<SnapSteps>): void {
    const move = steps ? (steps.grid ? GRID_CELL : steps.move) : SNAP_STEP;
    this.controls.setTranslationSnap(on ? move : null);
    this.controls.setRotationSnap(on ? (steps ? THREE.MathUtils.degToRad(steps.rotate) : SNAP_STEP) : null);
    this.controls.setScaleSnap(on ? (steps ? steps.scale : SNAP_STEP) : null);
  }

  hide(on: boolean): void {
    this.forced = on;
    this.helper.visible = !on && this.target !== null;
  }

  dispose(): void {
    this.detach();
    this.controls.removeEventListener('mouseDown', this.onDown);
    this.controls.removeEventListener('mouseUp', this.onUp);
    this.controls.removeEventListener('objectChange', this.onChange);
    this.controls.removeEventListener('change', this.onRedraw);
    this.helper.parent?.remove(this.helper);
    this.proxy.parent?.remove(this.proxy);
    this.controls.dispose();
  }
}
