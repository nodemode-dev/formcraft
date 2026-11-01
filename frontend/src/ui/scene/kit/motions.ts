import * as THREE from 'three';
import { Frame } from './frame';
import { BONE_NAMES } from './rig';
import type { Quat4, V3 } from './util';

export const CLIP_FPS = 30;

export interface MotionDef {
  id: string;
  name: string;
  description: string;
  seconds: number;
  loop: boolean;
  thumbAt: number;
  sample: (f: Frame, t: number, u: number) => void;
}

const TAU = Math.PI * 2;
const sin = Math.sin;
const cos = Math.cos;

function sm(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function curve(u: number, pts: [number, number][]): number {
  const first = pts[0] as [number, number];
  const last = pts[pts.length - 1] as [number, number];
  if (u <= first[0]) return first[1];
  if (u >= last[0]) return last[1];
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i] as [number, number];
    const b = pts[i + 1] as [number, number];
    if (u >= a[0] && u <= b[0]) return lerp(a[1], b[1], sm(a[0], b[0], u));
  }
  return last[1];
}

function walkLeg(f: Frame, side: 'L' | 'R', ph: number, amp: number, mean: number, kneeBase: number, kneeAmp: number, pushOff: number): void {
  const th = mean + amp * sin(ph);
  const kn = kneeBase + kneeAmp * Math.pow(Math.max(0, cos(ph + 0.45)), 2);
  f.leg(side, th, kn, 1.5);
  f.add(side, 'Foot', pushOff * Math.max(0, sin(-ph - 0.2)), 0, 0);
}

export const MOTION_DEFS: MotionDef[] = [
  {
    id: 'anim.idle',
    name: 'Idle breathing',
    description: 'Standing still with slow breathing, a small weight shift and a loose head, for any waiting figure.',
    seconds: 4,
    loop: true,
    thumbAt: 0.25,
    sample: (f, _t, u) => {
      const b = sin(u * TAU);
      f.bump('Spine', 1.2 * b, 0, 0).bump('Spine1', 1.4 * b, 0, 0).bump('Spine2', 1.8 * b, 0, 0).bump('Neck', -1 * b, 0, 0);
      f.add('B', 'Shoulder', 0, 0, 1.4 * b);
      f.arm('B', 6 + 1.6 * b, 13 + 1.1 * b);
      f.bump('Head', 1.2 * sin(u * TAU + 1), 3 * sin(u * TAU + 0.4), 0);
      f.core('Hips', 0, 1.5 * sin(u * TAU), 1.4 * sin(u * TAU));
      f.leg('L', 1 + 1.2 * b, 3, 3).leg('R', -1, 2, -3);
      f.shift = [0.007 * sin(u * TAU), 0, 0];
    },
  },
  {
    id: 'anim.walk',
    name: 'Walk cycle',
    description: 'A relaxed forward walk in place with opposite arm swing, one full stride pair per second.',
    seconds: 1,
    loop: true,
    thumbAt: 0.08,
    sample: (f, _t, u) => {
      const p = u * TAU;
      walkLeg(f, 'L', p, 28, 1, 5, 52, 24);
      walkLeg(f, 'R', p + Math.PI, 28, 1, 5, 52, 24);
      f.core('Hips', 3, -6 * sin(p), 1.6 * cos(2 * p));
      f.core('Spine', 1, 4 * sin(p), 0).core('Spine1', 1, 3 * sin(p), 0).core('Spine2', 1, 3 * sin(p), 0).core('Head', 0, -3 * sin(p), 0);
      f.arm('L', 6 - 28 * sin(p), 9).arm('R', 6 + 28 * sin(p), 9);
      f.elbow('L', 16 + 16 * Math.max(0, -sin(p))).elbow('R', 16 + 16 * Math.max(0, sin(p)));
    },
  },
  {
    id: 'anim.run',
    name: 'Run cycle',
    description: 'A steady jog in place with a forward lean, a clear flight phase and bent, pumping elbows.',
    seconds: 0.72,
    loop: true,
    thumbAt: 0.1,
    sample: (f, _t, u) => {
      const p = u * TAU;
      walkLeg(f, 'L', p, 44, 12, 22, 86, 34);
      walkLeg(f, 'R', p + Math.PI, 44, 12, 22, 86, 34);
      f.core('Hips', 8, -8 * sin(p), 2 * cos(2 * p));
      f.core('Spine', 4, 8 * sin(p), 0).core('Spine1', 3, 6 * sin(p), 0).core('Spine2', 2, 5 * sin(p), 0).core('Head', -7, -4 * sin(p), 0);
      f.arm('L', 10 - 50 * sin(p), 8).arm('R', 10 + 50 * sin(p), 8);
      f.elbow('L', 96 + 14 * sin(p)).elbow('R', 96 - 14 * sin(p));
      f.hand('B', 'fist');
      f.lift = 0.07 * (1 - cos(2 * p)) * 0.5;
    },
  },
  {
    id: 'anim.wave',
    name: 'Wave',
    description: 'Raises the right hand, waves a few times and lowers it again, a friendly hello.',
    seconds: 2.6,
    loop: false,
    thumbAt: 0.4,
    sample: (f, _t, u) => {
      const k = sm(0, 0.18, u) * (1 - sm(0.82, 1, u));
      const wv = 24 * k * sin(u * TAU * 4.5);
      f.arm('R', lerp(6, 16, k), lerp(13, 72, k));
      f.set('R', 'ForeArm', 0, lerp(-12, 0, k), lerp(0, 84, k) + wv);
      f.set('R', 'Hand', 0, 0, wv * 0.35 - 4 * (1 - k));
      f.handMix('R', 'relaxed', 'open', k);
      f.add('R', 'Shoulder', 0, 0, 7 * k);
      f.bump('Head', 0, -7 * k, -5 * k).bump('Spine2', 0, 0, 3 * k);
      f.leg('L', 0, 3, 2).leg('R', 0, 2, -2);
    },
  },
  {
    id: 'anim.jump',
    name: 'Jump',
    description: 'A crouch, a spring straight up with the arms swinging overhead, a tucked hang and a soft landing.',
    seconds: 1.3,
    loop: false,
    thumbAt: 0.5,
    sample: (f, _t, u) => {
      const pts = (a: [number, number][]): number => curve(u, a);
      const thigh = pts([[0, 0], [0.22, 52], [0.36, 6], [0.5, 34], [0.7, 18], [0.8, 50], [0.94, 6], [1, 0]]);
      const knee = pts([[0, 0], [0.22, 78], [0.36, 6], [0.5, 56], [0.7, 30], [0.8, 74], [0.94, 8], [1, 0]]);
      const air = pts([[0.36, 0], [0.38, 1], [0.7, 1], [0.76, 0]]);
      f.leg('B', thigh, knee, 3);
      f.add('B', 'Foot', 28 * air, 0, 0);
      const spine = pts([[0, 0], [0.22, 18], [0.36, -4], [0.7, 0], [0.8, 14], [1, 0]]);
      f.core('Spine', 3 + spine * 0.4, 0, 0).core('Spine1', 2 + spine * 0.35, 0, 0).core('Spine2', 1 + spine * 0.25, 0, 0).core('Head', -pts([[0, 0], [0.22, 10], [0.4, -8], [0.8, 8], [1, 0]]), 0, 0);
      const fwd = pts([[0, 6], [0.22, -38], [0.38, 168], [0.7, 150], [0.82, 30], [1, 6]]);
      const out = pts([[0, 13], [0.22, 12], [0.38, -24], [0.7, -34], [0.82, 22], [1, 13]]);
      f.arm('B', fwd, out);
      f.elbow('B', pts([[0, 12], [0.22, 20], [0.38, 6], [0.82, 30], [1, 12]]));
      f.lift = 0.5 * sin(Math.PI * sm(0.36, 0.76, u));
    },
  },
  {
    id: 'anim.sit',
    name: 'Sit down',
    description: 'Leans forward, lowers onto an unseen seat and settles with the hands on the knees; plays once and holds.',
    seconds: 2.4,
    loop: false,
    thumbAt: 0.62,
    sample: (f, _t, u) => {
      const s = sm(0.14, 0.72, u);
      const settle = sm(0.72, 1, u);
      const lean = 16 * sin(Math.PI * sm(0.1, 0.8, u));
      f.leg('B', 90 * s, 90 * s, 3);
      f.core('Spine', 3 + lean * 0.5 - 1 * settle, 0, 0).core('Spine1', 2 + lean * 0.4, 0, 0).core('Spine2', 1 + lean * 0.3, 0, 0).core('Head', -lean * 0.5, 0, 0);
      f.arm('B', lerp(6, 38, sm(0.3, 0.9, u)), 13 + 3 * s).elbow('B', lerp(12, 62, sm(0.3, 0.9, u)));
      f.shift = [0, 0, -0.3 * s];
    },
  },
  {
    id: 'anim.clap',
    name: 'Clap',
    description: 'Applauds with two quick claps per loop, the forearms meeting in front of the chest.',
    seconds: 1,
    loop: true,
    thumbAt: 0.25,
    sample: (f, _t, u) => {
      const c = Math.pow(0.5 - 0.5 * cos(TAU * 2 * u), 0.7);
      f.arm('B', 52, 30).elbow('B', lerp(66, 94, c));
      f.hand('B', 'flat');
      f.bump('Spine', 2 * c, 0, 0).bump('Head', 2 * c, 0, 0).bump('Spine2', 1.5 * c, 0, 0);
      f.add('B', 'Shoulder', 0, 0, 2);
      f.leg('B', 3 * c, 5 * c, 4);
    },
  },
  {
    id: 'anim.nod',
    name: 'Nod',
    description: 'Two clear nods of the head, as in agreement; loops cleanly.',
    seconds: 1.2,
    loop: true,
    thumbAt: 0.25,
    sample: (f, _t, u) => {
      const n = 0.5 - 0.5 * cos(TAU * 2 * u);
      f.bump('Head', 15 * n, 0, 0).bump('Neck', 5 * n, 0, 0).bump('Spine2', 1.2 * n, 0, 0);
      f.leg('L', 1, 3, 3).leg('R', -1, 2, -3);
    },
  },
  {
    id: 'anim.shake',
    name: 'Shake head',
    description: 'Turns the head quickly from side to side, as in disagreement; loops cleanly.',
    seconds: 1.4,
    loop: true,
    thumbAt: 0.125,
    sample: (f, _t, u) => {
      const s = sin(TAU * 2 * u);
      f.bump('Head', 0, 28 * s, 2 * s).bump('Neck', 0, 10 * s, 0).bump('Spine2', 0, 2.5 * s, 0);
      f.leg('L', 1, 3, 3).leg('R', -1, 2, -3);
    },
  },
  {
    id: 'anim.look',
    name: 'Look around',
    description: 'Scans slowly left and then right, turning the head and shoulders, a watchful idle.',
    seconds: 4.4,
    loop: true,
    thumbAt: 0.25,
    sample: (f, _t, u) => {
      const w = sin(TAU * u);
      const yaw = 60 * Math.sign(w) * Math.pow(Math.abs(w), 0.75);
      f.bump('Head', 4 * sin(TAU * 2 * u + 0.6), yaw * 0.55, 0).bump('Neck', 0, yaw * 0.25, 0).bump('Spine2', 0, yaw * 0.12, 0).bump('Spine1', 0, yaw * 0.06, 0);
      f.core('Hips', 0, yaw * 0.04, 0);
      f.leg('L', 1, 3, 3).leg('R', -1, 2, -3);
    },
  },
  {
    id: 'anim.point',
    name: 'Point ahead',
    description: 'Raises the right arm and points straight ahead with the index finger, holds, then lowers.',
    seconds: 2.4,
    loop: false,
    thumbAt: 0.45,
    sample: (f, _t, u) => {
      const k = sm(0, 0.28, u) * (1 - sm(0.8, 1, u));
      f.arm('R', lerp(6, 86 + 2 * sin(TAU * 3 * u) * k, k), lerp(13, 10, k));
      f.elbow('R', lerp(12, 3, k));
      f.handMix('R', 'relaxed', 'point', sm(0.1, 0.35, u) * (1 - sm(0.75, 0.95, u)));
      f.bump('Spine2', 0, 10 * k, 0).bump('Spine1', 0, 5 * k, 0).bump('Head', 0, -7 * k, 0);
      f.leg('L', 3 * k + 1, 4, 3).leg('R', -3 * k, 2, -2);
    },
  },
  {
    id: 'anim.kneel',
    name: 'Kneel',
    description: 'Steps forward and drops onto the right knee, back straight; plays once and holds the kneel.',
    seconds: 2.2,
    loop: false,
    thumbAt: 0.8,
    sample: (f, _t, u) => {
      const s = sm(0.1, 0.78, u);
      f.leg('L', 88 * s, 90 * s, 0);
      f.set('R', 'UpLeg', 8 * s, 0, 0).set('R', 'Leg', 98 * s, 0, 0).set('R', 'Foot', -12 * s, 0, 0);
      const lean = 8 * sin(Math.PI * s);
      f.core('Spine', 3 + lean, 0, 0).core('Spine1', 2 + lean * 0.6, 0, 0).core('Neck', -2 - lean * 0.5, 0, 0);
      f.arm('L', lerp(6, 40, s), 14).elbow('L', lerp(12, 64, s)).arm('R', lerp(6, 8, s), 10).elbow('R', 18);
      f.shift = [0, 0, 0.04 * s];
    },
  },
  {
    id: 'anim.dance',
    name: 'Dance',
    description: 'An easy eight-beat groove with a bouncing knee, swaying hips and the arms lifting in turn.',
    seconds: 4,
    loop: true,
    thumbAt: 0.19,
    sample: (f, _t, u) => {
      const b = u * 8;
      const a = sin(Math.PI * b);
      const bounce = 0.5 - 0.5 * cos(TAU * b);
      const upL = Math.max(0, a);
      const upR = Math.max(0, -a);
      f.leg('L', 10 * bounce + 24 * upR, 20 * bounce + 46 * upR, 8 + 4 * upL);
      f.leg('R', 10 * bounce + 24 * upL, 20 * bounce + 46 * upL, 8 + 4 * upR);
      f.core('Hips', 0, 10 * a, 6 * a);
      f.core('Spine', 2, -8 * a, -3 * a).core('Spine1', 2, -5 * a, -2 * a).core('Spine2', 1, -4 * a, 0).core('Head', 4 * cos(TAU * b), 8 * a, 3 * a);
      f.arm('L', 8 + 24 * upL, 13 + 74 * upL).arm('R', 8 + 24 * upR, 13 + 74 * upR);
      f.elbow('L', 30 + 50 * upL).elbow('R', 30 + 50 * upR);
      f.hand('B', 'open');
      f.shift = [0.05 * a, 0, 0];
    },
  },
  {
    id: 'anim.punch',
    name: 'Punch',
    description: 'From a boxer guard, twists the hips and throws a straight right punch, then recovers; plays once.',
    seconds: 1.2,
    loop: false,
    thumbAt: 0.44,
    sample: (f, _t, u) => {
      const strike = sm(0.26, 0.42, u) * (1 - sm(0.52, 0.78, u));
      const guard = 1 - strike;
      const wind = sm(0.1, 0.26, u) * (1 - sm(0.26, 0.34, u));
      f.leg('L', 16, 18, 5).leg('R', -12, 24, -5);
      f.add('R', 'Foot', 14, 0, 0);
      f.hand('B', 'fist');
      f.arm('L', 30, 12).elbow('L', 112);
      f.arm('R', lerp(30, 87, strike) - 16 * wind, lerp(12, 2, strike)).elbow('R', lerp(112, 4, strike) + 10 * wind);
      const tw = lerp(-36, 6, strike) - 6 * wind;
      f.core('Hips', 0, 0.4 * tw, 0);
      f.bump('LeftUpLeg', 0, -0.4 * tw, 0).bump('RightUpLeg', 0, -0.4 * tw, 0);
      f.core('Spine', 4 + 2 * guard, 0.2 * tw, 0).core('Spine1', 3, 0.2 * tw, 0).core('Spine2', 2, 0.2 * tw, 0).core('Head', 6 - 4 * strike, -0.8 * tw, 0);
      f.shift = [0, 0, 0.06 * strike];
    },
  },
  {
    id: 'anim.bow',
    name: 'Bow',
    description: 'A polite bow from the waist with the hands in front, a pause, then back upright; plays once.',
    seconds: 2.6,
    loop: false,
    thumbAt: 0.42,
    sample: (f, _t, u) => {
      const b = sm(0.1, 0.42, u) * (1 - sm(0.62, 0.92, u));
      f.core('Spine', 3 + 14 * b, 0, 0).core('Spine1', 2 + 14 * b, 0, 0).core('Spine2', 1 + 12 * b, 0, 0).core('Neck', -2 + 6 * b, 0, 0).core('Head', 5 * b, 0, 0);
      f.arm('B', lerp(6, 24, b), lerp(13, 6, b)).elbow('B', lerp(12, 38, b));
      f.hand('B', 'flat');
      f.leg('B', 0, 2, 2);
      f.shift = [0, 0, -0.06 * b];
    },
  },
  {
    id: 'anim.turn',
    name: 'Turn in place',
    description: 'A full turn on the spot in small steps with the arms loose, ending where it began; loops cleanly.',
    seconds: 2.4,
    loop: true,
    thumbAt: 0.15,
    sample: (f, _t, u) => {
      const s = sin(TAU * 3 * u);
      f.core('Hips', 0, 360 * u, 0);
      f.leg('L', 2 + 14 * Math.max(0, s), 6 + 28 * Math.max(0, s), 4);
      f.leg('R', 2 + 14 * Math.max(0, -s), 6 + 28 * Math.max(0, -s), 4);
      f.arm('B', 6, 22).elbow('B', 18);
      f.core('Spine', 2, 0, 0);
    },
  },
  {
    id: 'anim.cheer',
    name: 'Cheer',
    description: 'Both arms thrown overhead in a V with a bouncing knee, a happy celebration; loops cleanly.',
    seconds: 1.6,
    loop: true,
    thumbAt: 0.1,
    sample: (f, _t, u) => {
      const bounce = 0.5 - 0.5 * cos(TAU * 2 * u);
      const pump = sin(TAU * 2 * u);
      f.arm('B', 152 + 8 * pump, -(38 + 6 * pump)).elbow('B', 8 + 14 * bounce);
      f.hand('B', 'open');
      f.leg('B', 8 * bounce, 16 * bounce, 7);
      f.core('Spine', -3 + 2 * bounce, 0, 0).core('Spine1', -3, 0, 0).core('Spine2', -3, 0, 0).core('Head', -10, 0, 0).core('Neck', -4, 0, 0);
      f.add('B', 'Shoulder', 0, 0, 10);
      f.lift = 0.05 * Math.max(0, sin(TAU * 2 * u - 0.5));
    },
  },
  {
    id: 'anim.shrug',
    name: 'Shrug',
    description: 'Lifts the shoulders with the palms turned up and the head tilted, a shrug of not knowing; plays once.',
    seconds: 1.8,
    loop: false,
    thumbAt: 0.5,
    sample: (f, _t, u) => {
      const k = sm(0.1, 0.32, u) * (1 - sm(0.62, 0.92, u));
      f.add('B', 'Shoulder', 0, 0, 14 * k);
      f.arm('B', lerp(6, 22, k), lerp(13, 30, k), -80 * k).elbow('B', lerp(12, 70, k));
      f.handMix('B', 'relaxed', 'open', k);
      f.bump('Head', -2 * k, 0, 9 * k).bump('Neck', 0, 0, 3 * k);
      f.leg('B', 0, 2, 4);
    },
  },
];

export function buildClip(def: MotionDef): THREE.AnimationClip {
  const frames = Math.max(2, Math.round(def.seconds * CLIP_FPS));
  const times = new Float32Array(frames + 1);
  const rot: Record<string, Float32Array> = {};
  for (const n of BONE_NAMES) rot[n] = new Float32Array((frames + 1) * 4);
  const hip = new Float32Array((frames + 1) * 3);
  const prev: Record<string, Quat4> = {};
  for (let i = 0; i <= frames; i++) {
    const u = i / frames;
    const t = u * def.seconds;
    times[i] = i === frames ? def.seconds : t;
    const f = new Frame();
    def.sample(f, t, u);
    const { quats, hips } = f.resolve();
    for (const n of BONE_NAMES) {
      let q = quats[n] as Quat4;
      const p = prev[n];
      if (p && p[0] * q[0] + p[1] * q[1] + p[2] * q[2] + p[3] * q[3] < 0) q = [-q[0], -q[1], -q[2], -q[3]];
      prev[n] = q;
      (rot[n] as Float32Array).set(q, i * 4);
    }
    hip.set(hips as V3, i * 3);
  }
  if (def.loop) {
    for (const n of BONE_NAMES) {
      const arr = rot[n] as Float32Array;
      arr.copyWithin(frames * 4, 0, 4);
    }
    hip.copyWithin(frames * 3, 0, 3);
  }
  const tracks: THREE.KeyframeTrack[] = [];
  const constant = (arr: Float32Array, size: number): boolean => {
    for (let i = size; i < arr.length; i++) if (Math.abs((arr[i] as number) - (arr[i % size] as number)) > 1e-5) return false;
    return true;
  };
  const endTimes = new Float32Array([0, def.seconds]);
  for (const n of BONE_NAMES) {
    const arr = rot[n] as Float32Array;
    if (constant(arr, 4)) tracks.push(new THREE.QuaternionKeyframeTrack(`${n}.quaternion`, endTimes, Float32Array.from([...arr.slice(0, 4), ...arr.slice(0, 4)])));
    else tracks.push(new THREE.QuaternionKeyframeTrack(`${n}.quaternion`, times, arr));
  }
  tracks.push(new THREE.VectorKeyframeTrack('Hips.position', times, hip));
  const clip = new THREE.AnimationClip(def.name, def.seconds, tracks);
  clip.userData = { kit: def.id, loop: def.loop, rig: 'humanoid', fps: CLIP_FPS, thumbAt: def.thumbAt };
  return clip;
}
