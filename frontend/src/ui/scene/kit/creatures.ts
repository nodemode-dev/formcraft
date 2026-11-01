import * as THREE from 'three';
import { Parts, capsuleRings, finishGeometry, mergeParts, skinByAxis, skinRigid, tube, type Stop, type V3 } from './util';

export interface CreatureDef {
  id: string;
  name: string;
  description: string;
  rig?: string;
  build: () => THREE.Object3D;
}

interface CBone {
  name: string;
  parent: string | null;
  at: V3;
}

class Rigged {
  readonly names: string[];
  readonly index: Record<string, number> = {};
  readonly at: Record<string, V3> = {};
  readonly bones: THREE.Bone[] = [];
  readonly parts: THREE.BufferGeometry[] = [];

  constructor(defs: CBone[]) {
    this.names = defs.map((d) => d.name);
    const byName: Record<string, THREE.Bone> = {};
    defs.forEach((d, i) => {
      this.index[d.name] = i;
      this.at[d.name] = d.at;
      const bone = new THREE.Bone();
      bone.name = d.name;
      const pa = d.parent ? (this.at[d.parent] as V3) : ([0, 0, 0] as V3);
      bone.position.set(d.at[0] - pa[0], d.at[1] - pa[1], d.at[2] - pa[2]);
      if (d.parent) (byName[d.parent] as THREE.Bone).add(bone);
      byName[d.name] = bone;
      this.bones.push(bone);
    });
  }

  seg(from: string, to: string | V3, r0: number, r1: number, color: number, o: { before?: string; after?: string; blend?: number; flat?: number; radial?: number; capA?: boolean } = {}): void {
    const a = this.at[from] as V3;
    const b = typeof to === 'string' ? (this.at[to] as V3) : to;
    const dir: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const len = Math.hypot(dir[0], dir[1], dir[2]);
    const bl = Math.min(o.blend ?? Math.max(r0, r1) * 0.6, len * 0.45);
    const stops: Stop[] = [];
    const idx = (n: string): number => this.index[n] as number;
    if (o.before) stops.push({ s: -bl, bone: idx(o.before) }, { s: bl, bone: idx(from) });
    else stops.push({ s: 0, bone: idx(from) });
    if (o.after) stops.push({ s: len - bl, bone: idx(from) }, { s: len + bl, bone: idx(o.after) });
    const g = tube(a, dir, capsuleRings(len, r0, r1, o.flat ?? 1, 5, 2, o.capA ?? true, true), o.radial ?? 12);
    skinByAxis(g, a, dir, stops);
    finishGeometry(g, color);
    this.parts.push(g);
  }

  blob(bone: string, at: V3, r: number, scale: V3, color: number): void {
    const g = new THREE.SphereGeometry(r, 14, 10);
    g.scale(scale[0], scale[1], scale[2]);
    g.translate(at[0], at[1], at[2]);
    skinRigid(g, this.index[bone] as number);
    finishGeometry(g, color);
    this.parts.push(g);
  }

  cone(bone: string, at: V3, r: number, h: number, rot: V3, color: number, scale: V3 = [1, 1, 1]): void {
    const g = new THREE.ConeGeometry(r, h, 8);
    g.scale(scale[0], scale[1], scale[2]);
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler((rot[0] * Math.PI) / 180, (rot[1] * Math.PI) / 180, (rot[2] * Math.PI) / 180, 'YXZ')));
    g.translate(at[0], at[1], at[2]);
    skinRigid(g, this.index[bone] as number);
    finishGeometry(g, color);
    this.parts.push(g);
  }

  finish(name: string, rig: string): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    group.add(this.bones[0] as THREE.Bone);
    const mesh = new THREE.SkinnedMesh(mergeParts(this.parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 }));
    mesh.name = 'Body';
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    group.updateMatrixWorld(true);
    mesh.bind(new THREE.Skeleton(this.bones));
    group.userData.kit = { rig };
    for (const g of this.parts) g.dispose();
    return group;
  }
}

function runner(): THREE.Object3D {
  const fur = 0xc98a4f;
  const dark = 0x6b4630;
  const cream = 0xf0e2c6;
  const defs: CBone[] = [
    { name: 'Root', parent: null, at: [0, 0.56, 0] },
    { name: 'Spine', parent: 'Root', at: [0, 0.6, 0.26] },
    { name: 'Chest', parent: 'Spine', at: [0, 0.63, 0.5] },
    { name: 'Neck', parent: 'Chest', at: [0, 0.7, 0.62] },
    { name: 'Head', parent: 'Neck', at: [0, 0.82, 0.74] },
    { name: 'Tail1', parent: 'Root', at: [0, 0.56, -0.12] },
    { name: 'Tail2', parent: 'Tail1', at: [0, 0.5, -0.34] },
    { name: 'Tail3', parent: 'Tail2', at: [0, 0.44, -0.56] },
  ];
  for (const [side, x] of [['Left', 0.09], ['Right', -0.09]] as [string, number][]) {
    defs.push(
      { name: `Front${side}Upper`, parent: 'Chest', at: [x, 0.56, 0.5] },
      { name: `Front${side}Lower`, parent: `Front${side}Upper`, at: [x, 0.33, 0.53] },
      { name: `Front${side}Paw`, parent: `Front${side}Lower`, at: [x, 0.08, 0.52] },
      { name: `Hind${side}Upper`, parent: 'Root', at: [x, 0.54, 0.0] },
      { name: `Hind${side}Lower`, parent: `Hind${side}Upper`, at: [x, 0.3, -0.06] },
      { name: `Hind${side}Paw`, parent: `Hind${side}Lower`, at: [x, 0.07, -0.03] },
    );
  }
  const r = new Rigged(defs);
  r.seg('Root', 'Spine', 0.12, 0.125, fur, { flat: 1.05, radial: 14 });
  r.seg('Spine', 'Chest', 0.125, 0.13, fur, { before: 'Root', after: 'Chest', flat: 1.05, radial: 14 });
  r.seg('Chest', 'Neck', 0.125, 0.07, fur, { before: 'Spine', after: 'Neck', radial: 14 });
  r.seg('Neck', 'Head', 0.065, 0.075, fur, { before: 'Chest', after: 'Head' });
  r.blob('Head', [0, 0.84, 0.77], 0.09, [0.9, 0.95, 1.05], fur);
  r.seg('Head', [0, 0.82, 0.96], 0.058, 0.03, cream, { flat: 0.85, radial: 10 });
  r.blob('Head', [0, 0.825, 1.0], 0.026, [1, 0.8, 1], 0x2c2a2a);
  for (const x of [-1, 1]) {
    r.cone('Head', [x * 0.065, 0.96, 0.74], 0.04, 0.14, [-10, 0, -x * 12], dark, [1, 1, 0.5]);
    r.blob('Head', [x * 0.055, 0.86, 0.84], 0.016, [1, 1, 1], 0x2c2a2a);
  }
  r.seg('Tail1', 'Tail2', 0.07, 0.085, fur, { before: 'Root', after: 'Tail2' });
  r.seg('Tail2', 'Tail3', 0.085, 0.07, fur, { before: 'Tail1', after: 'Tail3' });
  r.seg('Tail3', [0, 0.38, -0.78], 0.07, 0.03, cream, { before: 'Tail2' });
  for (const side of ['Left', 'Right']) {
    r.seg(`Front${side}Upper`, `Front${side}Lower`, 0.052, 0.036, fur, { before: 'Chest', after: `Front${side}Lower`, blend: 0.04 });
    r.seg(`Front${side}Lower`, `Front${side}Paw`, 0.034, 0.024, dark, { before: `Front${side}Upper`, after: `Front${side}Paw`, blend: 0.03 });
    r.seg(`Hind${side}Upper`, `Hind${side}Lower`, 0.062, 0.04, fur, { before: 'Root', after: `Hind${side}Lower`, blend: 0.05 });
    r.seg(`Hind${side}Lower`, `Hind${side}Paw`, 0.036, 0.024, dark, { before: `Hind${side}Upper`, after: `Hind${side}Paw`, blend: 0.03 });
    const f = side === 'Left' ? 1 : -1;
    r.blob(`Front${side}Paw`, [f * 0.09, 0.03, 0.55], 0.035, [0.9, 0.6, 1.5], dark);
    r.blob(`Hind${side}Paw`, [f * 0.09, 0.03, -0.01], 0.037, [0.9, 0.6, 1.5], dark);
  }
  return r.finish('Meadow runner', 'quadruped');
}

function bird(): THREE.Object3D {
  const body = 0x5aa6c8;
  const belly = 0xf3ead4;
  const defs: CBone[] = [
    { name: 'Root', parent: null, at: [0, 0.22, 0] },
    { name: 'Body', parent: 'Root', at: [0, 0.3, 0] },
    { name: 'Head', parent: 'Body', at: [0, 0.5, 0.12] },
    { name: 'Tail', parent: 'Body', at: [0, 0.28, -0.2] },
    { name: 'LeftWing', parent: 'Body', at: [0.14, 0.36, 0.02] },
    { name: 'LeftWingTip', parent: 'LeftWing', at: [0.3, 0.33, -0.06] },
    { name: 'RightWing', parent: 'Body', at: [-0.14, 0.36, 0.02] },
    { name: 'RightWingTip', parent: 'RightWing', at: [-0.3, 0.33, -0.06] },
  ];
  const r = new Rigged(defs);
  r.blob('Body', [0, 0.32, 0], 0.2, [0.9, 0.95, 1.05], body);
  r.blob('Body', [0, 0.27, 0.06], 0.16, [0.86, 0.9, 1.0], belly);
  r.blob('Head', [0, 0.52, 0.13], 0.12, [1, 1, 1], body);
  r.cone('Head', [0, 0.5, 0.27], 0.035, 0.1, [90, 0, 0], 0xf0a53a);
  for (const x of [-1, 1]) {
    r.blob('Head', [x * 0.075, 0.55, 0.2], 0.02, [1, 1, 1], 0x1c1c22);
    r.seg(x > 0 ? 'LeftWing' : 'RightWing', x > 0 ? 'LeftWingTip' : 'RightWingTip', 0.045, 0.03, 0x3f89ac, { flat: 0.35, radial: 10 });
    r.cone(x > 0 ? 'LeftWingTip' : 'RightWingTip', [x * 0.36, 0.32, -0.08], 0.04, 0.12, [0, 0, -x * 90], 0x3f89ac, [1, 1, 0.3]);
  }
  r.cone('Tail', [0, 0.27, -0.28], 0.08, 0.2, [-100, 0, 0], 0x3f89ac, [1, 1, 0.25]);
  r.cone('Root', [0.06, 0.07, 0.02], 0.012, 0.14, [0, 0, 0], 0xf0a53a);
  r.cone('Root', [-0.06, 0.07, 0.02], 0.012, 0.14, [0, 0, 0], 0xf0a53a);
  r.blob('Root', [0.06, 0.012, 0.05], 0.03, [1, 0.35, 1.5], 0xf0a53a);
  r.blob('Root', [-0.06, 0.012, 0.05], 0.03, [1, 0.35, 1.5], 0xf0a53a);
  return r.finish('Round bird', 'bird');
}

function blob(): THREE.Object3D {
  const p = new Parts();
  p.sph(0.4, [0, 0.3, 0], 0x58c7a4, 'gloss', [1, 0.78, 1], 28);
  p.sph(0.24, [0.06, 0.62, 0.02], 0x72d8b6, 'gloss', [1, 0.7, 1], 20);
  for (const x of [-1, 1]) {
    p.sph(0.07, [x * 0.14, 0.38, 0.33], 0xffffff, 'gloss', [1, 1.15, 0.6], 14);
    p.sph(0.034, [x * 0.14, 0.38, 0.37], 0x20303a, 'gloss', 1, 10);
  }
  p.add(new THREE.TorusGeometry(0.07, 0.012, 6, 16, Math.PI), 0x20303a, 'matte', [0, 0.27, 0.37], [0, 0, 180], [1, 0.7, 1]);
  p.sph(0.07, [0.38, 0.04, 0.2], 0x58c7a4, 'gloss', [1, 0.5, 1], 12);
  p.sph(0.05, [-0.42, 0.03, -0.1], 0x58c7a4, 'gloss', [1, 0.5, 1], 12);
  return p.build('Gel blob');
}

function drake(): THREE.Object3D {
  const scale = 0xb8503a;
  const belly = 0xf0c98a;
  const horn = 0xf4ecd8;
  const p = new Parts();
  p.add(new THREE.SphereGeometry(0.4, 22, 16), scale, 'matte', [0, 0.72, 0], [0, 0, 0], [0.7, 0.62, 1.1]);
  p.add(new THREE.SphereGeometry(0.38, 20, 14), belly, 'matte', [0, 0.62, 0.04], [0, 0, 0], [0.55, 0.5, 1.0]);
  p.strut([0, 0.86, 0.34], [0, 1.18, 0.5], 0.12, scale, 'matte', 12);
  p.sph(0.16, [0, 1.26, 0.58], scale, 'matte', [1, 0.95, 1.1], 16);
  p.add(new THREE.CapsuleGeometry(0.075, 0.18, 6, 10), scale, 'matte', [0, 1.22, 0.78], [90, 0, 0]);
  for (const x of [-1, 1]) {
    p.sph(0.03, [x * 0.1, 1.32, 0.66], 0xf2d044, 'matte', 1, 8);
    p.sph(0.014, [x * 0.1, 1.32, 0.685], 0x1c1c22, 'matte', 1, 6);
    p.add(new THREE.ConeGeometry(0.035, 0.22, 7), horn, 'matte', [x * 0.1, 1.42, 0.5], [-40, 0, -x * 20]);
  }
  let prev: V3 = [0, 0.62, -0.34];
  for (let i = 0; i < 6; i++) {
    const next: V3 = [Math.sin(i * 0.6) * 0.2, 0.55 - i * 0.05, -0.34 - (i + 1) * 0.3];
    p.strut(prev, next, 0.17 - i * 0.025, scale, 'matte', 10);
    p.sph(0.17 - i * 0.025, next, scale, 'matte', 1, 10);
    prev = next;
  }
  for (let i = 0; i < 6; i++) p.add(new THREE.ConeGeometry(0.04, 0.12, 5), horn, 'matte', [0, 0.97 - i * 0.04, 0.3 - i * 0.2], [0, 0, 0]);
  for (const x of [-1, 1]) {
    p.scope([x * 0.3, 1.0, 0.0], [0, x * 20, x * -10], 1, () => {
      p.add(new THREE.ConeGeometry(0.5, 0.9, 3), 0x8e3a2a, 'matte', [x * 0.45, 0.2, -0.2], [0, 0, -x * 90], [1, 1, 0.12]);
    });
    p.strut([x * 0.2, 0.48, 0.26], [x * 0.22, 0.05, 0.3], 0.07, scale, 'matte', 10);
    p.strut([x * 0.2, 0.48, -0.2], [x * 0.22, 0.05, -0.16], 0.08, scale, 'matte', 10);
    p.sph(0.08, [x * 0.22, 0.04, 0.34], horn, 'matte', [1, 0.5, 1.5], 8);
    p.sph(0.085, [x * 0.22, 0.04, -0.12], horn, 'matte', [1, 0.5, 1.5], 8);
  }
  return p.build('Little drake');
}

function fin(p: Parts, outline: Array<[number, number]>, color: number, x: number, thick = 0.014): void {
  const shape = new THREE.Shape();
  outline.forEach(([z, y], i) => (i === 0 ? shape.moveTo(-z, y) : shape.lineTo(-z, y)));
  shape.closePath();
  p.add(new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false }), color, 'matte', [x - thick / 2, 0, 0], [0, 90, 0], 1, true);
}

function fish(): THREE.Object3D {
  const p = new Parts();
  const brick = 0xc4503a;
  const lift = Math.asin(0.3);
  const seam = Math.PI / 2 + lift;
  p.add(new THREE.SphereGeometry(0.3, 28, 12, 0, Math.PI * 2, 0, seam), 0x6f973f, 'gloss', [0, 0.45, 0], [0, 0, 0], [0.34, 0.66, 1.75]);
  p.add(new THREE.SphereGeometry(0.3, 28, 8, 0, Math.PI * 2, seam, Math.PI - seam), 0xdde5d4, 'gloss', [0, 0.45, 0], [0, 0, 0], [0.34, 0.66, 1.75]);
  for (const z of [0.3, 0.18, 0.06, -0.06, -0.18, -0.3]) {
    const k = Math.sqrt(1 - (z / 0.525) ** 2);
    const band = new THREE.TorusGeometry(0.198 * k - 0.004, 0.017, 6, 28, Math.PI + 2 * lift);
    band.rotateZ(-lift);
    p.add(band, 0x2c4423, 'matte', [0, 0.45, z], [0, 0, 0], [0.515, 1, 1]);
  }
  fin(p, [[0.3, 0.59], [0.28, 0.8], [0.22, 0.7], [0.18, 0.84], [0.11, 0.72], [0.06, 0.85], [-0.01, 0.73], [-0.05, 0.82], [-0.12, 0.64], [-0.12, 0.62]], 0x3f5f2b, 0);
  fin(p, [[-0.15, 0.62], [-0.17, 0.77], [-0.25, 0.8], [-0.34, 0.74], [-0.42, 0.62], [-0.43, 0.54]], 0x8a9a3a, 0);
  fin(p, [[-0.46, 0.51], [-0.64, 0.58], [-0.82, 0.72], [-0.73, 0.45], [-0.82, 0.18], [-0.64, 0.32], [-0.46, 0.39]], brick, 0);
  fin(p, [[-0.08, 0.28], [-0.11, 0.12], [-0.19, 0.16], [-0.27, 0.12], [-0.34, 0.28]], brick, 0);
  for (const x of [-1, 1]) {
    fin(p, [[0.26, 0.27], [0.22, 0.1], [0.12, 0.14], [0.1, 0.26]], brick, x * 0.05);
    fin(p, [[0.3, 0.45], [0.26, 0.53], [0.19, 0.55], [0.12, 0.5], [0.1, 0.43], [0.14, 0.37], [0.22, 0.35], [0.28, 0.38]], 0xcdb96c, x * 0.097, 0.012);
    p.sph(0.09, [x * 0.066, 0.45, 0.31], 0xa7b866, 'gloss', [0.35, 0.9, 0.6], 12);
    p.sph(0.05, [x * 0.075, 0.5, 0.38], 0xe0b030, 'gloss', 1, 12);
    p.sph(0.026, [x * 0.11, 0.5, 0.392], 0x10161a, 'gloss', 1, 8);
  }
  return p.build('Striped perch');
}

export const CREATURE_DEFS: CreatureDef[] = [
  { id: 'creature.runner', name: 'Meadow runner', description: 'A lean four-legged animal with a bushy tail, rigged with its own skeleton for posing.', rig: 'quadruped', build: runner },
  { id: 'creature.bird', name: 'Round bird', description: 'A plump blue songbird with a cream belly and posable wings, rigged with a small skeleton.', rig: 'bird', build: bird },
  { id: 'creature.blob', name: 'Gel blob', description: 'A wobbly mint-green slime with big eyes and a tiny smile, a friendly little monster.', build: blob },
  { id: 'creature.drake', name: 'Little drake', description: 'A small red dragon with folded wings, bright horns, a spiked back and a long curling tail.', build: drake },
  { id: 'creature.fish', name: 'Striped perch', description: 'A slim green-and-silver perch with dark vertical bands, a spiny back fin and brick-red lower fins, made for pond, river and lake scenes.', build: fish },
];
