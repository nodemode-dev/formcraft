import * as THREE from 'three';
import type { BuildEnv } from '../contract';
import { reducedMotion } from './common';
import { POP_SECONDS, SETTLE_SECONDS } from './palette';

export type EntranceKind = 'pop' | 'settle';

export interface EntranceOptions {
  node: THREE.Object3D;
  kind: EntranceKind;
  box: THREE.Box3;
  fade?(alpha: number): void;
}

const MAX_STEP = 0.1;
const POP_FROM = 0.45;
const POP_RISE = 0.22;
const FALL_END = 0.55;
const HOP_FRACTION = 0.22;
const HOP_MIN = 0.08;
const HOP_MAX = 0.45;
const SQUASH = 0.12;
const WOBBLE_HZ = 6.5;
const WOBBLE_DECAY = 3.6;
const SETTLE_FROM = 0.92;
const SETTLE_RISE = 0.5;

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const outBack = (p: number): number => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (p - 1) ** 3 + c1 * (p - 1) ** 2;
};
const outCubic = (p: number): number => 1 - (1 - p) ** 3;
const inQuart = (p: number): number => p ** 4;
const smooth = (p: number): number => p * p * (3 - 2 * p);

const scratch = new THREE.Vector3();

export class Entrance {
  readonly duration: number;

  private readonly node: THREE.Object3D;
  private readonly kind: EntranceKind;
  private readonly min: THREE.Vector3;
  private readonly centre: THREE.Vector3;
  private readonly largest: number;
  private readonly radius: number;
  private readonly fade: ((alpha: number) => void) | undefined;
  private t = 0;
  private over = false;

  constructor(opts: EntranceOptions) {
    this.node = opts.node;
    this.kind = opts.kind;
    this.fade = opts.fade;
    this.duration = opts.kind === 'pop' ? POP_SECONDS : SETTLE_SECONDS;
    this.min = opts.box.min.clone();
    this.centre = opts.box.getCenter(new THREE.Vector3());
    const size = opts.box.getSize(new THREE.Vector3());
    this.largest = Math.max(size.x, size.y, size.z);
    this.radius = Math.max(0.01, size.length() / 2);
    this.apply(0);
  }

  get running(): boolean {
    return !this.over;
  }

  step(dt: number): boolean {
    if (this.over) return false;
    this.t += Math.min(MAX_STEP, Math.max(0, dt));
    const u = this.t / this.duration;
    if (u >= 1) {
      this.finish();
      return false;
    }
    this.apply(u);
    return true;
  }

  finish(): void {
    if (this.over) return;
    this.over = true;
    this.node.position.set(0, 0, 0);
    this.node.scale.set(1, 1, 1);
    this.fade?.(1);
  }

  private worldScaleY(): number {
    const parent = this.node.parent;
    if (!parent) return 1;
    parent.getWorldScale(scratch);
    return Math.max(1e-6, Math.abs(scratch.y));
  }

  private plant(sx: number, sy: number, lift: number): void {
    this.node.scale.set(sx, sy, sx);
    this.node.position.set(this.centre.x * (1 - sx), lift + this.min.y * (1 - sy), this.centre.z * (1 - sx));
  }

  private apply(u: number): void {
    if (this.kind === 'pop') {
      this.applyPop(u);
      return;
    }
    const lift = (1 - outCubic(u)) * SETTLE_RISE * this.radius;
    const grow = SETTLE_FROM + (1 - SETTLE_FROM) * outCubic(u);
    this.plant(grow, grow, lift);
    this.fade?.(smooth(clamp01(u / 0.6)));
  }

  private applyPop(u: number): void {
    const pop = POP_FROM + (1 - POP_FROM) * outBack(clamp01(u / POP_RISE));
    const height = Math.min(HOP_MAX, Math.max(HOP_MIN, HOP_FRACTION * this.largest * this.worldScaleY()));
    const hop = height / this.worldScaleY();
    let lift = 0;
    if (u < POP_RISE) lift = hop * outCubic(u / POP_RISE);
    else if (u < FALL_END) lift = hop * (1 - inQuart((u - POP_RISE) / (FALL_END - POP_RISE)));
    let sx = pop;
    let sy = pop;
    if (u >= FALL_END) {
      const w = (u - FALL_END) / (1 - FALL_END);
      const squash = SQUASH * Math.exp(-WOBBLE_DECAY * w) * Math.cos(WOBBLE_HZ * w);
      sy = pop * (1 - squash);
      sx = pop * (1 + squash * 0.5);
    }
    this.plant(sx, sy, lift);
  }
}

export function createEntrance(env: BuildEnv, opts: EntranceOptions): Entrance | null {
  if (!env.entrance || reducedMotion()) return null;
  const entrance = new Entrance(opts);
  env.requestRender();
  return entrance;
}

export function advance(entrance: Entrance | null, dt: number, env: BuildEnv): Entrance | null {
  if (!entrance) return null;
  const more = entrance.step(dt);
  env.requestRender();
  return more ? entrance : null;
}
