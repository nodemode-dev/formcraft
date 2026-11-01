import * as THREE from 'three';
import { Parts, rng, type V3 } from './util';

export type Draw = (p: Parts) => void;

export interface PropDef {
  id: string;
  name: string;
  description: string;
  draw: Draw;
}

const WOOD = 0xb07c4d;
const WOOD_DARK = 0x74502f;
const WOOD_LIGHT = 0xd0a674;
const IRON = 0x4a505a;
const STEEL = 0x9aa0aa;
const FABRIC = 0x5f7f9c;
const FABRIC_ALT = 0x7893ae;

const at = (p: Parts, pos: V3, rot: V3 | null, fn: () => void): void => {
  p.scope(pos, rot, null, fn);
};

export const chair: Draw = (p) => {
  p.rbox(0.44, 0.045, 0.44, 0.01, [0, 0.45, 0], WOOD);
  for (const x of [-0.19, 0.19]) {
    p.box(0.04, 0.43, 0.04, [x, 0.215, 0.19], WOOD_DARK);
    p.box(0.04, 0.95, 0.04, [x, 0.475, -0.19], WOOD_DARK);
  }
  p.rbox(0.36, 0.09, 0.025, 0.008, [0, 0.88, -0.19], WOOD);
  p.rbox(0.36, 0.09, 0.025, 0.008, [0, 0.72, -0.19], WOOD);
  p.box(0.34, 0.025, 0.025, [0, 0.16, 0.19], WOOD_DARK);
  p.box(0.34, 0.025, 0.025, [0, 0.16, -0.19], WOOD_DARK);
};

const sofaOf = (p: Parts, width: number, seats: number): void => {
  const arm = 0.16;
  p.rbox(width, 0.28, 0.9, 0.05, [0, 0.24, 0], FABRIC);
  p.rbox(width, 0.58, 0.22, 0.07, [0, 0.62, -0.34], FABRIC);
  for (const s of [-1, 1]) p.rbox(arm, 0.36, 0.86, 0.06, [s * (width / 2 - arm / 2), 0.46, 0.0], FABRIC);
  const inner = width - arm * 2;
  const cw = inner / seats;
  for (let i = 0; i < seats; i++) {
    const x = -inner / 2 + cw * (i + 0.5);
    p.rbox(cw - 0.02, 0.14, 0.62, 0.05, [x, 0.46, 0.08], FABRIC_ALT);
    p.rbox(cw - 0.06, 0.4, 0.14, 0.06, [x, 0.7, -0.17], FABRIC_ALT, 'matte', [-8, 0, 0]);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.cyl(0.03, 0.025, 0.1, [sx * (width / 2 - 0.1), 0.05, sz * 0.36], WOOD_DARK);
};

export const armchair: Draw = (p) => sofaOf(p, 0.95, 1);
export const sofa: Draw = (p) => sofaOf(p, 2.0, 3);

export const table: Draw = (p) => {
  p.rbox(1.3, 0.045, 0.75, 0.012, [0, 0.75, 0], WOOD);
  p.box(1.12, 0.07, 0.05, [0, 0.69, 0.3], WOOD_DARK);
  p.box(1.12, 0.07, 0.05, [0, 0.69, -0.3], WOOD_DARK);
  for (const x of [-0.58, 0.58]) for (const z of [-0.3, 0.3]) p.box(0.06, 0.73, 0.06, [x, 0.365, z], WOOD_DARK);
};

export const stool: Draw = (p) => {
  p.cyl(0.18, 0.17, 0.05, [0, 0.55, 0], WOOD_LIGHT);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    p.strut([Math.cos(a) * 0.1, 0.53, Math.sin(a) * 0.1], [Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2], 0.022, WOOD_DARK);
  }
  p.tor(0.155, 0.012, [0, 0.22, 0], WOOD_DARK, 'matte', [90, 0, 0]);
};

export const bench: Draw = (p) => {
  for (let i = 0; i < 3; i++) p.rbox(1.6, 0.04, 0.12, 0.01, [0, 0.45, 0.14 - i * 0.14], WOOD);
  for (let i = 0; i < 3; i++) p.rbox(1.6, 0.1, 0.03, 0.01, [0, 0.62 + i * 0.13, -0.19], WOOD, 'matte', [-6, 0, 0]);
  for (const x of [-0.72, 0.72]) {
    p.box(0.05, 0.45, 0.05, [x, 0.225, 0.19], IRON, 'metal');
    p.box(0.05, 0.45, 0.05, [x, 0.225, -0.19], IRON, 'metal');
    p.box(0.05, 0.05, 0.46, [x, 0.43, 0], IRON, 'metal');
    p.box(0.05, 0.62, 0.05, [x, 0.74, -0.22], IRON, 'metal', [-6, 0, 0]);
  }
};

export const floorLamp: Draw = (p) => {
  p.cyl(0.16, 0.18, 0.03, [0, 0.015, 0], IRON, 'metal');
  p.cyl(0.012, 0.012, 1.5, [0, 0.77, 0], IRON, 'metal');
  p.cyl(0.17, 0.25, 0.32, [0, 1.62, 0], 0xf3e2b5, 'glow');
  p.cyl(0.05, 0.05, 0.04, [0, 1.8, 0], IRON, 'metal');
};

export const tableLamp: Draw = (p) => {
  p.lathe([[0, 0], [0.09, 0], [0.1, 0.04], [0.07, 0.14], [0.035, 0.2], [0.015, 0.22], [0.012, 0.3], [0, 0.3]], [0, 0, 0], 0xd8d2c4, 'gloss', 20);
  p.cyl(0.1, 0.17, 0.2, [0, 0.4, 0], 0xf3e2b5, 'glow');
  p.cyl(0.03, 0.03, 0.03, [0, 0.51, 0], IRON, 'metal');
};

export const crate: Draw = (p) => {
  p.box(0.52, 0.52, 0.52, [0, 0.27, 0], WOOD_DARK);
  for (const [x, z, ry] of [[0, 0.265, 0], [0, -0.265, 0], [0.265, 0, 90], [-0.265, 0, 90]] as [number, number, number][]) {
    at(p, [x, 0.27, z], [0, ry, 0], () => {
      for (const y of [-0.19, 0, 0.19]) p.box(0.54, 0.14, 0.025, [0, y, 0], WOOD);
      for (const sx of [-0.235, 0.235]) p.box(0.06, 0.54, 0.035, [sx, 0, 0], WOOD_LIGHT);
    });
  }
  p.box(0.56, 0.03, 0.56, [0, 0.545, 0], WOOD);
};

export const barrel: Draw = (p) => {
  const prof: [number, number][] = [[0, 0], [0.22, 0], [0.26, 0.08], [0.3, 0.3], [0.315, 0.45], [0.3, 0.6], [0.26, 0.82], [0.22, 0.9], [0.205, 0.9], [0, 0.88]];
  p.lathe(prof, [0, 0, 0], 0xa56b3b, 'matte', 24);
  for (const [y, r] of [[0.12, 0.262], [0.3, 0.304], [0.6, 0.304], [0.78, 0.262]] as [number, number][]) p.tor(r, 0.014, [0, y, 0], IRON, 'metal', [90, 0, 0], Math.PI * 2, 28);
};

export const bottle: Draw = (p) => {
  const prof: [number, number][] = [[0, 0], [0.036, 0], [0.04, 0.012], [0.04, 0.15], [0.034, 0.19], [0.016, 0.24], [0.014, 0.3], [0.017, 0.305], [0.017, 0.318], [0, 0.318]];
  p.lathe(prof, [0, 0, 0], 0x3f8f58, 'glass', 18);
  p.lathe([[0, 0.01], [0.034, 0.01], [0.036, 0.1], [0, 0.1]], [0, 0, 0], 0x7a2b2b, 'matte', 14);
  p.cyl(0.019, 0.019, 0.02, [0, 0.325, 0], 0xd9b25f, 'metal');
};

export const mug: Draw = (p) => {
  p.lathe([[0, 0], [0.036, 0], [0.042, 0.01], [0.044, 0.09], [0.04, 0.092], [0.038, 0.014], [0, 0.014]], [0, 0, 0], 0xf0eee8, 'gloss', 20);
  p.cyl(0.039, 0.039, 0.004, [0, 0.074, 0], 0x4a2f20, 'gloss');
  p.tor(0.026, 0.007, [0.05, 0.05, 0], 0xf0eee8, 'gloss', [0, 0, -90], Math.PI, 12);
};

export const bookStack: Draw = (p) => {
  const cols = [0x9c3d3d, 0x3d6a9c, 0x4a8a58, 0xc29a3c, 0x6c4a8a];
  let y = 0;
  const r = rng(11);
  cols.forEach((c, i) => {
    const h = 0.035 + r() * 0.03;
    const w = 0.26 - i * 0.012;
    const d = 0.18 - i * 0.006;
    p.rbox(w, h, d, 0.004, [(r() - 0.5) * 0.02, y + h / 2, (r() - 0.5) * 0.02], c, 'matte', [0, (r() - 0.5) * 26, 0]);
    p.box(w - 0.012, h - 0.008, d + 0.004, [0, y + h / 2, 0.002], 0xf0e8d0, 'soft');
    y += h;
  });
};

export const plantPot: Draw = (p) => {
  p.lathe([[0, 0], [0.09, 0], [0.12, 0.28], [0.135, 0.3], [0.135, 0.33], [0.115, 0.33], [0.115, 0.3], [0, 0.3]], [0, 0, 0], 0xb85c3a, 'matte', 20);
  p.cyl(0.115, 0.115, 0.02, [0, 0.31, 0], 0x4a3626, 'matte');
  const r = rng(5);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * 360 + r() * 20;
    const t = 18 + r() * 38;
    const len = 0.28 + r() * 0.22;
    at(p, [0, 0.31, 0], [0, a, 0], () => {
      const tr = (t * Math.PI) / 180;
      p.add(new THREE.SphereGeometry(0.5, 10, 8), i % 2 ? 0x4e9a58 : 0x3f8a4c, 'leaf', [Math.sin(tr) * len * 0.5, Math.cos(tr) * len * 0.5, 0], [0, 0, -t], [0.12, len, 0.03]);
    });
  }
};

const canopy = (p: Parts, seed: number, base: V3, spread: number, count: number, size: number, tint: number[]): void => {
  const r = rng(seed);
  for (let i = 0; i < count; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * spread;
    const y = (r() - 0.3) * spread * 0.8;
    p.rock(size * (0.7 + r() * 0.5), [base[0] + Math.cos(a) * d, base[1] + y, base[2] + Math.sin(a) * d], tint[i % tint.length] as number, seed + i * 7, 1, 1, 0.16, 'leaf');
  }
};

export const tree: Draw = (p) => {
  p.cyl(0.13, 0.2, 2.3, [0, 1.15, 0], 0x6a4a31, 'matte', [0, 0, 0], 10);
  p.cyl(0.07, 0.11, 0.9, [0.28, 2.1, 0], 0x6a4a31, 'matte', [0, 0, -50], 8);
  canopy(p, 3, [0, 3.5, 0], 0.9, 7, 1.15, [0x4f9a4b, 0x5fae57, 0x46893f]);
};

export const pine: Draw = (p) => {
  p.cyl(0.1, 0.16, 1.2, [0, 0.6, 0], 0x5e4330, 'matte', [0, 0, 0], 8);
  const tiers: [number, number, number][] = [[1.3, 1.35, 1.2], [1.95, 1.1, 1.1], [2.55, 0.85, 1.0], [3.1, 0.6, 0.9], [3.6, 0.38, 0.8]];
  tiers.forEach(([y, r, h], i) => p.add(new THREE.ConeGeometry(r, h, 9), i % 2 ? 0x2f6f45 : 0x3a7d4f, 'leaf', [0, y + h / 2, 0], [0, i * 20, 0], 1, true));
};

export const rock: Draw = (p) => {
  p.rock(0.55, [0, 0.3, 0], 0x8a8e94, 21, [1.25, 0.82, 1], 1, 0.2);
  p.rock(0.25, [0.62, 0.12, 0.3], 0x7c8086, 9, [1, 0.8, 1.1], 1, 0.2);
};

export const doorFrame: Draw = (p) => {
  for (const x of [-0.5, 0.5]) p.box(0.1, 2.1, 0.16, [x, 1.05, 0], 0xe8e2d4);
  p.box(1.1, 0.1, 0.16, [0, 2.15, 0], 0xe8e2d4);
  at(p, [-0.45, 0, 0.02], [0, -38, 0], () => {
    p.rbox(0.88, 2.0, 0.045, 0.006, [0.44, 1.0, 0], WOOD);
    p.rbox(0.62, 0.8, 0.012, 0.004, [0.44, 1.45, 0.025], WOOD_LIGHT);
    p.rbox(0.62, 0.8, 0.012, 0.004, [0.44, 0.55, 0.025], WOOD_LIGHT);
    p.sph(0.03, [0.78, 1.0, 0.05], 0xc9a640, 'metal');
  });
};

export const windowFrame: Draw = (p) => {
  const c = 0xf0ece2;
  p.box(0.07, 1.4, 0.12, [-0.6, 0.7, 0], c);
  p.box(0.07, 1.4, 0.12, [0.6, 0.7, 0], c);
  p.box(1.27, 0.07, 0.12, [0, 1.365, 0], c);
  p.box(1.27, 0.07, 0.12, [0, 0.035, 0], c);
  p.box(1.4, 0.05, 0.22, [0, -0.02, 0.05], c);
  p.box(0.035, 1.3, 0.05, [0, 0.7, 0], c);
  p.box(1.2, 0.035, 0.05, [0, 0.72, 0], c);
  p.box(1.17, 1.27, 0.012, [0, 0.7, 0], 0xbfdcf0, 'glass');
};

export const car: Draw = (p) => {
  const body = 0xc2402f;
  p.rbox(1.78, 0.5, 4.2, 0.14, [0, 0.58, 0], body, 'gloss');
  p.rbox(1.58, 0.52, 2.2, 0.17, [0, 1.06, -0.25], body, 'gloss');
  p.rbox(1.5, 0.38, 2.12, 0.1, [0, 1.08, -0.25], 0x9fc4de, 'glass');
  p.box(1.6, 0.06, 0.06, [0, 1.08, 0.82], body, 'gloss');
  p.box(1.6, 0.06, 0.06, [0, 1.08, -1.3], body, 'gloss');
  for (const x of [-1, 1]) p.box(0.05, 0.4, 2.14, [x * 0.77, 1.08, -0.25], body, 'gloss');
  p.rbox(1.82, 0.18, 0.2, 0.05, [0, 0.38, 2.1], 0x2b2f36);
  p.rbox(1.82, 0.18, 0.2, 0.05, [0, 0.38, -2.1], 0x2b2f36);
  for (const x of [-0.62, 0.62]) {
    p.rbox(0.3, 0.12, 0.05, 0.03, [x, 0.7, 2.1], 0xfff2c4, 'glow');
    p.rbox(0.3, 0.1, 0.05, 0.03, [x, 0.72, -2.1], 0xd8302a, 'glow');
  }
  for (const x of [-0.9, 0.9]) for (const z of [-1.3, 1.3]) {
    p.cyl(0.34, 0.34, 0.24, [x, 0.34, z], 0x23262c, 'matte', [0, 0, 90], 20);
    p.cyl(0.19, 0.19, 0.26, [x, 0.34, z], STEEL, 'metal', [0, 0, 90], 14);
  }
};

export const trafficCone: Draw = (p) => {
  p.rbox(0.42, 0.04, 0.42, 0.012, [0, 0.02, 0], 0xe0661b);
  p.cyl(0.045, 0.16, 0.62, [0, 0.35, 0], 0xf0701c, 'matte', [0, 0, 0], 20);
  const rAt = (y: number): number => 0.16 - 0.115 * ((y - 0.04) / 0.62);
  for (const y of [0.3, 0.46]) p.cyl(rAt(y + 0.04) + 0.003, rAt(y - 0.04) + 0.003, 0.08, [0, y, 0], 0xf4f4f0, 'matte', [0, 0, 0], 20);
};

export const ladder: Draw = (p) => {
  at(p, [0, 0, 0], [-14, 0, 0], () => {
    for (const x of [-0.22, 0.22]) p.box(0.045, 2.4, 0.03, [x, 1.2, 0], WOOD_LIGHT);
    for (let i = 0; i < 8; i++) p.cyl(0.014, 0.014, 0.44, [0, 0.3 + i * 0.29, 0], WOOD, 'matte', [0, 0, 90], 8);
  });
};

export const bookshelf: Draw = (p) => {
  const w = 0.95;
  const h = 1.9;
  const d = 0.32;
  for (const x of [-w / 2, w / 2]) p.box(0.035, h, d, [x, h / 2, 0], WOOD_DARK);
  p.box(w, h, 0.015, [0, h / 2, -d / 2 + 0.007], WOOD_DARK);
  const r = rng(17);
  const cols = [0x9c3d3d, 0x3d6a9c, 0x4a8a58, 0xc29a3c, 0x6c4a8a, 0xd8d0bc, 0x2f4858];
  for (let s = 0; s < 6; s++) {
    const y = 0.04 + s * 0.36;
    p.box(w, 0.03, d, [0, y, 0], WOOD);
    if (s === 5) break;
    let x = -w / 2 + 0.05;
    while (x < w / 2 - 0.08) {
      const bw = 0.025 + r() * 0.03;
      const bh = 0.22 + r() * 0.1;
      if (r() < 0.1) {
        x += 0.1;
        continue;
      }
      p.box(bw, bh, d - 0.07, [x + bw / 2, y + 0.015 + bh / 2, 0.01], cols[Math.floor(r() * cols.length)] as number);
      x += bw + 0.004;
    }
  }
  p.box(w + 0.04, 0.04, d + 0.02, [0, h, 0], WOOD);
};

export const streetLamp: Draw = (p) => {
  p.cyl(0.1, 0.14, 0.3, [0, 0.15, 0], IRON, 'metal', [0, 0, 0], 12);
  p.cyl(0.05, 0.07, 4.4, [0, 2.4, 0], IRON, 'metal', [0, 0, 0], 12);
  p.box(0.07, 0.07, 1.0, [0, 4.55, 0.4], IRON, 'metal');
  p.rbox(0.28, 0.1, 0.5, 0.04, [0, 4.55, 0.85], IRON, 'metal');
  p.rbox(0.2, 0.03, 0.4, 0.01, [0, 4.485, 0.85], 0xfff0c0, 'glow');
};

export const fence: Draw = (p) => {
  for (const x of [-1, 1]) p.box(0.1, 1.15, 0.1, [x, 0.575, 0], WOOD_DARK);
  for (const y of [0.35, 0.8]) p.box(2.1, 0.07, 0.04, [0, y, -0.06], WOOD_DARK);
  for (let i = 0; i < 9; i++) {
    const x = -0.84 + i * 0.21;
    p.box(0.14, 1.0, 0.03, [x, 0.5, 0.0], WOOD_LIGHT);
    p.add(new THREE.ConeGeometry(0.1, 0.1, 4), WOOD_LIGHT, 'matte', [x, 1.05, 0], [0, 45, 0], [1, 1, 0.3]);
  }
};

export const signpost: Draw = (p) => {
  p.cyl(0.04, 0.05, 2.3, [0, 1.15, 0], WOOD_DARK, 'matte', [0, 0, 0], 10);
  at(p, [0, 1.95, 0.05], [0, 8, 0], () => {
    p.rbox(0.8, 0.22, 0.03, 0.01, [0.2, 0, 0], 0xd9b878);
    p.add(new THREE.ConeGeometry(0.11, 0.18, 3), 0xd9b878, 'matte', [0.64, 0, 0], [0, 0, -90], [1, 1, 0.14]);
  });
  at(p, [0, 1.62, 0.05], [0, -14, 0], () => {
    p.rbox(0.8, 0.22, 0.03, 0.01, [-0.2, 0, 0], 0xc9a15c);
    p.add(new THREE.ConeGeometry(0.11, 0.18, 3), 0xc9a15c, 'matte', [-0.64, 0, 0], [0, 0, 90], [1, 1, 0.14]);
  });
};

export const suitcase: Draw = (p) => {
  p.rbox(0.56, 0.4, 0.22, 0.04, [0, 0.2, 0], 0x7b3f2a, 'gloss');
  p.rbox(0.58, 0.02, 0.23, 0.01, [0, 0.2, 0], 0x4b2a1c, 'matte');
  for (const x of [-0.17, 0.17]) p.rbox(0.03, 0.4, 0.235, 0.008, [x, 0.2, 0], 0x4b2a1c);
  p.tor(0.06, 0.01, [0, 0.42, 0], IRON, 'metal', [0, 0, 0], Math.PI, 12);
  for (const x of [-0.12, 0.12]) p.sph(0.022, [x, 0.2, 0.115], 0xc9a640, 'metal');
  for (const x of [-0.22, 0.22]) p.cyl(0.02, 0.02, 0.03, [x, -0.005, 0.07], IRON);
};

export const bucket: Draw = (p) => {
  p.lathe([[0, 0], [0.1, 0], [0.145, 0.28], [0.15, 0.285], [0.14, 0.285], [0.095, 0.015], [0, 0.015]], [0, 0, 0], 0x7f8791, 'metal', 20);
  p.tor(0.145, 0.012, [0, 0.27, 0], 0x6a717b, 'metal', [90, 0, 0], Math.PI * 2, 24);
  p.tor(0.15, 0.007, [0, 0.28, 0], STEEL, 'metal', [0, 0, 0], Math.PI, 20);
};

export const campfire: Draw = (p) => {
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    p.rock(0.1, [Math.cos(a) * 0.38, 0.06, Math.sin(a) * 0.38], 0x8b8f94, 40 + i, [1.1, 0.8, 1], 1, 0.2);
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    p.strut([Math.cos(a) * 0.3, 0.05, Math.sin(a) * 0.3], [-Math.cos(a) * 0.05, 0.28, -Math.sin(a) * 0.05], 0.045, 0x5c3f28, 'matte', 8);
  }
  p.cyl(0.0, 0.17, 0.5, [0, 0.4, 0], 0xf08a24, 'glow', [0, 0, 0], 9);
  p.cyl(0.0, 0.1, 0.34, [0.02, 0.35, 0.02], 0xffd055, 'glow', [0, 0, 0], 8);
  p.cyl(0.18, 0.2, 0.02, [0, 0.01, 0], 0x2c2420, 'matte', [0, 0, 0], 14);
};

export const PROP_DEFS: PropDef[] = [
  { id: 'obj.chair', name: 'Wooden chair', description: 'A plain four-legged dining chair with a slatted back, facing forward.', draw: chair },
  { id: 'obj.armchair', name: 'Armchair', description: 'A deep upholstered armchair with rolled arms and a loose seat cushion.', draw: armchair },
  { id: 'obj.sofa', name: 'Three-seat sofa', description: 'A wide fabric sofa with three cushions, for living-room and waiting-room scenes.', draw: sofa },
  { id: 'obj.table', name: 'Dining table', description: 'A sturdy rectangular wooden table at standard dining height.', draw: table },
  { id: 'obj.stool', name: 'Round stool', description: 'A backless stool with a round seat and three splayed legs.', draw: stool },
  { id: 'obj.bench', name: 'Park bench', description: 'A slatted wooden bench on iron frames, long enough for two people.', draw: bench },
  { id: 'obj.floorlamp', name: 'Floor lamp', description: 'A tall standing lamp with a glowing fabric shade and a round iron base.', draw: floorLamp },
  { id: 'obj.tablelamp', name: 'Table lamp', description: 'A small ceramic lamp with a lit shade, sized for a desk or bedside.', draw: tableLamp },
  { id: 'obj.crate', name: 'Wooden crate', description: 'A slatted shipping crate with corner battens, good for stacking or sitting on.', draw: crate },
  { id: 'obj.barrel', name: 'Barrel', description: 'A bulging oak barrel bound with two pairs of iron hoops.', draw: barrel },
  { id: 'obj.bottle', name: 'Glass bottle', description: 'A green glass bottle with a label and a gold cap, about thirty centimetres tall.', draw: bottle },
  { id: 'obj.mug', name: 'Coffee mug', description: 'A white ceramic mug with a handle and a dark drink inside.', draw: mug },
  { id: 'obj.books', name: 'Book stack', description: 'Five hardback books in different colours, piled slightly askew.', draw: bookStack },
  { id: 'obj.plantpot', name: 'Potted plant', description: 'A terracotta pot with a bushy green houseplant.', draw: plantPot },
  { id: 'obj.tree', name: 'Leafy tree', description: 'A broad deciduous tree with a rounded canopy, about five metres tall.', draw: tree },
  { id: 'obj.pine', name: 'Pine tree', description: 'A tiered evergreen with dark layered branches, about four metres tall.', draw: pine },
  { id: 'obj.rock', name: 'Boulder', description: 'A faceted grey boulder with a smaller stone beside it.', draw: rock },
  { id: 'obj.door', name: 'Door and frame', description: 'A white door frame with a wooden door standing slightly ajar.', draw: doorFrame },
  { id: 'obj.window', name: 'Window frame', description: 'A white four-pane window with a sill and translucent glass, standing on its own.', draw: windowFrame },
  { id: 'obj.car', name: 'Compact car', description: 'A low-poly red hatchback with glass, wheels and lights, nose pointing forward.', draw: car },
  { id: 'obj.cone', name: 'Traffic cone', description: 'An orange road cone with two white stripes on a square base.', draw: trafficCone },
  { id: 'obj.ladder', name: 'Leaning ladder', description: 'A wooden ladder tilted back as if resting against a wall.', draw: ladder },
  { id: 'obj.bookshelf', name: 'Bookshelf', description: 'A tall five-shelf bookcase filled with books of every colour.', draw: bookshelf },
  { id: 'obj.streetlamp', name: 'Street lamp', description: 'A tall iron lamp post with a swan-neck arm and a lit lantern.', draw: streetLamp },
  { id: 'obj.fence', name: 'Picket fence', description: 'A two-metre section of pointed wooden fence between two posts.', draw: fence },
  { id: 'obj.signpost', name: 'Signpost', description: 'A wooden post with two blank arrow boards pointing opposite ways.', draw: signpost },
  { id: 'obj.suitcase', name: 'Suitcase', description: 'A brown hard-shell suitcase with straps, a handle and brass catches.', draw: suitcase },
  { id: 'obj.bucket', name: 'Metal bucket', description: 'A galvanised steel bucket with a swinging handle.', draw: bucket },
  { id: 'obj.campfire', name: 'Campfire', description: 'A ring of stones around crossed logs and a glowing flame.', draw: campfire },
];

export function buildProp(def: PropDef): THREE.Group {
  const p = new Parts();
  def.draw(p);
  return p.build(def.name);
}
