import * as THREE from 'three';
import { armchair, bench, bookshelf, car, crate, doorFrame, floorLamp, pine, plantPot, rock, signpost, streetLamp, stool, table, trafficCone, tree, type Draw } from './props';
import { Parts, rng, type V3 } from './util';

export interface SetDef {
  id: string;
  name: string;
  description: string;
  draw: Draw;
}

const place = (p: Parts, fn: Draw, pos: V3, rotY = 0, scale = 1): void => {
  p.scope(pos, [0, rotY, 0], scale, () => fn(p));
};

function sweep(profile: [number, number][], width: number): THREE.BufferGeometry {
  const n = profile.length;
  const pos = new Float32Array(n * 2 * 3);
  profile.forEach(([y, z], i) => {
    pos.set([-width / 2, y, z], i * 6);
    pos.set([width / 2, y, z], i * 6 + 3);
  });
  const idx: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const a = i * 2;
    const b = i * 2 + 1;
    const c = (i + 1) * 2;
    const d = (i + 1) * 2 + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const studio: Draw = (p) => {
  const prof: [number, number][] = [[0, 6]];
  prof.push([0, -1.2]);
  const R = 1.6;
  for (let i = 1; i <= 14; i++) {
    const a = (i / 14) * (Math.PI / 2);
    prof.push([R - Math.cos(a) * R, -1.2 - Math.sin(a) * R]);
  }
  prof.push([4.6, -1.2 - R]);
  p.add(sweep(prof, 10), 0xeeece6, 'soft');
  for (const s of [-1, 1]) {
    p.scope([s * 3.4, 0, 2.6], [0, -s * 38, 0], 1, () => {
      p.cyl(0.03, 0.03, 2.4, [0, 1.2, 0], 0x30343b, 'metal', [0, 0, 0], 8);
      for (const a of [0, 120, 240]) p.strut([0, 0.3, 0], [Math.sin((a * Math.PI) / 180) * 0.45, 0, Math.cos((a * Math.PI) / 180) * 0.45], 0.018, 0x30343b, 'metal', 6);
      p.rbox(1.1, 1.1, 0.35, 0.05, [0, 2.2, 0], 0x23262c);
      p.rbox(0.96, 0.96, 0.02, 0.02, [0, 2.2, 0.18], 0xfffbea, 'glow');
    });
  }
  p.cyl(0.9, 0.9, 0.012, [0, 0.006, 0], 0xd4d1c8, 'soft', [0, 0, 0], 40);
};

const roomCorner: Draw = (p) => {
  const wall = 0xe9e2d3;
  const trim = 0xf6f2ea;
  p.box(5.4, 0.1, 5.4, [0, -0.05, 0], 0x9b7551);
  for (let i = 0; i < 11; i++) p.box(5.4, 0.002, 0.012, [0, 0.001, -2.5 + i * 0.5], 0x7d5b3e);
  p.box(0.1, 2.8, 5.4, [-2.55, 1.4, 0], wall);
  const wx = 0.6;
  const ww = 1.5;
  const x0 = wx - ww / 2;
  const x1 = wx + ww / 2;
  const sill = 0.95;
  const head = 2.3;
  p.box(x0 + 2.6, 2.8, 0.1, [(-2.6 + x0) / 2, 1.4, -2.55], wall);
  p.box(2.7 - x1, 2.8, 0.1, [(x1 + 2.7) / 2, 1.4, -2.55], wall);
  p.box(ww, sill, 0.1, [wx, sill / 2, -2.55], wall);
  p.box(ww, 2.8 - head, 0.1, [wx, (head + 2.8) / 2, -2.55], wall);
  const gy = (sill + head) / 2;
  const gh = head - sill;
  p.box(ww, gh, 0.02, [wx, gy, -2.57], 0xdff0fc, 'glow');
  for (const x of [x0 + 0.03, x1 - 0.03]) p.box(0.06, gh, 0.14, [x, gy, -2.52], trim);
  for (const y of [sill + 0.03, head - 0.03]) p.box(ww, 0.06, 0.14, [wx, y, -2.52], trim);
  p.box(0.04, gh, 0.08, [wx, gy, -2.52], trim);
  p.box(ww, 0.04, 0.08, [wx, gy, -2.52], trim);
  p.box(ww + 0.2, 0.05, 0.28, [wx, sill - 0.025, -2.42], trim);
  p.box(5.2, 0.12, 0.03, [0.1, 0.06, -2.485], trim);
  p.box(0.03, 0.12, 5.2, [-2.485, 0.06, 0], trim);
  p.rbox(2.6, 0.025, 1.8, 0.01, [0.4, 0.014, 0.4], 0x8c4a4a, 'soft');
  p.rbox(2.3, 0.03, 1.5, 0.01, [0.4, 0.016, 0.4], 0xb86a5a, 'soft');
  p.box(0.03, 0.9, 0.7, [-2.47, 1.65, -0.8], 0x4a3626);
  p.box(0.015, 0.78, 0.58, [-2.455, 1.65, -0.8], 0xb8cfd8);
  p.box(0.012, 0.3, 0.4, [-2.45, 1.55, -0.78], 0xd8a24a);
  place(p, armchair, [-1.5, 0, -1.4], 40);
  place(p, bookshelf, [-2.3, 0, 1.0], 90);
  place(p, floorLamp, [-2.0, 0, -2.1], 0);
  place(p, plantPot, [2.0, 0, -2.0], 0, 1.2);
  place(p, table, [0.6, 0, 0.4], 0, 0.55);
};

const streetCorner: Draw = (p) => {
  const asphalt = 0x3a3d43;
  const walk = 0xbab6ac;
  p.box(34, 0.2, 34, [0, -0.1, 0], 0x6b6e66);
  p.box(34, 0.02, 6.4, [0, 0.01, 0], asphalt);
  p.box(6.4, 0.02, 34, [0, 0.01, 0], asphalt);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    p.box(13.6, 0.16, 13.6, [sx * 10.2, 0.08, sz * 10.2], walk);
    p.box(13.6, 0.04, 0.12, [sx * 10.2, 0.18, sz * 3.4], 0x8f8b82);
    p.box(0.12, 0.04, 13.6, [sx * 3.4, 0.18, sz * 10.2], 0x8f8b82);
  }
  for (let i = -4; i <= 4; i++) {
    p.box(0.5, 0.012, 2.6, [i * 0.8, 0.026, 4.7], 0xeeeeee);
    p.box(0.5, 0.012, 2.6, [i * 0.8, 0.026, -4.7], 0xeeeeee);
    p.box(2.6, 0.012, 0.5, [4.7, 0.026, i * 0.8], 0xeeeeee);
    p.box(2.6, 0.012, 0.5, [-4.7, 0.026, i * 0.8], 0xeeeeee);
  }
  for (let i = 0; i < 6; i++) {
    const t = 7.4 + i * 3;
    for (const [x, z, w, d] of [[t, 0, 1.4, 0.14], [-t, 0, 1.4, 0.14], [0, t, 0.14, 1.4], [0, -t, 0.14, 1.4]] as [number, number, number, number][]) p.box(w, 0.012, d, [x, 0.026, z], 0xe0b838);
  }
  const r = rng(31);
  const building = (cx: number, cz: number, w: number, d: number, h: number, color: number): void => {
    p.box(w, h, d, [cx, h / 2, cz], color);
    p.box(w + 0.3, 0.3, d + 0.3, [cx, h + 0.15, cz], 0x6e6a64);
    const cols = Math.floor(w / 2.2);
    const rows = Math.floor((h - 1.6) / 2.6);
    for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
      const lit = r() < 0.35;
      p.rbox(1.2, 1.5, 0.1, 0.02, [cx - w / 2 + 1.5 + i * 2.2, 3.2 + j * 2.6, cz + d / 2 + 0.03], lit ? 0xffe6a8 : 0x6f8aa3, lit ? 'glow' : 'glass');
    }
    p.box(1.6, 2.5, 0.12, [cx, 1.25, cz + d / 2 + 0.04], 0x4a3a30);
  };
  building(-9.5, -9.5, 9, 9, 11, 0xb86f55);
  building(9.5, -10, 9, 8, 14, 0x9aa7b0);
  building(-9.5, 9.5, 9, 7, 8, 0xd2c3a2);
  for (const [x, z] of [[-3.9, -3.9], [3.9, 3.9], [3.9, -3.9], [-3.9, 3.9]] as [number, number][]) place(p, streetLamp, [x, 0.16, z], x > 0 ? 90 : -90, 0.9);
  place(p, car, [-1.5, 0.02, 1.6], 90, 0.9);
  place(p, bench, [6.5, 0.16, 5.4], 180);
  place(p, signpost, [4.4, 0.16, -4.4], 0);
  for (let i = 0; i < 4; i++) place(p, trafficCone, [1.2 + i * 0.5, 0.02, -2.2], 0);
};

const forestClearing: Draw = (p) => {
  const r = rng(77);
  p.cyl(11, 11, 0.2, [0, -0.1, 0], 0x5f8c49, 'soft', [0, 0, 0], 48);
  p.cyl(4.2, 4.2, 0.02, [0, 0.01, 0], 0x7aa95b, 'soft', [0, 0, 0], 40);
  p.cyl(1.8, 1.8, 0.02, [0.4, 0.022, -0.3], 0x8ab769, 'soft', [0, 0, 0], 32);
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * Math.PI * 2 + (r() - 0.5) * 0.25;
    const d = 5.4 + r() * 4.3;
    const s = 0.8 + r() * 0.6;
    place(p, r() < 0.55 ? tree : pine, [Math.cos(a) * d, 0, Math.sin(a) * d], r() * 360, s);
  }
  for (let i = 0; i < 6; i++) {
    const a = r() * Math.PI * 2;
    const d = 3 + r() * 3;
    place(p, rock, [Math.cos(a) * d, 0, Math.sin(a) * d], r() * 360, 0.5 + r() * 0.7);
  }
  p.cyl(0.32, 0.36, 0.42, [-1.4, 0.21, 0.6], 0x7a5a3c, 'matte', [0, 0, 0], 14);
  p.cyl(0.27, 0.27, 0.02, [-1.4, 0.43, 0.6], 0xc7a272, 'matte', [0, 0, 0], 14);
  p.cyl(0.14, 0.14, 2.0, [1.6, 0.14, 1.6], 0x7a5a3c, 'matte', [0, 90, 90], 10);
  for (let i = 0; i < 70; i++) {
    const a = r() * Math.PI * 2;
    const d = 2 + r() * 8;
    const h = 0.14 + r() * 0.16;
    p.add(new THREE.ConeGeometry(0.05 + r() * 0.03, h, 5), r() < 0.5 ? 0x4f8a3f : 0x6aa84d, 'leaf', [Math.cos(a) * d, h / 2, Math.sin(a) * d]);
  }
  const flowers = [0xf4d35e, 0xf28ca0, 0xffffff, 0xb08ae0];
  for (let i = 0; i < 24; i++) {
    const a = r() * Math.PI * 2;
    const d = 1 + r() * 4.5;
    const x = Math.cos(a) * d;
    const z = Math.sin(a) * d;
    p.cyl(0.006, 0.006, 0.2, [x, 0.1, z], 0x4f8a3f, 'matte', [0, 0, 0], 4);
    p.sph(0.04, [x, 0.21, z], flowers[i % flowers.length] as number, 'matte', 1, 8);
  }
};

const stage: Draw = (p) => {
  const velvet = 0x8c1f2f;
  p.cyl(13, 13, 0.1, [0, -0.95, 2], 0x23252b, 'matte', [0, 0, 0], 40);
  p.rbox(7.2, 0.9, 5.2, 0.03, [0, -0.45, 0], 0x6a4a31);
  for (let i = 0; i < 18; i++) p.box(0.012, 0.004, 5.2, [-3.4 + i * 0.4, 0.002, 0], 0x4e3523);
  p.box(7.2, 0.1, 0.06, [0, -0.05, 2.62], 0xc9a640, 'metal');
  p.box(2, 0.3, 0.5, [2.2, -0.75, 3.35], 0x5b3e28);
  p.box(2, 0.6, 0.5, [2.2, -0.6, 2.85], 0x5b3e28);
  p.box(7.4, 6, 0.2, [0, 3, -2.7], 0x1d1f26);
  for (let i = 0; i < 22; i++) {
    const x = -3.5 + i * 0.335;
    const depth = 0.22 + 0.12 * Math.sin(i * 1.6);
    p.box(0.33, 5, depth, [x, 2.6, -2.5 + depth / 2], velvet, 'soft');
  }
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const depth = 0.3 + 0.12 * Math.sin(i * 2.1 + s);
      p.box(depth, 5, 0.5, [s * (3.45 - depth / 2 + 0.15), 2.6, 1.6 - i * 0.55], velvet, 'soft');
    }
  }
  p.box(7.6, 0.7, 0.4, [0, 5.3, 0.6], velvet, 'soft');
  p.box(7.6, 0.06, 0.06, [0, 4.94, 0.82], 0xc9a640, 'metal');
  for (const z of [-1.4, 0.6]) p.box(7.6, 0.14, 0.14, [0, 4.7, z], 0x2f333b, 'metal');
  for (let i = 0; i < 5; i++) {
    const x = -3 + i * 1.5;
    p.scope([x, 4.6, 0.6], [-28, 0, 0], 1, () => {
      p.cyl(0.14, 0.18, 0.34, [0, -0.2, 0], 0x23262c, 'metal', [0, 0, 0], 12);
      p.cyl(0.13, 0.13, 0.02, [0, -0.38, 0], 0xfff3c8, 'glow', [0, 0, 0], 12);
    });
  }
  place(p, stool, [-1.5, 0, -0.3], 0);
  place(p, crate, [2.3, 0, -1.4], 14, 0.9);
};

const hallway: Draw = (p) => {
  const wall = 0xe4dfd2;
  const len = 16;
  const z0 = -11;
  const cz = z0 + len / 2;
  p.box(3.2, 0.1, len, [0, -0.05, cz], 0x7a7f86);
  for (let i = 0; i < 16; i++) p.box(3.2, 0.004, 0.02, [0, 0.003, z0 + i + 0.5], 0x666b72);
  p.box(1.0, 0.012, len, [0, 0.008, cz], 0x8b3a3a, 'soft');
  for (const s of [-1, 1]) {
    p.box(0.1, 3.0, len, [s * 1.65, 1.5, cz], wall);
    p.box(0.03, 0.14, len, [s * 1.585, 0.07, cz], 0xf6f2ea);
    for (let i = 0; i < 4; i++) place(p, doorFrame, [s * 1.6, 0, z0 + 2 + i * 3.6], s > 0 ? -90 : 90, 1);
  }
  p.box(3.4, 3.0, 0.1, [0, 1.5, z0 - 0.05], wall);
  p.rbox(1.4, 1.2, 0.04, 0.02, [0, 1.7, z0 + 0.03], 0xdff0fc, 'glow');
  p.add(new THREE.PlaneGeometry(3.2, len), 0xf2efe8, 'soft', [0, 3.0, cz], [90, 0, 0]);
  for (let i = 0; i < 5; i++) p.rbox(0.9, 0.04, 0.3, 0.015, [0, 2.97, z0 + 2 + i * 3.2], 0xfffbe8, 'glow');
  place(p, bench, [1.1, 0, -2.5], -90, 0.8);
  place(p, plantPot, [-1.15, 0, 1.2], 0, 1.3);
};

export const SET_DEFS: SetDef[] = [
  { id: 'set.studio', name: 'Photo studio cyclorama', description: 'A seamless white sweep with two softbox lights on stands, for clean portraits and product shots.', draw: studio },
  { id: 'set.room', name: 'Room corner with window', description: 'A cosy corner with a wooden floor, a bright window, a rug, an armchair and a bookshelf.', draw: roomCorner },
  { id: 'set.street', name: 'Street corner', description: 'A city crossing with crosswalks, sidewalks, three buildings, lamp posts, a car and a bench.', draw: streetCorner },
  { id: 'set.forest', name: 'Forest clearing', description: 'A grassy clearing ringed by trees and pines, with a stump, a fallen log, rocks and wildflowers.', draw: forestClearing },
  { id: 'set.stage', name: 'Theatre stage', description: 'A wooden stage with red velvet curtains, a lighting truss with spotlights and steps down to the floor.', draw: stage },
  { id: 'set.hall', name: 'Corridor', description: 'A long indoor hallway with doors down both sides, ceiling lights, a runner rug and a window at the end.', draw: hallway },
];

export function buildSet(def: SetDef): THREE.Group {
  const p = new Parts();
  def.draw(p);
  return p.build(def.name);
}
