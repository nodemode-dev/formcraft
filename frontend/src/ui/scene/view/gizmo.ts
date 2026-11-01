import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import type { GizmoMode, GizmoSpace, Transform } from '../../../engine/scene/types';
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

const MODES: Record<GizmoMode, 'translate' | 'rotate' | 'scale'> = { move: 'translate', rotate: 'rotate', scale: 'scale' };
const LABELS: Record<GizmoMode, string> = { move: 'Move', rotate: 'Rotate', scale: 'Scale' };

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
    this.controls.size = GIZMO_SIZE;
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

  private readonly onDown = (): void => {
    const target = this.target;
    if (!target) return;
    this.begun = readTransform(target.node);
    this.moved = false;
    this.deps.grab(target.id);
    this.deps.gestures.begin(t(LABELS[this.mode]));
    this.deps.dragging(true);
  };

  private readonly onChange = (): void => {
    const target = this.target;
    if (!target) return;
    this.moved = true;
    this.deps.gestures.preview(target.id, readTransform(target.node));
  };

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

  setSnapping(on: boolean): void {
    this.controls.setTranslationSnap(on ? SNAP_STEP : null);
    this.controls.setRotationSnap(on ? SNAP_STEP : null);
    this.controls.setScaleSnap(on ? SNAP_STEP : null);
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
    this.controls.dispose();
  }
}
