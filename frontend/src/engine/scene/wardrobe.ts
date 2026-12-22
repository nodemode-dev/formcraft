import { Surface } from './surface';

export interface Skinned {
  positions: Float32Array;
  normals: Float32Array;
  joints: Uint16Array;
  weights: Float32Array;
  faces: Uint32Array;
}

/** The first `points` vertices are the layer next to the skin; the next `points` are the outer one. */
export interface Garment extends Skinned {
  points: number;
  thickness: number;
  clearance: Float32Array;
  /** Parts of the body no point answers to: the arms, for a garment without sleeves. */
  spare: number;
}

export interface Settled {
  positions: Float32Array;
  normals: Float32Array;
  posed: Float32Array;
}

export const TRUNK = 1;
export const ARM = [2, 8] as const;
export const FORE = [4, 16] as const;
export const LEG = [32, 128] as const;
export const SHIN = [64, 256] as const;
const PARTS = [TRUNK, ...ARM, ...FORE, ...LEG, ...SHIN];

const ROUNDS = 3;
const SPREAD = 6;
const HELD = 0.1;
const LEAD = 0.7;
const FAR = 0.03;
const VALLEY = 0.03;
const STEEP = 0.35;
const WELD = 1e5;
const GAP = 0.005;
const LAP = 0.04;
const EDGE = 0.002;
const FADE = 0.02;

/** The parts of the body a garment point answers to, so that a sleeve never answers to the chest it rests against. */
export function answers(share: (part: number) => number): number {
  let mask = 0;
  for (const bit of PARTS) if (share(bit) >= HELD) mask |= bit;
  if (mask & TRUNK) mask |= LEG[0] | LEG[1];
  if (mask & (LEG[0] | LEG[1])) mask |= TRUNK;
  return mask;
}

interface Layer {
  garment: Garment;
  faces: Uint32Array;
  parts: Uint16Array;
  mask: number;
  start: Uint32Array;
  beside: Uint32Array;
  base: Float32Array;
  facing: Float32Array;
  blend: Float32Array;
  moved: Float32Array;
  next: Float32Array;
  still: Uint8Array;
  left: Uint8Array;
  last: Int32Array[];
  outer: Surface;
  settled: Settled;
}

/** Clothes worn on one body. `zones` holds one part bit per bone; bones come as row-major 3x4 matrices from bind to pose. */
export class Wardrobe {
  private readonly layers: Layer[] = [];
  private readonly skin: Surface;
  private readonly from: Uint32Array;
  private readonly one = new Float32Array(12);

  constructor(
    private readonly body: Skinned,
    garments: readonly Garment[],
    private readonly zones: Uint16Array,
  ) {
    const index = new Map<string, number>();
    const first: number[] = [];
    const welded = new Uint32Array(body.positions.length / 3);
    for (let v = 0; v < welded.length; v++) {
      const key = `${Math.round(body.positions[v * 3] * WELD)},${Math.round(body.positions[v * 3 + 1] * WELD)},${Math.round(body.positions[v * 3 + 2] * WELD)}`;
      let i = index.get(key);
      if (i === undefined) {
        index.set(key, (i = first.length));
        first.push(v);
      }
      welded[v] = i;
    }
    const faces = body.faces.map((v) => welded[v]);
    this.from = Uint32Array.from(first);
    this.skin = new Surface(new Float32Array(first.length * 3), faces, faceZones(faces, (v) => zones[strongest(body, first[v])]), true);
    for (const garment of garments) this.layers.push(this.layerOf(garment));
  }

  private layerOf(garment: Garment): Layer {
    const n = garment.points;
    const inner: number[] = [];
    for (let f = 0; f < garment.faces.length; f += 3) {
      const [a, b, c] = [garment.faces[f], garment.faces[f + 1], garment.faces[f + 2]];
      if (a < n && b < n && c < n) inner.push(a, c, b);
    }
    const faces = Uint32Array.from(inner);
    const sets: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
    for (let f = 0; f < faces.length; f += 3) for (let k = 0; k < 3; k++) {
      sets[faces[f + k]].add(faces[f + ((k + 1) % 3)]);
      sets[faces[f + ((k + 1) % 3)]].add(faces[f + k]);
    }
    const start = new Uint32Array(n + 1);
    for (let v = 0; v < n; v++) start[v + 1] = start[v] + sets[v].size;
    const beside = new Uint32Array(start[n]);
    for (let v = 0; v < n; v++) beside.set(Array.from(sets[v]), start[v]);
    const parts = new Uint16Array(n);
    let mask = 0;
    for (let v = 0; v < n; v++) {
      parts[v] = answers((part) => {
        let sum = 0;
        for (let k = v * 4; k < v * 4 + 4; k++) if (this.zones[garment.joints[k]] === part) sum += garment.weights[k];
        return sum;
      }) & ~garment.spare || TRUNK;
      mask |= parts[v];
    }
    const room = (): Float32Array => new Float32Array(n * 3);
    return {
      garment, faces, parts, mask, start, beside, base: room(), facing: room(), blend: new Float32Array(n * 12), moved: room(), next: room(), still: new Uint8Array(n), left: new Uint8Array(n),
      last: [...this.layers, null].map(() => new Int32Array(n).fill(-1)),
      outer: new Surface(room(), faces, faceZones(faces, (v) => parts[v])),
      settled: { positions: garment.positions.slice(), normals: garment.normals.slice(), posed: new Float32Array(garment.positions.length) },
    };
  }

  settle(bones: Float32Array): readonly Settled[] {
    const { body, from, skin, one } = this;
    for (let i = 0; i < from.length; i++) {
      blendInto(one, 0, bones, body, from[i]);
      place(skin.points, i, one, 0, body.positions, from[i]);
    }
    this.layers.forEach((it, i) => {
      const { garment, base, blend } = it;
      for (let v = 0; v < garment.points; v++) {
        blendInto(blend, v * 12, bones, garment, v);
        place(base, v, blend, v * 12, garment.positions, v);
      }
      skin.fill(base, it.mask);
      this.clear(it, skin, 0);
      for (let u = 0; u < i; u++) {
        const under = this.layers[u].outer;
        under.fill(base, it.mask);
        this.over(it, under, u + 1);
      }
      this.finish(it, i + 1 < this.layers.length);
    });
    return this.layers.map((l) => l.settled);
  }

  private clear(it: Layer, body: Surface, which: number): void {
    const { garment, base, parts, start, beside, still, left } = it;
    const last = it.last[which];
    const n = garment.points;
    const { hit } = body;
    for (let v = 0, p = 0; v < n; v++, p += 3) {
      const clear = !body.away(base[p], base[p + 1], base[p + 2]) && (!body.nearest(base[p], base[p + 1], base[p + 2], parts[v], last[v]) || hit[0] > garment.clearance[v] + FAR);
      last[v] = body.found >= 0 ? body.found : last[v];
      left[v] = clear ? 1 : 0;
      still[v] = left[v];
    }
    for (let round = 0; round <= ROUNDS; round++) {
      const { moved } = it;
      let any = false;
      for (let v = 0, p = 0; v < n; v++, p += 3) {
        moved[p] = moved[p + 1] = moved[p + 2] = 0;
        if (still[v]) continue;
        const x = base[p], y = base[p + 1], z = base[p + 2];
        if (body.away(x, y, z)) continue;
        const far = garment.clearance[v];
        const found = body.nearest(x, y, z, parts[v], last[v]);
        last[v] = body.found;
        if (!found || hit[0] >= far) continue;
        any = true;
        const gap = body.gap(4 * far, parts[v]);
        const room = gap < Infinity ? Math.min(far, (0.45 * gap * far) / (far + 0.003)) : far;
        const nx = hit[4], ny = hit[5], nz = hit[6];
        let tx = hit[1] + nx * room, ty = hit[2] + ny * room, tz = hit[3] + nz * room;
        if (room >= far && body.nearest(tx, ty, tz, parts[v], body.found) && hit[0] < 0.9 * far) {
          const along = hit[4] * nx + hit[5] * ny + hit[6] * nz;
          const sx = hit[4] - nx * along, sy = hit[5] - ny * along, sz = hit[6] - nz * along;
          const steep = Math.sqrt(sx * sx + sy * sy + sz * sz);
          if (steep > STEEP) {
            const by = Math.min((far - hit[0]) / steep, VALLEY) / steep;
            tx += sx * by;
            ty += sy * by;
            tz += sz * by;
          }
        }
        moved[p] = tx - x;
        moved[p + 1] = ty - y;
        moved[p + 2] = tz - z;
      }
      if (!any) return;
      if (round < ROUNDS) for (let pass = 0; pass < SPREAD; pass++) spread(it, n, start, beside);
      const by = it.moved;
      for (let v = 0, p = 0; v < n; v++, p += 3) {
        const same = by[p] === 0 && by[p + 1] === 0 && by[p + 2] === 0;
        still[v] = same || left[v] ? 1 : 0;
        if (same) continue;
        base[p] += by[p];
        base[p + 1] += by[p + 1];
        base[p + 2] += by[p + 2];
      }
    }
  }

  /** Moves a garment that is clear of the body outside one worn under it; the push fades past that one's edges. */
  private over(it: Layer, under: Surface, which: number): void {
    const { garment, base, parts, start, beside, still } = it;
    const last = it.last[which];
    const n = garment.points;
    const { hit } = under;
    for (let round = 0; round <= ROUNDS; round++) {
      const { moved } = it;
      let any = false;
      for (let v = 0, p = 0; v < n; v++, p += 3) {
        moved[p] = moved[p + 1] = moved[p + 2] = 0;
        if (round > 0 && still[v]) continue;
        still[v] = under.beyond(base[p], base[p + 1], base[p + 2], LAP) ? 1 : 0;
        if (still[v]) continue;
        const found = under.nearest(base[p], base[p + 1], base[p + 2], parts[v], last[v], LAP);
        last[v] = found ? under.found : -1;
        still[v] = found ? 0 : 1;
        if (!found) continue;
        const rx = base[p] - hit[1], ry = base[p + 1] - hit[2], rz = base[p + 2] - hit[3];
        const side = rx * hit[4] + ry * hit[5] + rz * hit[6];
        if (side >= GAP || side < -LAP) continue;
        const past = Math.sqrt(Math.max(0, rx * rx + ry * ry + rz * rz - side * side));
        const by = (GAP - side) * Math.min(1, Math.max(0, 1 - (past - EDGE) / FADE));
        if (by <= 0) continue;
        any = true;
        moved[p] = hit[4] * by;
        moved[p + 1] = hit[5] * by;
        moved[p + 2] = hit[6] * by;
      }
      if (!any) return;
      if (round < ROUNDS) for (let pass = 0; pass < SPREAD; pass++) spread(it, n, start, beside);
      const by = it.moved;
      for (let i = 0; i < n * 3; i++) base[i] += by[i];
    }
  }

  private finish(it: Layer, wanted: boolean): void {
    const { garment, base, facing, blend, settled, outer } = it;
    const { posed, positions, normals } = settled;
    const n = garment.points;
    faceting(facing, base, it.faces);
    for (let v = 0, p = 0, b = 0; v < n; v++, p += 3, b += 12) {
      if (!invert(blend, b)) continue;
      const nx = facing[p], ny = facing[p + 1], nz = facing[p + 2];
      const lx = BACK[0] * nx + BACK[1] * ny + BACK[2] * nz, ly = BACK[3] * nx + BACK[4] * ny + BACK[5] * nz, lz = BACK[6] * nx + BACK[7] * ny + BACK[8] * nz;
      for (let layer = 0; layer < 2; layer++) {
        const off = layer * garment.thickness;
        const w = p + layer * n * 3;
        posed[w] = base[p] + nx * off;
        posed[w + 1] = base[p + 1] + ny * off;
        posed[w + 2] = base[p + 2] + nz * off;
        const x = posed[w] - blend[b + 3], y = posed[w + 1] - blend[b + 7], z = posed[w + 2] - blend[b + 11];
        positions[w] = BACK[0] * x + BACK[1] * y + BACK[2] * z;
        positions[w + 1] = BACK[3] * x + BACK[4] * y + BACK[5] * z;
        positions[w + 2] = BACK[6] * x + BACK[7] * y + BACK[8] * z;
        const side = layer === 0 ? -1 : 1;
        normals[w] = lx * side;
        normals[w + 1] = ly * side;
        normals[w + 2] = lz * side;
      }
    }
    if (wanted) outer.points.set(posed.subarray(n * 3, n * 6));
  }
}

function spread(it: Layer, n: number, start: Uint32Array, beside: Uint32Array): void {
  const { moved, next } = it;
  for (let v = 0, p = 0; v < n; v++, p += 3) {
    let x = 0, y = 0, z = 0;
    const end = start[v + 1];
    for (let i = start[v]; i < end; i++) {
      const u = beside[i] * 3;
      x += moved[u];
      y += moved[u + 1];
      z += moved[u + 2];
    }
    const k = 1 / Math.max(1, end - start[v]);
    x *= k;
    y *= k;
    z *= k;
    const mx = moved[p], my = moved[p + 1], mz = moved[p + 2];
    const share = x * x + y * y + z * z > mx * mx + my * my + mz * mz ? LEAD : 0;
    next[p] = mx + (x - mx) * share;
    next[p + 1] = my + (y - my) * share;
    next[p + 2] = mz + (z - mz) * share;
  }
  it.moved = next;
  it.next = moved;
}

function faceZones(faces: Uint32Array, of: (v: number) => number): Uint16Array {
  const out = new Uint16Array(faces.length / 3);
  for (let i = 0; i < faces.length; i++) out[(i / 3) | 0] |= of(faces[i]);
  return out;
}

function strongest(part: Skinned, v: number): number {
  let best = v * 4;
  for (let k = v * 4 + 1; k < v * 4 + 4; k++) if (part.weights[k] > part.weights[best]) best = k;
  return part.joints[best];
}

function blendInto(out: Float32Array, at: number, bones: Float32Array, part: Skinned, v: number): void {
  for (let k = 0; k < 12; k++) out[at + k] = 0;
  for (let i = v * 4; i < v * 4 + 4; i++) {
    const w = part.weights[i];
    if (w === 0) continue;
    const b = part.joints[i] * 12;
    for (let k = 0; k < 12; k++) out[at + k] += w * bones[b + k];
  }
}

function place(out: Float32Array, o: number, m: Float32Array, b: number, from: Float32Array, v: number): void {
  const x = from[v * 3], y = from[v * 3 + 1], z = from[v * 3 + 2];
  out[o * 3] = m[b] * x + m[b + 1] * y + m[b + 2] * z + m[b + 3];
  out[o * 3 + 1] = m[b + 4] * x + m[b + 5] * y + m[b + 6] * z + m[b + 7];
  out[o * 3 + 2] = m[b + 8] * x + m[b + 9] * y + m[b + 10] * z + m[b + 11];
}

const BACK = new Float64Array(9);

function invert(m: Float32Array, b: number): boolean {
  const a00 = m[b], a01 = m[b + 1], a02 = m[b + 2], a10 = m[b + 4], a11 = m[b + 5], a12 = m[b + 6], a20 = m[b + 8], a21 = m[b + 9], a22 = m[b + 10];
  const c0 = a11 * a22 - a12 * a21, c1 = a12 * a20 - a10 * a22, c2 = a10 * a21 - a11 * a20;
  const det = a00 * c0 + a01 * c1 + a02 * c2;
  if (Math.abs(det) < 1e-9) return false;
  const k = 1 / det;
  BACK[0] = c0 * k;
  BACK[1] = (a02 * a21 - a01 * a22) * k;
  BACK[2] = (a01 * a12 - a02 * a11) * k;
  BACK[3] = c1 * k;
  BACK[4] = (a00 * a22 - a02 * a20) * k;
  BACK[5] = (a02 * a10 - a00 * a12) * k;
  BACK[6] = c2 * k;
  BACK[7] = (a01 * a20 - a00 * a21) * k;
  BACK[8] = (a00 * a11 - a01 * a10) * k;
  return true;
}

function faceting(out: Float32Array, at: Float32Array, faces: Uint32Array): void {
  out.fill(0);
  for (let f = 0; f < faces.length; f += 3) {
    const a = faces[f] * 3, b = faces[f + 1] * 3, c = faces[f + 2] * 3;
    const ux = at[b] - at[a], uy = at[b + 1] - at[a + 1], uz = at[b + 2] - at[a + 2];
    const vx = at[c] - at[a], vy = at[c + 1] - at[a + 1], vz = at[c + 2] - at[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    out[a] += x;
    out[a + 1] += y;
    out[a + 2] += z;
    out[b] += x;
    out[b + 1] += y;
    out[b + 2] += z;
    out[c] += x;
    out[c + 1] += y;
    out[c + 2] += z;
  }
  for (let i = 0; i < out.length; i += 3) {
    const long = 1 / (Math.sqrt(out[i] * out[i] + out[i + 1] * out[i + 1] + out[i + 2] * out[i + 2]) || 1);
    out[i] *= long;
    out[i + 1] *= long;
    out[i + 2] *= long;
  }
}
