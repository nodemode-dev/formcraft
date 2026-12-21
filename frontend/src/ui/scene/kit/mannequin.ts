import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { BONE_INDEX, FINGER_NAMES, FINGER_TIPS, HUMANOID_RIG, createBones, pos } from './rig';
import { capsuleRings, finishGeometry, mergeParts, skinByAxis, skinRigid, smoothRings, tube, type Ring, type Stop, type V3 } from './util';

export interface BodyColors {
  body: number;
  joint: number;
  head: number;
  ends: number;
  accent: number;
}

export interface BodySpec {
  id: string;
  name: string;
  description: string;
  scale: number;
  look: 'smooth' | 'wood' | 'block';
  limb: number;
  torso: [number, number];
  head: [number, number, number];
  colors: BodyColors;
}

export const BODY_SPECS: BodySpec[] = [
  {
    id: 'char.mannequin',
    name: 'Neutral mannequin',
    description: 'A smooth grey figure with average proportions, the all-round stand-in for any person in a scene.',
    scale: 1,
    look: 'smooth',
    limb: 1,
    torso: [1, 1],
    head: [1, 1, 1],
    colors: { body: 0xc3c7cf, joint: 0xc3c7cf, head: 0xd0d3da, ends: 0xc3c7cf, accent: 0x9aa1ad },
  },
  {
    id: 'char.wooden',
    name: 'Wooden artist figure',
    description: 'A jointed drawing-desk figure in warm wood with dark ball joints, made for studying poses.',
    scale: 0.98,
    look: 'wood',
    limb: 0.8,
    torso: [0.92, 0.95],
    head: [0.88, 1, 0.9],
    colors: { body: 0xc99a62, joint: 0x6e4a2a, head: 0xdcae78, ends: 0xc99a62, accent: 0x8a5e36 },
  },
  {
    id: 'char.sturdy',
    name: 'Sturdy figure',
    description: 'A broad, heavy-set figure with wide shoulders and thick limbs, for strong or bulky characters.',
    scale: 1.04,
    look: 'smooth',
    limb: 1.3,
    torso: [1.22, 1.16],
    head: [1.1, 1, 1.1],
    colors: { body: 0x7f98b0, joint: 0x7f98b0, head: 0x93abc2, ends: 0x58708a, accent: 0x58708a },
  },
  {
    id: 'char.small',
    name: 'Small figure',
    description: 'A toy-like figure with an outsized head and a short reach, about a metre and a quarter tall.',
    scale: 0.66,
    look: 'smooth',
    limb: 1.08,
    torso: [1, 1.05],
    head: [1.42, 1.38, 1.4],
    colors: { body: 0xe2b87c, joint: 0xe2b87c, head: 0xedc791, ends: 0xcf9a5c, accent: 0xcf9a5c },
  },
  {
    id: 'char.slim',
    name: 'Slim figure',
    description: 'A tall, lean figure with long lines and narrow shoulders, useful for elegant or lanky characters.',
    scale: 1.09,
    look: 'smooth',
    limb: 0.76,
    torso: [0.84, 0.84],
    head: [0.88, 1.02, 0.88],
    colors: { body: 0xa7b1d6, joint: 0xa7b1d6, head: 0xb9c2e2, ends: 0x8792bd, accent: 0x8792bd },
  },
  {
    id: 'char.blocky',
    name: 'Blocky figure',
    description: 'A robot-like figure built from rounded blocks with bright joints, easy to read at any distance.',
    scale: 1,
    look: 'block',
    limb: 1.05,
    torso: [1.05, 1.05],
    head: [1.05, 0.95, 1.05],
    colors: { body: 0xe6e1d6, joint: 0xd8782c, head: 0xf0ece3, ends: 0xcfc9bb, accent: 0x2f3440 },
  },
];

interface SegOpts {
  before?: string;
  after?: string;
  blend?: number;
  flat?: number;
  color: number;
  radial?: number;
  caps?: number;
  mids?: number;
  box?: boolean;
  capA?: boolean;
  capB?: boolean;
}

function buildGeometry(spec: BodySpec): THREE.BufferGeometry {
  const list: THREE.BufferGeometry[] = [];
  const idx = (n: string): number => BONE_INDEX[n] as number;
  const k = spec.limb;
  const col = spec.colors;
  const [tw, td] = spec.torso;
  const [hx, hy, hz] = spec.head;
  const isBox = spec.look === 'block';
  const isWood = spec.look === 'wood';

  const keep = (g: THREE.BufferGeometry, color: number): void => {
    finishGeometry(g, color);
    list.push(g);
  };

  const seg = (from: string, to: string | V3, r0: number, r1: number, o: SegOpts): void => {
    const a = pos(from);
    const b = typeof to === 'string' ? pos(to) : to;
    const dir: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(dir[0], dir[1], dir[2]);
    const bl = Math.min(o.blend ?? Math.max(r0, r1) * 0.55, len * 0.45);
    const stops: Stop[] = [];
    if (o.before) stops.push({ s: -bl, bone: idx(o.before) }, { s: bl, bone: idx(from) });
    else stops.push({ s: 0, bone: idx(from) });
    if (o.after) stops.push({ s: len - bl, bone: idx(from) }, { s: len + bl, bone: idx(o.after) });
    const flat = o.flat ?? 1;
    const capA = o.capA ?? true;
    const capB = o.capB ?? true;
    const n = [Math.abs(dir[0]), Math.abs(dir[1]), Math.abs(dir[2])];
    const major = Math.max(n[0] as number, n[1] as number, n[2] as number);
    const aligned = major > 0.999 * len;
    let g: THREE.BufferGeometry;
    if (o.box && aligned) {
      const total = len + (capA ? r0 : 0) + (capB ? r1 : 0);
      const mid = ((capB ? r1 : 0) - (capA ? r0 : 0)) / 2 + len / 2;
      const ra = (r0 + r1) / 2;
      const rb = ra * flat;
      const along = n[0] === major ? 0 : n[1] === major ? 1 : 2;
      const size: V3 = along === 0 ? [total, ra * 2, rb * 2] : along === 1 ? [ra * 2, total, rb * 2] : [ra * 2, rb * 2, total];
      g = new RoundedBoxGeometry(size[0], size[1], size[2], 2, Math.min(ra, rb) * 0.55);
      const sgn = (dir[along] as number) > 0 ? 1 : -1;
      const c: V3 = [a[0], a[1], a[2]];
      c[along] = (c[along] as number) + sgn * mid;
      g.translate(c[0], c[1], c[2]);
    } else {
      g = tube(a, dir, capsuleRings(len, r0, r1, flat, o.caps ?? 5, o.mids ?? 2, capA, capB), o.radial ?? 14);
    }
    skinByAxis(g, a, dir, stops);
    keep(g, o.color);
  };

  const ball = (bone: string, r: number, color: number, scale: V3 = [1, 1, 1]): void => {
    const g = new THREE.SphereGeometry(r, 14, 10);
    g.scale(scale[0], scale[1], scale[2]);
    const p = pos(bone);
    g.translate(p[0], p[1], p[2]);
    skinRigid(g, idx(bone));
    keep(g, color);
  };

  const torsoStops: Stop[] = [
    { s: 0.97, bone: idx('Hips') },
    { s: 1.06, bone: idx('Spine') },
    { s: 1.17, bone: idx('Spine1') },
    { s: 1.29, bone: idx('Spine2') },
    { s: 1.42, bone: idx('Spine2') },
    { s: 1.5, bone: idx('Neck') },
  ];

  const torsoRings = (pts: [number, number, number][]): Ring[] => smoothRings(pts.map((p) => [p[0], p[1] * tw, p[2] * td]), 3);

  if (isBox) {
    const parts: [number, number, number, number, number, number, number][] = [
      [0.3 * tw, 0.17, 0.2 * td, 0.04, 0.92, 0, 0],
      [0.25 * tw, 0.15, 0.17 * td, 0.035, 1.07, 0, 0],
      [0.34 * tw, 0.27, 0.21 * td, 0.05, 1.31, 0, 0],
    ];
    parts.forEach((p, i) => {
      const g = new RoundedBoxGeometry(p[0], p[1], p[2], 3, p[3]);
      g.translate(0, p[4], p[5]);
      skinByAxis(g, [0, 0, 0], [0, 1, 0], torsoStops);
      keep(g, i === 1 ? col.joint : col.body);
    });
  } else if (isWood) {
    const pelvis = tube([0, 0, 0], [0, 1, 0], torsoRings([[0.84, 0, 0], [0.855, 0.08, 0.055], [0.9, 0.145, 0.09], [0.96, 0.16, 0.1], [1.0, 0.12, 0.08], [1.02, 0, 0]]), 18);
    skinByAxis(pelvis, [0, 0, 0], [0, 1, 0], torsoStops);
    keep(pelvis, col.body);
    ball('Spine1', 0.075, col.joint, [1 * tw, 0.9, 1 * td]);
    const chest = tube([0, 0, 0], [0, 1, 0], torsoRings([[1.13, 0, 0], [1.145, 0.07, 0.05], [1.2, 0.15, 0.095], [1.3, 0.175, 0.108], [1.4, 0.168, 0.098], [1.45, 0.115, 0.075], [1.49, 0.056, 0.05], [1.51, 0, 0]]), 18);
    skinByAxis(chest, [0, 0, 0], [0, 1, 0], torsoStops);
    keep(chest, col.body);
  } else {
    const t = tube(
      [0, 0, 0],
      [0, 1, 0],
      torsoRings([
        [0.835, 0, 0],
        [0.85, 0.085, 0.06],
        [0.89, 0.15, 0.095],
        [0.96, 0.166, 0.103],
        [1.04, 0.142, 0.088],
        [1.12, 0.14, 0.09],
        [1.22, 0.16, 0.1],
        [1.32, 0.172, 0.106],
        [1.4, 0.166, 0.097],
        [1.45, 0.115, 0.074],
        [1.49, 0.056, 0.05],
        [1.51, 0, 0],
      ]),
      20,
    );
    skinByAxis(t, [0, 0, 0], [0, 1, 0], torsoStops);
    keep(t, col.body);
  }

  const neckR = (isWood ? 0.036 : 0.044) * (0.8 + 0.2 * k);
  seg('Neck', 'Head', neckR, neckR * 0.92, { before: 'Spine2', after: 'Head', blend: 0.025, color: col.body, box: false, caps: 4 });

  const headRx = 0.083 * hx;
  const headRy = 0.115 * hy;
  const headRz = 0.098 * hz;
  const hp = pos('Head');
  const headY = hp[1] + headRy * 0.78;
  const headZ = hp[2] + 0.008;
  if (isBox) {
    const g = new RoundedBoxGeometry(headRx * 2, headRy * 1.9, headRz * 2, 3, 0.04);
    g.translate(hp[0], headY, headZ);
    skinRigid(g, idx('Head'));
    keep(g, col.head);
    const visor = new RoundedBoxGeometry(headRx * 1.7, headRy * 0.55, 0.03, 2, 0.012);
    visor.translate(hp[0], headY + headRy * 0.1, headZ + headRz - 0.004);
    skinRigid(visor, idx('Head'));
    keep(visor, col.accent);
  } else {
    const g = new THREE.SphereGeometry(1, 22, 16);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const f = 1 - 0.14 * ((1 - y) / 2);
      p.setXYZ(i, p.getX(i) * f * headRx, y * headRy, p.getZ(i) * f * headRz);
    }
    g.computeVertexNormals();
    g.translate(hp[0], headY, headZ);
    skinRigid(g, idx('Head'));
    keep(g, col.head);
    const nose = new THREE.SphereGeometry(0.016, 10, 8);
    nose.scale(0.8, 1.15, 1.1);
    nose.translate(hp[0], headY - headRy * 0.12, headZ + headRz * 0.96);
    skinRigid(nose, idx('Head'));
    keep(nose, col.head);
  }

  const sides: ('Left' | 'Right')[] = ['Left', 'Right'];
  for (const s of sides) {
    const arm0 = 0.047 * k;
    const fore0 = 0.04 * k;
    seg(`${s}Shoulder`, `${s}Arm`, 0.038 * (0.8 + 0.2 * k), 0.046 * k, { before: 'Spine2', after: `${s}Arm`, blend: 0.03, color: col.body, box: isBox, flat: 1 });
    seg(`${s}Arm`, `${s}ForeArm`, arm0, arm0 * 0.85, { before: `${s}Shoulder`, after: `${s}ForeArm`, blend: 0.035 * k, color: col.body, box: isBox });
    seg(`${s}ForeArm`, `${s}Hand`, fore0, fore0 * 0.75, { before: `${s}Arm`, after: `${s}Hand`, blend: 0.03 * k, color: col.body, box: isBox });

    const sx = s === 'Left' ? 1 : -1;
    const hand = pos(`${s}Hand`);
    const palmRings: Ring[] = [
      { s: 0, a: 0, b: 0 },
      { s: 0.006, a: 0.015, b: 0.028 },
      { s: 0.03, a: 0.017, b: 0.038 },
      { s: 0.07, a: 0.014, b: 0.04 },
      { s: 0.094, a: 0.01, b: 0.033 },
      { s: 0.102, a: 0, b: 0 },
    ];
    const palm = tube(hand, [sx, 0, 0], palmRings.map((r) => ({ s: r.s, a: r.a * (0.8 + 0.2 * k), b: r.b * (0.8 + 0.2 * k) })), 10);
    skinByAxis(palm, hand, [sx, 0, 0], [
      { s: -0.03, bone: idx(`${s}ForeArm`) },
      { s: 0.02, bone: idx(`${s}Hand`) },
    ]);
    keep(palm, col.ends);

    for (const f of FINGER_NAMES) {
      const b1 = `${s}Hand${f}1`;
      const b2 = `${s}Hand${f}2`;
      const tip = FINGER_TIPS[`${s}${f}`] as V3;
      const p2 = pos(b2);
      const end: V3 = [p2[0] + tip[0], p2[1] + tip[1], p2[2] + tip[2]];
      const base = (f === 'Thumb' ? 0.0115 : f === 'Pinky' ? 0.0085 : 0.0102) * (0.7 + 0.3 * k);
      seg(b1, b2, base, base * 0.92, { before: `${s}Hand`, after: b2, blend: 0.008, color: col.ends, radial: 8, caps: 3, mids: 0 });
      seg(b2, end, base * 0.92, base * 0.72, { before: b1, blend: 0.008, color: col.ends, radial: 8, caps: 3, mids: 0 });
    }

    const thigh0 = 0.088 * k;
    seg(`${s}UpLeg`, `${s}Leg`, thigh0, thigh0 * 0.68, { before: 'Hips', after: `${s}Leg`, blend: 0.05 * k, color: col.body, box: isBox });
    const shin0 = 0.058 * k;
    seg(`${s}Leg`, `${s}Foot`, shin0, shin0 * 0.64, { before: `${s}UpLeg`, after: `${s}Foot`, blend: 0.04 * k, color: col.body, box: isBox });

    const fx = pos(`${s}Foot`)[0];
    const fw = 0.78 + 0.22 * k;
    const footRings: Ring[] = [
      { s: 0, a: 0, b: 0 },
      { s: 0.012, a: 0.026, b: 0.028 },
      { s: 0.04, a: 0.04, b: 0.042 },
      { s: 0.1, a: 0.043, b: 0.042 },
      { s: 0.17, a: 0.047, b: 0.034 },
      { s: 0.23, a: 0.042, b: 0.026 },
      { s: 0.272, a: 0.03, b: 0.02 },
      { s: 0.292, a: 0, b: 0 },
    ];
    const foot = tube([fx, 0.042, -0.065], [0, 0, 1], footRings.map((r) => ({ s: r.s, a: r.a * fw, b: r.b })), 12);
    skinByAxis(foot, [fx, 0.042, -0.065], [0, 0, 1], [
      { s: 0.165, bone: idx(`${s}Foot`) },
      { s: 0.245, bone: idx(`${s}ToeBase`) },
    ]);
    keep(foot, col.ends);

    if (isWood || isBox) {
      const jr = isBox ? 0.05 : 0.058;
      ball(`${s}Arm`, jr * (0.7 + 0.3 * k), col.joint);
      ball(`${s}ForeArm`, jr * 0.8 * (0.7 + 0.3 * k), col.joint);
      ball(`${s}Hand`, jr * 0.55, col.joint);
      ball(`${s}UpLeg`, jr * 1.15 * (0.7 + 0.3 * k), col.joint);
      ball(`${s}Leg`, jr * 0.95 * (0.7 + 0.3 * k), col.joint);
      ball(`${s}Foot`, jr * 0.65, col.joint);
    }
  }
  if (isWood || isBox) ball('Neck', isBox ? 0.04 : 0.042, col.joint);

  return mergeParts(list);
}

export function buildCharacter(spec: BodySpec): THREE.Group {
  const set = createBones();
  const group = new THREE.Group();
  group.name = spec.name;
  group.add(set.root);
  const geo = buildGeometry(spec);
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 }));
  mesh.name = 'Body';
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  group.updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(set.bones));
  group.scale.setScalar(spec.scale);
  group.userData.kit = { id: spec.id, rig: HUMANOID_RIG, height: 1.76 * spec.scale };
  return group;
}
