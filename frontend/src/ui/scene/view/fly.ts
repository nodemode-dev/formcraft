import * as THREE from 'three';
import { shortcuts } from '../../../engine/shortcuts';

export const BASE_SPEED = 1.15;
export const FAST = 3;
export const SLOW = 0.1;
export const LOOK_PER_PIXEL = 0.002;
export const SMOOTHING = 0.2;
export const STEP_SCALE = 5;
export const PAN_PER_PIXEL = 0.01;
export const WHEEL_UNIT = 120;
export const ARROW_RATE = THREE.MathUtils.degToRad(60);
export const PITCH_LIMIT = Math.PI / 2 - 0.01;

export type MoveKey = 'forward' | 'back' | 'left' | 'right' | 'up' | 'down' | 'lookUp' | 'lookDown' | 'lookLeft' | 'lookRight';

export const CAMERA_ACTION: Readonly<Record<MoveKey, string>> = {
  forward: 'scene.camForward',
  back: 'scene.camBack',
  left: 'scene.camLeft',
  right: 'scene.camRight',
  up: 'scene.camUp',
  down: 'scene.camDown',
  lookUp: 'scene.lookUp',
  lookDown: 'scene.lookDown',
  lookLeft: 'scene.lookLeft',
  lookRight: 'scene.lookRight',
};

const MOVE_KEYS = Object.keys(CAMERA_ACTION) as MoveKey[];
const LOOK_KEYS: ReadonlySet<MoveKey> = new Set<MoveKey>(['lookUp', 'lookDown', 'lookLeft', 'lookRight']);
const scratch = new THREE.Vector3();

export function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  if (target instanceof HTMLInputElement) return !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file', 'image'].includes(target.type);
  return false;
}

export interface KeyGate {
  allowed(e: KeyboardEvent): boolean;
  looks(): boolean;
}

export class Keys {
  private readonly held = new Set<string>();
  private codes = new Map<MoveKey, Set<string>>();
  private shiftDown = false;
  private altDown = false;
  private chord = false;
  private readonly off: Array<() => void> = [];

  constructor(private readonly gate: KeyGate, private readonly changed: () => void) {
    this.reload();
    this.off.push(shortcuts.on('change', () => this.reload()));
    window.addEventListener('keydown', this.down, true);
    window.addEventListener('keyup', this.up, true);
    window.addEventListener('blur', this.clear);
    document.addEventListener('visibilitychange', this.clear);
  }

  private reload(): void {
    const next = new Map<MoveKey, Set<string>>();
    for (const key of MOVE_KEYS) {
      const set = new Set<string>();
      for (const binding of shortcuts.bindings(CAMERA_ACTION[key])) {
        const code = binding.split('+').pop();
        if (code) set.add(code);
      }
      next.set(key, set);
    }
    this.codes = next;
  }

  private mapped(code: string): MoveKey | null {
    for (const [key, set] of this.codes) if (set.has(code)) return key;
    return null;
  }

  private readonly down = (e: KeyboardEvent): void => {
    this.shiftDown = e.shiftKey;
    this.altDown = e.altKey;
    this.chord = e.ctrlKey || e.metaKey;
    if (e.isComposing) return;
    const key = this.mapped(e.code);
    if (!key) return;
    if (this.chord || !this.gate.allowed(e)) return;
    if (LOOK_KEYS.has(key) && !this.gate.looks()) return;
    this.held.add(e.code);
    e.preventDefault();
    this.changed();
  };

  private readonly up = (e: KeyboardEvent): void => {
    this.shiftDown = e.shiftKey;
    this.altDown = e.altKey;
    this.chord = e.ctrlKey || e.metaKey;
    if (this.held.delete(e.code)) this.changed();
  };

  readonly clear = (): void => {
    this.held.clear();
    this.shiftDown = false;
    this.altDown = false;
    this.chord = false;
  };

  get any(): boolean {
    return this.held.size > 0;
  }

  get shift(): boolean {
    return this.shiftDown;
  }

  get alt(): boolean {
    return this.altDown;
  }

  has(key: MoveKey): boolean {
    if (this.chord) return false;
    const set = this.codes.get(key);
    if (!set) return false;
    for (const code of set) if (this.held.has(code)) return true;
    return false;
  }

  axis(positive: MoveKey, negative: MoveKey): number {
    return (this.has(positive) ? 1 : 0) - (this.has(negative) ? 1 : 0);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.down, true);
    window.removeEventListener('keyup', this.up, true);
    window.removeEventListener('blur', this.clear);
    document.removeEventListener('visibilitychange', this.clear);
    for (const off of this.off) off();
    this.held.clear();
  }
}

export class FlyCamera {
  readonly position = new THREE.Vector3();
  yaw = 0;
  pitch = 0;
  roll = 0;
  speed = 1;

  private readonly velocity = new THREE.Vector3();
  private readonly glide = new THREE.Vector3();
  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly quat = new THREE.Quaternion();

  get quaternion(): THREE.Quaternion {
    this.euler.set(this.pitch, this.yaw, this.roll, 'YXZ');
    return this.quat.setFromEuler(this.euler);
  }

  set(position: THREE.Vector3, quaternion: THREE.Quaternion): void {
    this.position.copy(position);
    this.euler.setFromQuaternion(quaternion, 'YXZ');
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.euler.x));
    this.yaw = this.euler.y;
    this.roll = this.euler.z;
    this.stop();
  }

  setAngles(pitch: number, yaw: number, roll: number): void {
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch));
    this.yaw = yaw;
    this.roll = roll;
  }

  stop(): void {
    this.velocity.set(0, 0, 0);
    this.glide.set(0, 0, 0);
  }

  look(dx: number, dy: number): void {
    this.yaw -= dx * LOOK_PER_PIXEL;
    this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch - dy * LOOK_PER_PIXEL));
  }

  pan(dx: number, dy: number, scale: number): void {
    const q = this.quaternion;
    const k = BASE_SPEED * PAN_PER_PIXEL * scale;
    this.glide.addScaledVector(scratch.set(1, 0, 0).applyQuaternion(q), -dx * k);
    this.glide.addScaledVector(scratch.set(0, 1, 0).applyQuaternion(q), dy * k);
  }

  dolly(notches: number, scale: number): void {
    this.glide.addScaledVector(scratch.set(0, 0, -1).applyQuaternion(this.quaternion), notches * BASE_SPEED * scale);
  }

  push(delta: THREE.Vector3): void {
    this.glide.add(delta);
  }

  get gliding(): boolean {
    return this.glide.lengthSq() > 1e-8;
  }

  get moving(): boolean {
    return this.velocity.lengthSq() > 1e-8 || this.gliding;
  }

  step(dt: number, keys: Keys, enabled: boolean): boolean {
    const mul = (keys.shift ? FAST : 1) * (keys.alt ? SLOW : 1) * this.speed;
    const blend = 1 - Math.pow(1 - SMOOTHING, dt * 60);
    const before = this.moving;
    let acted = false;
    if (enabled) {
      const turn = ARROW_RATE * dt * mul;
      const lookX = keys.axis('lookRight', 'lookLeft');
      const lookY = keys.axis('lookUp', 'lookDown');
      if (lookX !== 0 || lookY !== 0) {
        this.yaw -= lookX * turn;
        this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch + lookY * turn));
        acted = true;
      }
    }
    const wish = scratch.set(enabled ? keys.axis('right', 'left') : 0, enabled ? keys.axis('up', 'down') : 0, enabled ? -keys.axis('forward', 'back') : 0);
    if (wish.lengthSq() > 1) wish.normalize();
    wish.applyQuaternion(this.quaternion);
    this.velocity.lerp(wish, blend);
    if (this.velocity.lengthSq() < 1e-6 && wish.lengthSq() === 0) this.velocity.set(0, 0, 0);
    this.position.addScaledVector(this.velocity, BASE_SPEED * mul * dt * STEP_SCALE);
    if (this.glide.lengthSq() > 0) {
      const take = this.glide.clone().multiplyScalar(blend);
      this.position.add(take);
      this.glide.sub(take);
      if (this.glide.lengthSq() < 1e-8) this.glide.set(0, 0, 0);
    }
    return acted || before || this.moving;
  }
}
