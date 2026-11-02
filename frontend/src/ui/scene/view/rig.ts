import * as THREE from 'three';
import { DEFAULT_FOCAL_MM, type EditorSource, type SceneObject, type SceneSource, type Transform, type ViewPose } from '../../../engine/scene/types';
import { t } from '../../i18n';
import { FlyCamera, type Keys } from './fly';
import { aspectValue, defaultInsets, fitFrame, fovFromFocal, type Insets, type Rect } from './framing';
import type { Gestures } from './gizmo';
import type { ObjectSync } from './objects';

export const VIEW_NEAR = 0.1;
export const VIEW_FAR = 2000;
export const OUT_NEAR = 0.01;
export const OUT_FAR = 200;
export const FOCUS_BACK = 5;
export const FOCUS_UP = 5;
const FRAME_SLACK = 1.05;
const TWEEN_SECONDS = 0.28;
const PERSIST_MS = 250;
const QUIET_SECONDS = 0.3;

export interface RigDeps {
  source: SceneSource;
  editor: EditorSource;
  sync: ObjectSync;
  gestures: Gestures;
  persistView(pose: ViewPose): void;
  size(): { width: number; height: number };
}

interface Tween {
  from: THREE.Vector3;
  to: THREE.Vector3;
  fromQ: THREE.Quaternion;
  toQ: THREE.Quaternion;
  t: number;
}

const ease = (p: number): number => p * p * (3 - 2 * p);

export function localMatrix(obj: Readonly<SceneObject>): THREE.Matrix4 {
  const t3 = obj.transform;
  return new THREE.Matrix4().compose(
    new THREE.Vector3(t3.position[0], t3.position[1], t3.position[2]),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(t3.rotation[0], t3.rotation[1], t3.rotation[2], 'XYZ')),
    new THREE.Vector3(t3.scale[0], t3.scale[1], t3.scale[2]),
  );
}

export function docWorld(source: SceneSource, id: string): THREE.Matrix4 {
  const chain: Array<Readonly<SceneObject>> = [];
  let at = source.object(id);
  for (let guard = 0; at && guard < 64; guard++) {
    chain.push(at);
    at = at.parent ? source.object(at.parent) : undefined;
  }
  const world = new THREE.Matrix4();
  for (const obj of chain.reverse()) world.multiply(localMatrix(obj));
  return world;
}

export class CameraRig {
  readonly camera = new THREE.PerspectiveCamera(fovFromFocal(DEFAULT_FOCAL_MM), 1, VIEW_NEAR, VIEW_FAR);
  readonly fly = new FlyCamera();

  frame: Rect | null = null;
  focal = DEFAULT_FOCAL_MM;
  inCameraView = false;

  private saved: { position: THREE.Vector3; pitch: number; yaw: number; roll: number } | null = null;
  private reserved: Partial<Insets> = {};
  private flying = false;
  private touched = false;
  private quiet = 0;
  private tween: Tween | null = null;
  private persistTimer = 0;
  private written = '';
  private lastProject = '';

  constructor(private readonly deps: RigDeps) {
    this.camera.layers.enable(0);
    this.camera.layers.enable(1);
  }

  get free(): ViewPose {
    const src = this.inCameraView && this.saved ? this.saved : { position: this.fly.position, pitch: this.fly.pitch, yaw: this.fly.yaw, roll: this.fly.roll };
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(src.pitch, src.yaw, src.roll, 'YXZ'));
    const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
    return { position: [src.position.x, src.position.y, src.position.z], rotation: [e.x, e.y, e.z] };
  }

  get flyingNow(): boolean {
    return this.flying;
  }

  loadView(pose: ViewPose): void {
    const sig = pose.position.concat(pose.rotation).join(',');
    if (sig === this.written) return;
    const target = this.inCameraView && this.saved ? this.saved : null;
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.rotation[0], pose.rotation[1], pose.rotation[2], 'XYZ'));
    if (target) {
      const e = new THREE.Euler().setFromQuaternion(q, 'YXZ');
      target.position.set(pose.position[0], pose.position[1], pose.position[2]);
      target.pitch = e.x;
      target.yaw = e.y;
      target.roll = e.z;
    } else {
      this.fly.set(new THREE.Vector3(pose.position[0], pose.position[1], pose.position[2]), q);
      this.tween = null;
    }
    this.written = sig;
  }

  reserve(next: Partial<Insets> | null): void {
    this.reserved = next ? { ...this.reserved, ...next } : {};
    this.lastProject = '';
  }

  insets(): Insets {
    const base = defaultInsets(this.deps.editor.mode === 'record');
    const r = this.reserved;
    return {
      top: Math.max(base.top, r.top ?? 0),
      right: r.right ?? base.right,
      bottom: r.bottom ?? base.bottom,
      left: r.left ?? base.left,
    };
  }

  activeId(): string {
    return this.deps.source.doc.activeCamera;
  }

  private activeObject(): Readonly<SceneObject> | undefined {
    return this.deps.source.object(this.activeId());
  }

  focalOf(): number {
    const f = this.activeObject()?.camera?.focal;
    return typeof f === 'number' && f > 0 ? f : DEFAULT_FOCAL_MM;
  }

  private pull(): boolean {
    const id = this.activeId();
    const node = this.deps.sync.rootOf(id);
    const obj = this.deps.source.object(id);
    if (!obj) return false;
    let world: THREE.Matrix4;
    if (node) {
      node.updateWorldMatrix(true, false);
      world = node.matrixWorld;
    } else {
      world = docWorld(this.deps.source, id);
    }
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    world.decompose(p, q, new THREE.Vector3());
    this.fly.set(p, q);
    return true;
  }

  enter(): boolean {
    if (this.inCameraView) return true;
    if (!this.activeObject()) return false;
    this.saved = { position: this.fly.position.clone(), pitch: this.fly.pitch, yaw: this.fly.yaw, roll: this.fly.roll };
    this.tween = null;
    this.inCameraView = true;
    this.pull();
    this.apply();
    this.lastProject = '';
    return true;
  }

  exit(): void {
    if (!this.inCameraView) return;
    this.endFlight();
    this.inCameraView = false;
    const s = this.saved;
    this.saved = null;
    if (s) {
      this.fly.position.copy(s.position);
      this.fly.setAngles(s.pitch, s.yaw, s.roll);
      this.fly.stop();
    }
    this.apply();
    this.lastProject = '';
  }

  private endFlight(): void {
    if (!this.flying) return;
    this.flying = false;
    this.deps.gestures.commit();
  }

  private pushToObject(): void {
    const id = this.activeId();
    const obj = this.deps.source.object(id);
    if (!obj) return;
    const world = new THREE.Matrix4().compose(this.fly.position, this.fly.quaternion, new THREE.Vector3(1, 1, 1));
    const parent = this.deps.sync.rootOf(id)?.parent;
    if (parent) {
      parent.updateWorldMatrix(true, false);
      world.premultiply(new THREE.Matrix4().copy(parent.matrixWorld).invert());
    }
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    world.decompose(p, q, new THREE.Vector3());
    const e = new THREE.Euler().setFromQuaternion(q, 'XYZ');
    const next: Transform = { position: [p.x, p.y, p.z], rotation: [e.x, e.y, e.z], scale: obj.transform.scale };
    this.deps.gestures.preview(id, next);
    const node = this.deps.sync.rootOf(id);
    if (node) {
      node.position.copy(p);
      node.quaternion.copy(q);
      node.updateMatrix();
    }
  }

  private drive(): boolean {
    if (this.inCameraView) {
      const obj = this.activeObject();
      if (this.deps.editor.playing || !obj || obj.locked) return false;
      if (!this.flying && !this.touched) this.pull();
    }
    this.tween = null;
    this.touched = true;
    return true;
  }

  look(dx: number, dy: number): void {
    if (this.drive()) this.fly.look(dx, dy);
  }

  pan(dx: number, dy: number): void {
    if (this.drive()) this.fly.pan(dx, dy, 1);
  }

  dolly(notches: number): void {
    if (this.drive()) this.fly.dolly(notches, 1);
  }

  focus(box: THREE.Box3 | null, fallback: THREE.Vector3 | null): boolean {
    if (this.inCameraView) return false;
    const target = box ? box.getCenter(new THREE.Vector3()) : fallback;
    if (!target) return false;
    const forward = this.camera.getWorldDirection(new THREE.Vector3());
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
    forward.normalize();
    const to = target.clone().addScaledVector(forward, -FOCUS_BACK);
    to.y += FOCUS_UP;
    const look = new THREE.Matrix4().lookAt(to, target, new THREE.Vector3(0, 1, 0));
    this.tween = {
      from: this.fly.position.clone(),
      to,
      fromQ: this.fly.quaternion.clone(),
      toQ: new THREE.Quaternion().setFromRotationMatrix(look),
      t: 0,
    };
    return true;
  }

  frameClear(box: THREE.Box3): boolean {
    if (this.inCameraView || box.isEmpty()) return false;
    const { height } = this.deps.size();
    if (height < 1) return false;
    const inset = this.insets();
    const clear = Math.max(0.3, (height - inset.top - inset.bottom) / height);
    const size = box.getSize(new THREE.Vector3());
    const centre = box.getCenter(new THREE.Vector3());
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const forward = this.camera.getWorldDirection(new THREE.Vector3());
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
    forward.normalize();
    const reach = (size.y / 2 / (half * clear)) * FRAME_SLACK + Math.max(size.x, size.z) / 2;
    const drop = ((inset.bottom - inset.top) / 2 / height) * 2 * half * reach;
    const aim = centre.clone();
    aim.y -= drop;
    const to = centre.clone().addScaledVector(forward, -reach);
    to.y = aim.y;
    const look = new THREE.Matrix4().lookAt(to, aim, new THREE.Vector3(0, 1, 0));
    this.tween = { from: this.fly.position.clone(), to, fromQ: this.fly.quaternion.clone(), toQ: new THREE.Quaternion().setFromRotationMatrix(look), t: 0 };
    return true;
  }

  update(dt: number, keys: Keys, enabled: boolean): boolean {
    let moving = false;
    if (this.tween) {
      const tw = this.tween;
      tw.t = Math.min(1, tw.t + dt / TWEEN_SECONDS);
      const k = ease(tw.t);
      const q = tw.fromQ.clone().slerp(tw.toQ, k);
      this.fly.set(tw.from.clone().lerp(tw.to, k), q);
      if (tw.t >= 1) this.tween = null;
      moving = true;
      this.schedulePersist();
    } else {
      if (this.inCameraView && !this.flying && !this.touched) this.pull();
      const obj = this.inCameraView ? this.activeObject() : null;
      const live = enabled && (!this.inCameraView || (!this.deps.editor.playing && !!obj && !obj.locked));
      const drove = this.touched;
      this.touched = false;
      const moved = this.fly.step(dt, keys, live) || drove;
      if (this.inCameraView) {
        if (moved && (live || drove)) {
          if (!this.flying) {
            this.flying = true;
            this.deps.gestures.begin(t('Move camera'));
          }
          this.quiet = 0;
          this.pushToObject();
        } else if (this.flying) {
          this.quiet += dt;
          if (this.quiet >= QUIET_SECONDS) this.endFlight();
        }
      } else if (moved) {
        this.schedulePersist();
      }
      moving = moved || this.flying;
    }
    this.apply();
    return moving;
  }

  private schedulePersist(): void {
    if (this.inCameraView) return;
    window.clearTimeout(this.persistTimer);
    this.persistTimer = window.setTimeout(() => {
      const pose = this.free;
      this.written = pose.position.concat(pose.rotation).join(',');
      this.deps.persistView(pose);
    }, PERSIST_MS);
  }

  flush(): void {
    if (this.persistTimer) {
      window.clearTimeout(this.persistTimer);
      this.persistTimer = 0;
      const pose = this.free;
      this.written = pose.position.concat(pose.rotation).join(',');
      this.deps.persistView(pose);
    }
  }

  private apply(): void {
    this.camera.position.copy(this.fly.position);
    this.camera.quaternion.copy(this.fly.quaternion);
    this.camera.updateMatrixWorld(true);
  }

  project(): void {
    const { width, height } = this.deps.size();
    if (width < 2 || height < 2) return;
    const cam = this.camera;
    if (this.inCameraView) {
      const focal = this.focalOf();
      const aspect = aspectValue(this.deps.source.doc.aspect);
      const insets = this.insets();
      const sig = `v|${width}|${height}|${focal}|${aspect}|${insets.top}|${insets.right}|${insets.bottom}|${insets.left}`;
      if (sig === this.lastProject) return;
      this.lastProject = sig;
      const rect = fitFrame(aspect, width, height, insets);
      this.focal = focal;
      this.frame = rect;
      cam.fov = fovFromFocal(focal);
      cam.aspect = aspect;
      cam.near = OUT_NEAR;
      cam.far = OUT_FAR;
      cam.setViewOffset(rect.width, rect.height, -rect.x, -rect.y, width, height);
    } else {
      const sig = `f|${width}|${height}`;
      if (sig === this.lastProject) return;
      this.lastProject = sig;
      this.frame = null;
      this.focal = DEFAULT_FOCAL_MM;
      cam.fov = fovFromFocal(DEFAULT_FOCAL_MM);
      cam.aspect = width / height;
      cam.near = VIEW_NEAR;
      cam.far = VIEW_FAR;
      cam.clearViewOffset();
    }
    cam.updateProjectionMatrix();
  }

  dispose(): void {
    window.clearTimeout(this.persistTimer);
    this.endFlight();
  }
}
