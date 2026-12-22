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

const CELL = 0.02;
const REACH = 0.1;
const ROUNDS = 3;
const SPREAD = 6;
const HELD = 0.1;
const NEAR = 0.24;

/** The parts of the body a garment point answers to, so that a sleeve never answers to the chest it rests against. */
export function answers(share: (part: number) => number): number {
  let mask = 0;
  for (const bit of PARTS) if (share(bit) >= HELD) mask |= bit;
  if (mask & TRUNK) mask |= LEG[0] | LEG[1];
  if (mask & (LEG[0] | LEG[1])) mask |= TRUNK;
  return mask;
}

function across(faces: Uint32Array): Int32Array {
  const open = new Map<number, number>();
  const out = new Int32Array(faces.length).fill(-1);
  for (let e = 0; e < faces.length; e++) {
    const f = e - (e % 3);
    const [a, b] = [faces[e], faces[f + ((e + 1) % 3)]];
    const key = Math.min(a, b) * 16777216 + Math.max(a, b);
    const other = open.get(key);
    if (other === undefined) open.set(key, e);
    else {
      open.delete(key);
      out[e] = (other / 3) | 0;
      out[other] = (e / 3) | 0;
    }
  }
  return out;
}

/** A posed surface in a grid, for nearest points. One is kept per body and filled again for each pose. */
class Surface {
  private readonly face: Float32Array;
  private readonly corner: Float32Array;
  private readonly over: Int32Array;
  private readonly seen: Int32Array;
  private stamp = 0;
  private low = [0, 0, 0];
  private size = [1, 1, 1];
  private start = new Int32Array(1);
  private held = new Int32Array(0);
  readonly hit = new Float64Array(7);

  constructor(
    readonly points: Float32Array,
    private readonly faces: Uint32Array,
    private readonly zones: Uint16Array,
  ) {
    this.face = new Float32Array(faces.length);
    this.corner = new Float32Array(points.length);
    this.over = across(faces);
    this.seen = new Int32Array(faces.length / 3);
  }

  fill(): void {
    const { points, faces, face, corner } = this;
    corner.fill(0);
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let f = 0; f < faces.length; f += 3) {
      const [a, b, c] = [faces[f] * 3, faces[f + 1] * 3, faces[f + 2] * 3];
      const ux = points[b] - points[a], uy = points[b + 1] - points[a + 1], uz = points[b + 2] - points[a + 2];
      const vx = points[c] - points[a], vy = points[c + 1] - points[a + 1], vz = points[c + 2] - points[a + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const long = Math.hypot(nx, ny, nz) || 1;
      nx /= long;
      ny /= long;
      nz /= long;
      face[f] = nx;
      face[f + 1] = ny;
      face[f + 2] = nz;
      for (let k = 0; k < 3; k++) {
        const p = faces[f + k] * 3;
        const wide = angle(points, p, faces[f + ((k + 1) % 3)] * 3, faces[f + ((k + 2) % 3)] * 3);
        corner[p] += nx * wide;
        corner[p + 1] += ny * wide;
        corner[p + 2] += nz * wide;
        for (let x = 0; x < 3; x++) {
          const v = points[p + x];
          if (v < lo[x]) lo[x] = v;
          if (v > hi[x]) hi[x] = v;
        }
      }
    }
    for (let i = 0; i < corner.length; i += 3) {
      const long = Math.hypot(corner[i], corner[i + 1], corner[i + 2]) || 1;
      for (let x = 0; x < 3; x++) corner[i + x] /= long;
    }
    this.low = lo.map((v) => v - CELL);
    this.size = hi.map((v, x) => Math.max(0, Math.floor((v - this.low[x]) / CELL)) + 2);
    const cells = this.size[0] * this.size[1] * this.size[2] + 1;
    if (this.start.length < cells) this.start = new Int32Array(cells + (cells >> 1));
    else this.start.fill(0);
    const { start } = this;
    this.each((c) => start[c + 1]++);
    for (let i = 1; i < cells; i++) start[i] += start[i - 1];
    if (this.held.length < start[cells - 1]) this.held = new Int32Array(start[cells - 1] + (start[cells - 1] >> 1));
    const next = start.slice(0, cells);
    const { held } = this;
    this.each((c, f) => {
      held[next[c]++] = f;
    });
  }

  private each(put: (cell: number, face: number) => void): void {
    const { points, faces, low, size } = this;
    for (let f = 0; f < faces.length; f += 3) {
      const span = [0, 0, 0, 0, 0, 0];
      for (let x = 0; x < 3; x++) {
        const [a, b, c] = [points[faces[f] * 3 + x], points[faces[f + 1] * 3 + x], points[faces[f + 2] * 3 + x]];
        span[x] = Math.floor((Math.min(a, b, c) - low[x]) / CELL);
        span[x + 3] = Math.floor((Math.max(a, b, c) - low[x]) / CELL);
      }
      for (let z = span[2]; z <= span[5]; z++) for (let y = span[1]; y <= span[4]; y++) for (let x = span[0]; x <= span[3]; x++) put(x + size[0] * (y + size[1] * z), f / 3);
    }
  }

  /** Fills `hit` with how far the point stands outside (negative inside), the nearest point and the way out. */
  nearest(px: number, py: number, pz: number, mask: number): boolean {
    const { low, size, start, held, seen, zones, faces, points, hit } = this;
    const stamp = ++this.stamp;
    let best = Infinity, bx = 0, by = 0, bz = 0, bf = -1, on = 0;
    for (let reach = 0.6 * CELL; ; reach = Math.min(reach * 2, REACH)) {
      const cap = (v: number, x: number): number => Math.min(size[x] - 1, Math.max(0, Math.floor((v - low[x]) / CELL)));
      const [x0, x1, y0, y1, z0, z1] = [cap(px - reach, 0), cap(px + reach, 0), cap(py - reach, 1), cap(py + reach, 1), cap(pz - reach, 2), cap(pz + reach, 2)];
      for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const c = x + size[0] * (y + size[1] * z);
        for (let i = start[c]; i < start[c + 1]; i++) {
          const f = held[i];
          if (seen[f] === stamp) continue;
          seen[f] = stamp;
          if (!(zones[f] & mask)) continue;
          closest(px, py, pz, points, faces[f * 3] * 3, faces[f * 3 + 1] * 3, faces[f * 3 + 2] * 3);
          const d = (AT[0] - px) ** 2 + (AT[1] - py) ** 2 + (AT[2] - pz) ** 2;
          if (d < best) {
            best = d;
            [bx, by, bz, on] = AT;
            bf = f;
          }
        }
      }
      if (best <= reach * reach || reach >= REACH) break;
    }
    if (bf < 0 || best > REACH * REACH) return false;
    let nx: number, ny: number, nz: number;
    const { face, corner, over } = this;
    if (on === 0) [nx, ny, nz] = [face[bf * 3], face[bf * 3 + 1], face[bf * 3 + 2]];
    else if (on <= 3) {
      const g = over[bf * 3 + on - 1];
      nx = face[bf * 3] + (g < 0 ? 0 : face[g * 3]);
      ny = face[bf * 3 + 1] + (g < 0 ? 0 : face[g * 3 + 1]);
      nz = face[bf * 3 + 2] + (g < 0 ? 0 : face[g * 3 + 2]);
      const long = Math.hypot(nx, ny, nz) || 1;
      nx /= long;
      ny /= long;
      nz /= long;
    } else {
      const v = faces[bf * 3 + on - 4] * 3;
      [nx, ny, nz] = [corner[v], corner[v + 1], corner[v + 2]];
    }
    const d = Math.sqrt(best);
    const [ox, oy, oz] = [px - bx, py - by, pz - bz];
    const outside = d >= 1e-6 && ox * nx + oy * ny + oz * nz >= 0;
    hit[0] = d < 1e-6 ? 0 : outside ? d : -d;
    hit[1] = bx;
    hit[2] = by;
    hit[3] = bz;
    hit[4] = outside ? ox / d : nx;
    hit[5] = outside ? oy / d : ny;
    hit[6] = outside ? oz / d : nz;
    return true;
  }
}

const AT: [number, number, number, number] = [0, 0, 0, 0];

function closest(px: number, py: number, pz: number, at: Float32Array, a: number, b: number, c: number): void {
  const ax = at[a], ay = at[a + 1], az = at[a + 2];
  const ux = at[b] - ax, uy = at[b + 1] - ay, uz = at[b + 2] - az;
  const vx = at[c] - ax, vy = at[c + 1] - ay, vz = at[c + 2] - az;
  const wx = px - ax, wy = py - ay, wz = pz - az;
  const d1 = ux * wx + uy * wy + uz * wz, d2 = vx * wx + vy * wy + vz * wz;
  let s = 0, t = 0, on = 4;
  if (d1 > 0 || d2 > 0) {
    const uu = ux * ux + uy * uy + uz * uz, uv = ux * vx + uy * vy + uz * vz, vv = vx * vx + vy * vy + vz * vz;
    const d3 = d1 - uu, d4 = d2 - uv, d5 = d1 - uv, d6 = d2 - vv;
    const vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
    if (d3 >= 0 && d4 <= d3) [s, t, on] = [1, 0, 5];
    else if (vc <= 0 && d1 >= 0 && d3 <= 0) [s, t, on] = [d1 / (d1 - d3), 0, 1];
    else if (d6 >= 0 && d5 <= d6) [s, t, on] = [0, 1, 6];
    else if (vb <= 0 && d2 >= 0 && d6 <= 0) [s, t, on] = [0, d2 / (d2 - d6), 3];
    else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
      t = (d4 - d3) / (d4 - d3 + d5 - d6);
      [s, on] = [1 - t, 2];
    } else {
      const k = 1 / (va + vb + vc);
      [s, t, on] = [vb * k, vc * k, 0];
    }
  }
  AT[0] = ax + ux * s + vx * t;
  AT[1] = ay + uy * s + vy * t;
  AT[2] = az + uz * s + vz * t;
  AT[3] = on;
}

function angle(at: Float32Array, p: number, q: number, r: number): number {
  const ux = at[q] - at[p], uy = at[q + 1] - at[p + 1], uz = at[q + 2] - at[p + 2];
  const vx = at[r] - at[p], vy = at[r + 1] - at[p + 1], vz = at[r + 2] - at[p + 2];
  const long = Math.hypot(ux, uy, uz) * Math.hypot(vx, vy, vz) || 1;
  return Math.acos(Math.min(1, Math.max(-1, (ux * vx + uy * vy + uz * vz) / long)));
}

interface Layer {
  garment: Garment;
  layer: Uint32Array;
  parts: Uint16Array;
  start: Uint32Array;
  beside: Uint32Array;
  base: Float32Array;
  facing: Float32Array;
  blend: Float32Array;
  moved: Float32Array;
  next: Float32Array;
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
    const kept = this.nearFaces(garments);
    const index = new Map<number, number>();
    const faces = Uint32Array.from(kept, (v) => {
      let i = index.get(v);
      if (i === undefined) index.set(v, (i = index.size));
      return i;
    });
    this.from = Uint32Array.from(index.keys());
    this.skin = new Surface(new Float32Array(this.from.length * 3), faces, this.faceZones(faces, (v) => zones[strongest(body, this.from[v])]));
    for (const garment of garments) this.layers.push(this.layerOf(garment));
  }

  private nearFaces(garments: readonly Garment[]): Uint32Array {
    const { positions, faces } = this.body;
    const cells = new Set<number>();
    const key = (x: number, y: number, z: number): number => (x + 128) * 65536 + (y + 128) * 256 + z + 128;
    for (const g of garments) for (let i = 0; i < g.points * 3; i += 3) cells.add(key(Math.floor(g.positions[i] / NEAR), Math.floor(g.positions[i + 1] / NEAR), Math.floor(g.positions[i + 2] / NEAR)));
    const close = (v: number): boolean => {
      const [x, y, z] = [0, 1, 2].map((k) => Math.floor(positions[v * 3 + k] / NEAR));
      for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) if (cells.has(key(x + a, y + b, z + c))) return true;
      return false;
    };
    const near = new Uint8Array(positions.length / 3).map((_, v) => (close(v) ? 1 : 0));
    const out: number[] = [];
    for (let f = 0; f < faces.length; f += 3) if (near[faces[f]] || near[faces[f + 1]] || near[faces[f + 2]]) out.push(faces[f], faces[f + 1], faces[f + 2]);
    return Uint32Array.from(out);
  }

  private faceZones(faces: Uint32Array, of: (v: number) => number): Uint16Array {
    const out = new Uint16Array(faces.length / 3);
    for (let i = 0; i < faces.length; i++) out[(i / 3) | 0] |= of(faces[i]);
    return out;
  }

  private layerOf(garment: Garment): Layer {
    const n = garment.points;
    const inner: number[] = [];
    for (let f = 0; f < garment.faces.length; f += 3) {
      const [a, b, c] = [garment.faces[f], garment.faces[f + 1], garment.faces[f + 2]];
      if (a < n && b < n && c < n) inner.push(a, c, b);
    }
    const layer = Uint32Array.from(inner);
    const sets: Set<number>[] = Array.from({ length: n }, () => new Set<number>());
    for (let f = 0; f < layer.length; f += 3) for (let k = 0; k < 3; k++) {
      sets[layer[f + k]].add(layer[f + ((k + 1) % 3)]);
      sets[layer[f + ((k + 1) % 3)]].add(layer[f + k]);
    }
    const start = new Uint32Array(n + 1);
    for (let v = 0; v < n; v++) start[v + 1] = start[v] + sets[v].size;
    const beside = new Uint32Array(start[n]);
    for (let v = 0; v < n; v++) beside.set(Array.from(sets[v]), start[v]);
    const parts = new Uint16Array(n);
    for (let v = 0; v < n; v++) {
      parts[v] = answers((part) => {
        let sum = 0;
        for (let k = v * 4; k < v * 4 + 4; k++) if (this.zones[garment.joints[k]] === part) sum += garment.weights[k];
        return sum;
      });
    }
    return {
      garment, layer, parts, start, beside, base: new Float32Array(n * 3), facing: new Float32Array(n * 3), blend: new Float32Array(n * 12), moved: new Float32Array(n * 3), next: new Float32Array(n * 3),
      outer: new Surface(new Float32Array(n * 3), layer, this.faceZones(layer, (v) => parts[v])),
      settled: { positions: garment.positions.slice(), normals: garment.normals.slice(), posed: new Float32Array(garment.positions.length) },
    };
  }

  settle(bones: Float32Array): readonly Settled[] {
    const { body, from, skin, one } = this;
    for (let i = 0; i < from.length; i++) {
      blendInto(one, 0, bones, body, from[i]);
      place(skin.points, i, one, 0, body.positions, from[i]);
    }
    skin.fill();
    this.layers.forEach((it, i) => {
      const { garment, base, blend } = it;
      for (let v = 0; v < garment.points; v++) {
        blendInto(blend, v * 12, bones, garment, v);
        place(base, v, blend, v * 12, garment.positions, v);
      }
      this.clear(it, skin);
      for (const under of this.layers.slice(0, i)) this.clear(it, under.outer);
      this.finish(it, i + 1 < this.layers.length);
    });
    return this.layers.map((l) => l.settled);
  }

  private clear(it: Layer, body: Surface): void {
    const { garment, base, parts, start, beside } = it;
    const n = garment.points;
    const { hit } = body;
    for (let round = 0; round <= ROUNDS; round++) {
      let any = false;
      it.moved.fill(0);
      for (let v = 0; v < n; v++) {
        const p = v * 3;
        const far = garment.clearance[v];
        if (!body.nearest(base[p], base[p + 1], base[p + 2], parts[v]) || hit[0] >= far) continue;
        any = true;
        for (let k = 0; k < 3; k++) it.moved[p + k] = hit[1 + k] + hit[4 + k] * far - base[p + k];
      }
      if (!any) return;
      for (let pass = 0; round < ROUNDS && pass < SPREAD; pass++) {
        const { moved, next } = it;
        for (let v = 0; v < n; v++) {
          let x = 0, y = 0, z = 0;
          for (let i = start[v]; i < start[v + 1]; i++) {
            const u = beside[i] * 3;
            x += moved[u];
            y += moved[u + 1];
            z += moved[u + 2];
          }
          const k = 1 / Math.max(1, start[v + 1] - start[v]);
          x *= k;
          y *= k;
          z *= k;
          const p = v * 3;
          const share = x * x + y * y + z * z > moved[p] ** 2 + moved[p + 1] ** 2 + moved[p + 2] ** 2 ? 0.7 : 0;
          next[p] = moved[p] + (x - moved[p]) * share;
          next[p + 1] = moved[p + 1] + (y - moved[p + 1]) * share;
          next[p + 2] = moved[p + 2] + (z - moved[p + 2]) * share;
        }
        it.moved = next;
        it.next = moved;
      }
      for (let i = 0; i < n * 3; i++) base[i] += it.moved[i];
    }
  }

  private finish(it: Layer, wanted: boolean): void {
    const { garment, base, facing, blend, settled, outer } = it;
    const n = garment.points;
    faceting(facing, base, it.layer);
    for (let v = 0; v < n; v++) {
      const b = v * 12;
      const back = inverse(blend, b);
      if (!back) continue;
      for (const [w, off, side] of [[v, 0, -1], [n + v, garment.thickness, 1]] as const) {
        const p = [0, 1, 2].map((k) => base[v * 3 + k] + facing[v * 3 + k] * off);
        for (let k = 0; k < 3; k++) {
          settled.posed[w * 3 + k] = p[k];
          settled.positions[w * 3 + k] = back[k * 3] * (p[0] - blend[b + 3]) + back[k * 3 + 1] * (p[1] - blend[b + 7]) + back[k * 3 + 2] * (p[2] - blend[b + 11]);
          settled.normals[w * 3 + k] = side * (back[k * 3] * facing[v * 3] + back[k * 3 + 1] * facing[v * 3 + 1] + back[k * 3 + 2] * facing[v * 3 + 2]);
        }
      }
    }
    if (!wanted) return;
    outer.points.set(settled.posed.subarray(n * 3, n * 6));
    outer.fill();
  }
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
  for (let k = 0; k < 3; k++) out[o * 3 + k] = m[b + k * 4] * x + m[b + k * 4 + 1] * y + m[b + k * 4 + 2] * z + m[b + k * 4 + 3];
}

function inverse(m: Float32Array, b: number): number[] | null {
  const a00 = m[b], a01 = m[b + 1], a02 = m[b + 2], a10 = m[b + 4], a11 = m[b + 5], a12 = m[b + 6], a20 = m[b + 8], a21 = m[b + 9], a22 = m[b + 10];
  const c0 = a11 * a22 - a12 * a21, c1 = a12 * a20 - a10 * a22, c2 = a10 * a21 - a11 * a20;
  const det = a00 * c0 + a01 * c1 + a02 * c2;
  if (Math.abs(det) < 1e-9) return null;
  return [c0, a02 * a21 - a01 * a22, a01 * a12 - a02 * a11, c1, a00 * a22 - a02 * a20, a02 * a10 - a00 * a12, c2, a01 * a20 - a00 * a21, a00 * a11 - a01 * a10].map((v) => v / det);
}

function faceting(out: Float32Array, at: Float32Array, faces: Uint32Array): void {
  out.fill(0);
  for (let f = 0; f < faces.length; f += 3) {
    const [a, b, c] = [faces[f] * 3, faces[f + 1] * 3, faces[f + 2] * 3];
    const ux = at[b] - at[a], uy = at[b + 1] - at[a + 1], uz = at[b + 2] - at[a + 2];
    const vx = at[c] - at[a], vy = at[c + 1] - at[a + 1], vz = at[c + 2] - at[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const i of [a, b, c]) {
      out[i] += nx;
      out[i + 1] += ny;
      out[i + 2] += nz;
    }
  }
  for (let i = 0; i < out.length; i += 3) {
    const long = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1;
    for (let k = 0; k < 3; k++) out[i + k] /= long;
  }
}
