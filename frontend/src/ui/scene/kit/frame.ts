import * as THREE from 'three';
import { BONE_NAMES, FINGER_NAMES, Ghost, eulerToQuat } from './rig';
import { DEG, type Quat4, type V3 } from './util';

export type Side = 'L' | 'R' | 'B';
export type Hand = 'relaxed' | 'open' | 'fist' | 'point' | 'flat' | 'cup';

const BASE: Record<string, V3> = {
  Spine: [3, 0, 0],
  Spine1: [2, 0, 0],
  Spine2: [1, 0, 0],
  Neck: [-2, 0, 0],
  LeftShoulder: [0, 0, -3],
  LeftForeArm: [0, -12, 0],
  LeftHand: [0, 0, -4],
};

const ghost = new Ghost();

function mirrored(e: V3): V3 {
  return [e[0], -e[1], -e[2]];
}

const HAND_SHAPES: Record<Hand, Record<string, V3>> = (() => {
  const curl = (a: number, b: number): [V3, V3] => [
    [0, 0, a],
    [0, 0, b],
  ];
  const mk = (idx: [number, number], mid: [number, number], ring: [number, number], pinky: [number, number], thumb: [V3, V3]): Record<string, V3> => {
    const out: Record<string, V3> = {};
    const fingers: [string, [number, number]][] = [
      ['Index', idx],
      ['Middle', mid],
      ['Ring', ring],
      ['Pinky', pinky],
    ];
    for (const [n, [a, b]] of fingers) {
      const [c1, c2] = curl(a, b);
      out[`${n}1`] = c1;
      out[`${n}2`] = c2;
    }
    out['Thumb1'] = thumb[0];
    out['Thumb2'] = thumb[1];
    return out;
  };
  return {
    relaxed: mk([-14, -16], [-18, -18], [-22, -20], [-26, -22], [[0, 16, -8], [0, 0, -10]]),
    open: mk([0, 0], [0, 0], [0, 0], [0, 0], [[0, 0, 0], [0, 0, 0]]),
    flat: mk([0, 0], [0, 0], [0, 0], [0, 0], [[0, 22, 0], [0, 0, 0]]),
    cup: mk([-24, -22], [-26, -22], [-28, -22], [-30, -22], [[0, 14, -12], [0, 0, -12]]),
    fist: mk([-82, -88], [-86, -88], [-88, -88], [-88, -86], [[-10, 34, -26], [0, 0, -34]]),
    point: mk([0, 0], [-86, -88], [-88, -88], [-88, -86], [[-10, 34, -26], [0, 0, -34]]),
  };
})();

const XAXIS = new THREE.Vector3(1, 0, 0);
const aimDir = new THREE.Vector3();
const aimQuat = new THREE.Quaternion();
const twistQuat = new THREE.Quaternion();

export class Frame {
  e: Record<string, V3> = {};
  q: Record<string, Quat4> = {};
  shift: V3 = [0, 0, 0];
  lift = 0;
  free = false;
  freeHips: V3 = [0, 0.95, 0];

  constructor() {
    for (const n of BONE_NAMES) this.e[n] = [0, 0, 0];
    for (const [k, v] of Object.entries(BASE)) {
      this.e[k] = [...v] as V3;
      this.e[k.replace('Left', 'Right')] = mirrored(v);
    }
    this.arm('B', 6, 13, 0);
    this.hand('B', 'relaxed');
  }

  arm(side: Side, fwd: number, out: number, twist = 0): this {
    const f = fwd * DEG;
    const o = out * DEG;
    aimDir.set(Math.cos(f) * Math.sin(o), -Math.cos(f) * Math.cos(o), Math.sin(f)).normalize();
    aimQuat.setFromUnitVectors(XAXIS, aimDir);
    twistQuat.setFromAxisAngle(XAXIS, twist * DEG);
    aimQuat.multiply(twistQuat);
    const l: Quat4 = [aimQuat.x, aimQuat.y, aimQuat.z, aimQuat.w];
    if (side !== 'R') this.q.LeftArm = l;
    if (side !== 'L') this.q.RightArm = [l[0], -l[1], -l[2], l[3]];
    return this;
  }

  private put(bone: string, v: V3, add: boolean): void {
    const cur = this.e[bone] ?? [0, 0, 0];
    this.e[bone] = add ? [cur[0] + v[0], cur[1] + v[1], cur[2] + v[2]] : [...v];
  }

  set(side: Side, part: string, x: number, y: number, z: number): this {
    if (side !== 'R') this.put(`Left${part}`, [x, y, z], false);
    if (side !== 'L') this.put(`Right${part}`, mirrored([x, y, z]), false);
    return this;
  }

  add(side: Side, part: string, x: number, y: number, z: number): this {
    if (side !== 'R') this.put(`Left${part}`, [x, y, z], true);
    if (side !== 'L') this.put(`Right${part}`, mirrored([x, y, z]), true);
    return this;
  }

  core(bone: string, x: number, y: number, z: number): this {
    this.put(bone, [x, y, z], false);
    return this;
  }

  bump(bone: string, x: number, y: number, z: number): this {
    this.put(bone, [x, y, z], true);
    return this;
  }

  hand(side: Side, shape: Hand): this {
    const sh = HAND_SHAPES[shape];
    for (const f of FINGER_NAMES) {
      for (const j of ['1', '2']) {
        const v = sh[`${f}${j}`] as V3;
        if (side !== 'R') this.put(`LeftHand${f}${j}`, v, false);
        if (side !== 'L') this.put(`RightHand${f}${j}`, mirrored(v), false);
      }
    }
    return this;
  }

  handMix(side: Side, a: Hand, b: Hand, t: number): this {
    const sa = HAND_SHAPES[a];
    const sb = HAND_SHAPES[b];
    for (const f of FINGER_NAMES) {
      for (const j of ['1', '2']) {
        const va = sa[`${f}${j}`] as V3;
        const vb = sb[`${f}${j}`] as V3;
        const v: V3 = [va[0] + (vb[0] - va[0]) * t, va[1] + (vb[1] - va[1]) * t, va[2] + (vb[2] - va[2]) * t];
        if (side !== 'R') this.put(`LeftHand${f}${j}`, v, false);
        if (side !== 'L') this.put(`RightHand${f}${j}`, mirrored(v), false);
      }
    }
    return this;
  }

  elbow(side: Side, flex: number, twist = 0): this {
    return this.set(side, 'ForeArm', twist, -flex, 0);
  }

  flatFoot(side: Side, thighFwd: number, kneeBend: number): this {
    return this.set(side, 'Foot', thighFwd - kneeBend, 0, 0);
  }

  leg(side: Side, thighFwd: number, kneeBend: number, spread = 0): this {
    this.set(side, 'UpLeg', -thighFwd, 0, spread);
    this.set(side, 'Leg', kneeBend, 0, 0);
    return this.flatFoot(side, thighFwd, kneeBend);
  }

  resolve(): { quats: Record<string, Quat4>; hips: V3 } {
    const quats: Record<string, Quat4> = {};
    for (const n of BONE_NAMES) quats[n] = this.q[n] ?? eulerToQuat(n, this.e[n] ?? [0, 0, 0]);
    let hips: V3;
    if (this.free) hips = [this.freeHips[0] + this.shift[0], this.freeHips[1] + this.shift[1], this.freeHips[2] + this.shift[2]];
    else {
      const y = ghost.grounded(quats, this.shift[0], this.shift[2]);
      hips = [this.shift[0], y + this.shift[1] + this.lift, this.shift[2]];
    }
    return { quats, hips };
  }
}

export function tposeFrame(): Frame {
  const f = new Frame();
  for (const n of BONE_NAMES) f.e[n] = [0, 0, 0];
  f.q = {};
  return f;
}
