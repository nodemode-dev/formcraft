import * as THREE from 'three';
import { DEFAULT_FOCAL_MM, type EditorSource, type SceneObject, type SceneSource, type Transform, type ViewPose } from '../../../engine/scene/types';
import { t } from '../../i18n';
import { FlyCamera, PITCH_LIMIT as PITCH_LIMIT_VIEW, type Keys } from './fly';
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
const ORBIT_PER_PIXEL = 0.006;
const ORBIT_SMOOTH = 0.45;
export const ZOOM_STEP = 0.86;
const MIN_DIST = 0.05;
const ROAM = 1200;
const FIT_SLACK = 1.15;
const ORTHO_MIN = 0.02;
const ORTHO_MAX = 600;
const MIN_ROOM = 160;

/** How many pixels at the left and right of the view lie under a panel or the view's own controls. */
export interface Beside { left: number; right: number }

function flagOrtho(cam: THREE.PerspectiveCamera, on: boolean, half: number): void {
  const c = cam as unknown as { isPerspectiveCamera: boolean; isOrthographicCamera: boolean; top: number; bottom: number; left: number; right: number };
  c.isPerspectiveCamera = !on;
  c.isOrthographicCamera = on;
  c.top = half;
  c.bottom = -half;
  c.left = -half * cam.aspect;
  c.right = half * cam.aspect;
}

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
  private orbitYaw = 0;
  private orbitPitch = 0;
  readonly pivot = new THREE.Vector3(0, 0.5, 0);
  ortho = false;
  private orthoHalf = 5;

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
    const radius = box ? Math.max(0.05, box.getSize(new THREE.Vector3()).length() / 2) : FOCUS_BACK / 3;
    const half = THREE.MathUtils.degToRad(this.camera.fov) / 2;
    const narrow = Math.min(half, Math.atan(Math.tan(half) * Math.max(0.2, this.camera.aspect)));
    const dist = (radius / Math.sin(narrow)) * FIT_SLACK;
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.fly.quaternion);
    this.pivot.copy(target);
    if (this.ortho) this.orthoHalf = THREE.MathUtils.clamp(radius * FIT_SLACK, ORTHO_MIN, ORTHO_MAX);
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.fly.stop();
    const q = this.fly.quaternion.clone();
    this.tween = { from: this.fly.position.clone(), to: target.clone().addScaledVector(forward, -dist), fromQ: q, toQ: q.clone(), t: 0 };
    return true;
  }

  private distance(): number {
    return Math.max(MIN_DIST, this.fly.position.distanceTo(this.pivot));
  }

  setPivot(point: THREE.Vector3): void {
    if (Number.isFinite(point.x) && Number.isFinite(point.y) && Number.isFinite(point.z)) this.pivot.copy(point);
  }

  orbit(dx: number, dy: number, speed: number): void {
    if (this.inCameraView) {
      this.look(dx, dy);
      return;
    }
    if (!this.drive()) return;
    this.orbitYaw -= dx * ORBIT_PER_PIXEL * speed;
    this.orbitPitch -= dy * ORBIT_PER_PIXEL * speed;
  }

  private rotateAbout(dYaw: number, dPitch: number): void {
    const before = this.fly.quaternion.clone();
    this.fly.setAngles(this.fly.pitch + dPitch, this.fly.yaw + dYaw, this.fly.roll);
    const turn = this.fly.quaternion.clone().multiply(before.invert());
    const offset = this.fly.position.clone().sub(this.pivot).applyQuaternion(turn);
    this.fly.position.copy(this.pivot).add(offset);
  }

  panPixels(dx: number, dy: number): void {
    if (this.inCameraView) {
      this.pan(dx, dy);
      return;
    }
    if (!this.drive()) return;
    const { height } = this.deps.size();
    const perPixel = this.ortho ? (2 * this.orthoHalf) / Math.max(1, height) : (2 * this.distance() * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)) / Math.max(1, height);
    const q = this.fly.quaternion;
    const shift = new THREE.Vector3(1, 0, 0).applyQuaternion(q).multiplyScalar(-dx * perPixel);
    shift.addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(q), dy * perPixel);
    this.pivot.add(shift);
    this.fly.push(shift);
  }

  zoomAt(notches: number, ndcX: number, ndcY: number, reach: number | null): void {
    if (this.inCameraView) {
      this.dolly(notches);
      return;
    }
    if (!this.drive() || notches === 0) return;
    const factor = Math.pow(ZOOM_STEP, notches);
    const cam = this.camera;
    if (this.ortho) {
      const before = this.orthoHalf;
      this.orthoHalf = THREE.MathUtils.clamp(before * factor, ORTHO_MIN, ORTHO_MAX);
      const k = 1 - this.orthoHalf / before;
      const q = this.fly.quaternion;
      const shift = new THREE.Vector3(1, 0, 0).applyQuaternion(q).multiplyScalar(ndcX * before * cam.aspect * k);
      shift.addScaledVector(new THREE.Vector3(0, 1, 0).applyQuaternion(q), ndcY * before * k);
      this.fly.position.add(shift);
      this.pivot.add(shift);
      this.lastProject = '';
      return;
    }
    cam.updateMatrixWorld();
    const dir = new THREE.Vector3(ndcX, ndcY, 0.5).unproject(cam).sub(cam.position).normalize();
    const dist = Math.max(MIN_DIST * 2, reach ?? this.distance());
    let move = notches > 0 ? dist * (1 - factor) : -dist * (1 / factor - 1);
    move = Math.min(move, dist - MIN_DIST);
    this.fly.push(dir.multiplyScalar(move));
  }

  setFlySpeed(steps: number): number {
    this.fly.speed = THREE.MathUtils.clamp(this.fly.speed * Math.pow(1.2, steps), 0.05, 20);
    return this.fly.speed;
  }

  view(yaw: number, pitch: number, centre: THREE.Vector3 | null): boolean {
    if (this.inCameraView) return false;
    if (centre) this.pivot.copy(centre);
    const dist = this.distance();
    const p = THREE.MathUtils.clamp(pitch, -PITCH_LIMIT_VIEW, PITCH_LIMIT_VIEW);
    const toQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(p, yaw, 0, 'YXZ'));
    const to = this.pivot.clone().addScaledVector(new THREE.Vector3(0, 0, -1).applyQuaternion(toQ), -dist);
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.fly.stop();
    this.tween = { from: this.fly.position.clone(), to, fromQ: this.fly.quaternion.clone(), toQ, t: 0 };
    return true;
  }

  home(pose: ViewPose): boolean {
    if (this.inCameraView) return false;
    const to = new THREE.Vector3(pose.position[0], pose.position[1], pose.position[2]);
    const toQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(pose.rotation[0], pose.rotation[1], pose.rotation[2], 'XYZ'));
    this.pivot.copy(to).addScaledVector(new THREE.Vector3(0, 0, -1).applyQuaternion(toQ), to.length() || 8);
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.fly.stop();
    this.fly.speed = 1;
    this.tween = { from: this.fly.position.clone(), to, fromQ: this.fly.quaternion.clone(), toQ, t: 0 };
    return true;
  }

  setOrtho(on: boolean): void {
    if (on === this.ortho) return;
    if (on) this.orthoHalf = THREE.MathUtils.clamp(this.distance() * Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2), ORTHO_MIN, ORTHO_MAX);
    this.ortho = on;
    this.lastProject = '';
  }

  /** Looks level at these points, near enough that they fill what `beside` and the insets leave of the view. */
  frameClear(points: readonly THREE.Vector3[], beside: Beside): boolean {
    if (this.inCameraView || !points.length) return false;
    const { width, height } = this.deps.size();
    if (height < 1 || width < 1) return false;
    const inset = this.insets();
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const wide = (half * width) / height;
    const room = width - beside.left - beside.right >= MIN_ROOM;
    const up = half * (1 - (2 * inset.top) / height), down = half * (1 - (2 * inset.bottom) / height);
    const left = wide * (1 - (2 * (inset.left + (room ? beside.left : 0))) / width), right = wide * (1 - (2 * (inset.right + (room ? beside.right : 0))) / width);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.tween?.toQ ?? this.fly.quaternion);
    forward.y = 0;
    if (forward.lengthSq() < 1e-6) forward.set(0, 0, -1);
    forward.normalize();
    const aside = new THREE.Vector3(-forward.z, 0, forward.x);
    const centre = new THREE.Box3().setFromPoints(points as THREE.Vector3[]).getCenter(new THREE.Vector3());
    let top = -Infinity, bottom = Infinity, most = -Infinity, least = Infinity, near = Infinity;
    const p = new THREE.Vector3();
    for (const point of points) {
      p.subVectors(point, centre);
      const x = p.dot(aside), z = p.dot(forward);
      top = Math.max(top, p.y - up * z);
      bottom = Math.min(bottom, p.y + down * z);
      most = Math.max(most, x - right * z);
      least = Math.min(least, x + left * z);
      near = Math.min(near, z);
    }
    const reach = Math.max((top - bottom) / Math.max(0.1, up + down), (most - least) / Math.max(0.1, left + right), 2 * VIEW_NEAR - near) * FRAME_SLACK;
    const to = centre.clone().addScaledVector(forward, -reach);
    to.y += (top - up * reach + bottom + down * reach) / 2;
    to.addScaledVector(aside, (most - right * reach + least + left * reach) / 2);
    const look = new THREE.Matrix4().lookAt(to, to.clone().add(forward), new THREE.Vector3(0, 1, 0));
    this.pivot.copy(centre);
    if (this.ortho) this.orthoHalf = THREE.MathUtils.clamp(half * reach, ORTHO_MIN, ORTHO_MAX);
    this.orbitYaw = 0;
    this.orbitPitch = 0;
    this.fly.stop();
    this.tween = { from: this.fly.position.clone(), to, fromQ: this.fly.quaternion.clone(), toQ: new THREE.Quaternion().setFromRotationMatrix(look), t: 0 };
    return true;
  }

  /** Where these points come to lie once the view rests: all in sight, and whether any is under what lies over the view. */
  sight(points: readonly THREE.Vector3[], beside: Beside): { whole: boolean; covered: boolean } {
    const out = { whole: points.length > 0, covered: false };
    if (this.inCameraView || this.ortho) return { whole: false, covered: false };
    const { width, height } = this.deps.size();
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2);
    const back = new THREE.Matrix4().compose(this.tween?.to ?? this.fly.position, this.tween?.toQ ?? this.fly.quaternion, new THREE.Vector3(1, 1, 1)).invert();
    const p = new THREE.Vector3();
    for (const point of points) {
      p.copy(point).applyMatrix4(back);
      const x = width / 2 + (p.x / -p.z / half) * (height / 2);
      if (p.z > -VIEW_NEAR || Math.abs(p.y / p.z / half) > 1 || x < 0 || x > width) out.whole = false;
      else if (x < beside.left || x > width - beside.right) out.covered = true;
    }
    return out;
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
      let orbited = false;
      if (!this.inCameraView && (this.orbitYaw !== 0 || this.orbitPitch !== 0)) {
        const blend = 1 - Math.pow(1 - ORBIT_SMOOTH, dt * 60);
        const done = Math.abs(this.orbitYaw) < 1e-5 && Math.abs(this.orbitPitch) < 1e-5;
        const dy = done ? this.orbitYaw : this.orbitYaw * blend;
        const dp = done ? this.orbitPitch : this.orbitPitch * blend;
        this.orbitYaw -= dy;
        this.orbitPitch -= dp;
        if (done) this.orbitYaw = this.orbitPitch = 0;
        this.rotateAbout(dy, dp);
        orbited = true;
      }
      const moved = this.fly.step(dt, keys, live) || drove || orbited;
      if (!this.inCameraView && this.fly.position.length() > ROAM) {
        this.fly.position.setLength(ROAM);
        this.fly.stop();
      }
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
      const sig = `f|${width}|${height}|${this.ortho ? this.orthoHalf : 0}`;
      if (sig === this.lastProject) return;
      this.lastProject = sig;
      this.frame = null;
      this.focal = DEFAULT_FOCAL_MM;
      cam.fov = fovFromFocal(DEFAULT_FOCAL_MM);
      cam.aspect = width / height;
      cam.near = this.ortho ? -VIEW_FAR / 2 : VIEW_NEAR;
      cam.far = VIEW_FAR;
      cam.clearViewOffset();
    }
    cam.updateProjectionMatrix();
    const ortho = this.ortho && !this.inCameraView;
    flagOrtho(cam, ortho, this.orthoHalf);
    if (ortho) {
      const h = this.orthoHalf;
      cam.projectionMatrix.makeOrthographic(-h * cam.aspect, h * cam.aspect, h, -h, cam.near, cam.far);
      cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
    }
  }

  dispose(): void {
    window.clearTimeout(this.persistTimer);
    this.endFlight();
  }
}
