import { LAP, Surface } from './surface';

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
  /** The skin that is not drawn while it is worn: first triangle and how many, again and again. */
  hide: ReadonlyArray<readonly [number, number]>;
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
const GAP = 0.002;
const EDGE = 0.002;
const FADE = 0.02;
const NUDGE = 0.0015;
const NUDGES = 6;
const PLEATS = 40;
const AGAIN = 3;
const THINNEST = 0.0001;
const THINNER = 8;
const EVERY = 0xffff;

/** The parts of the body a garment point answers to, so that a sleeve never answers to the chest it rests against. */
export function answers(share: (part: number) => number): number {
  let mask = 0;
  for (const bit of PARTS) if (share(bit) >= HELD) mask |= bit;
  if (mask & TRUNK) mask |= LEG[0] | LEG[1];
  if (mask & (LEG[0] | LEG[1])) mask |= TRUNK;
  return mask;
}

interface Under {
  outer: Surface;
  whole: Surface;
}

/** One garment. `faces` are its outer layer's triangles by their place in the first half; the rest counts both layers. */
interface Layer {
  garment: Garment;
  faces: Uint32Array;
  parts: Uint16Array;
  clearance: Float32Array;
  mask: number;
  start: Uint32Array;
  beside: Uint32Array;
  hem: Array<readonly number[] | undefined>;
  base: Float32Array;
  way: Float32Array;
  lean: Float32Array;
  old: Float32Array;
  has: Float32Array;
  blend: Float32Array;
  moved: Float32Array;
  next: Float32Array;
  still: Uint8Array;
  left: Uint8Array;
  marked: Uint8Array;
  /** Where a point was last found not to need a push off the cloth under it. */
  rests: Float32Array;
  onSkin: Int32Array;
  onCloth: Int32Array;
  under: Under | null;
  settled: Settled;
}

/** Clothes worn on one body. `zones` holds one part bit per bone; bones come as row-major 3x4 matrices from bind to pose. */
export class Wardrobe {
  private readonly layers: Layer[] = [];
  private readonly skin: Surface;
  private readonly from: Uint32Array;
  private readonly one = new Float32Array(12);
  private hidden: Uint8Array;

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
    this.hidden = this.show(garments.map(() => true));
  }

  /** Which skin is not drawn while these garments are; cut skin counts only where it is drawn. */
  show(visible: readonly boolean[]): Uint8Array {
    const gone = new Uint8Array(this.body.faces.length / 3);
    this.layers.forEach((it, i) => {
      if (visible[i]) for (const [first, count] of it.garment.hide) gone.fill(1, first, first + count);
    });
    this.hidden = gone;
    return gone;
  }

  private layerOf(garment: Garment): Layer {
    const n = garment.points;
    const all = garment.faces;
    const outer: number[] = [];
    for (let f = 0; f < all.length; f += 3) if (all[f] >= n && all[f + 1] >= n && all[f + 2] >= n) outer.push(all[f] - n, all[f + 1] - n, all[f + 2] - n);
    const faces = Uint32Array.from(outer);
    const sets: Set<number>[] = Array.from({ length: n * 2 }, () => new Set<number>());
    for (const list of [all, faces]) for (let f = 0; f < list.length; f += 3) for (let k = 0; k < 3; k++) {
      sets[list[f + k]].add(list[f + ((k + 1) % 3)]);
      sets[list[f + ((k + 1) % 3)]].add(list[f + k]);
    }
    const start = new Uint32Array(n * 2 + 1);
    for (let v = 0; v < n * 2; v++) start[v + 1] = start[v] + sets[v].size;
    const beside = new Uint32Array(start[n * 2]);
    for (let v = 0; v < n * 2; v++) beside.set(Array.from(sets[v]).sort((a, b) => a - b), start[v]);
    const parts = new Uint16Array(n * 2);
    let mask = 0;
    for (let v = 0; v < n; v++) {
      parts[v] = answers((part) => {
        let sum = 0;
        for (let k = v * 4; k < v * 4 + 4; k++) if (this.zones[garment.joints[k]] === part) sum += garment.weights[k];
        return sum;
      }) & ~garment.spare || TRUNK;
      mask |= parts[v];
    }
    parts.copyWithin(n, 0, n);
    const clearance = new Float32Array(n * 2);
    for (let v = 0; v < n; v++) clearance[v + n] = (clearance[v] = garment.clearance[v]) + garment.thickness;
    const room = (): Float32Array => new Float32Array(n * 6);
    return {
      garment, faces, parts, clearance, mask, start, beside, hem: hemOf(faces, n), base: room(), way: new Float32Array(faces.length), lean: new Float32Array(n * 3), old: new Float32Array(n * 3), has: new Float32Array(n),
      blend: new Float32Array(n * 12), moved: room(), next: room(), still: new Uint8Array(n * 2), left: new Uint8Array(n * 2), marked: new Uint8Array(n * 2), rests: room(),
      onSkin: new Int32Array(n * 2).fill(-1), onCloth: new Int32Array(n * 2).fill(-1), under: this.underOf(),
      settled: { positions: garment.positions.slice(), normals: garment.normals.slice(), posed: new Float32Array(garment.positions.length) },
    };
  }

  /** The garments worn so far as one, for the next one over them. */
  private underOf(): Under | null {
    if (!this.layers.length) return null;
    const outer: number[] = [], whole: number[] = [], parts: number[] = [];
    let first = 0;
    for (const { garment, faces, parts: own } of this.layers) {
      for (const v of faces) outer.push(v + garment.points + first);
      for (const v of garment.faces) whole.push(v + first);
      parts.push(...own);
      first += garment.points * 2;
    }
    const points = new Float32Array(first * 3);
    const shell = Uint32Array.from(outer), all = Uint32Array.from(whole);
    return { outer: new Surface(points, shell, faceZones(shell, (v) => parts[v])), whole: new Surface(points, all, new Uint16Array(all.length / 3).fill(EVERY)) };
  }

  settle(bones: Float32Array): readonly Settled[] {
    const { body, from, skin, one } = this;
    for (let i = 0; i < from.length; i++) {
      blendInto(one, 0, bones, body, from[i]);
      place(skin.points, i, one, 0, body.positions, from[i]);
    }
    for (const it of this.layers) {
      const { garment, base, blend, under } = it;
      const n = garment.points;
      for (let v = 0; v < n; v++) {
        blendInto(blend, v * 12, bones, garment, v);
        place(base, v, blend, v * 12, garment.positions, v);
        place(base, v + n, blend, v * 12, garment.positions, v + n);
      }
      skin.fill(base, it.mask, it !== this.layers[0]);
      this.clear(it, skin);
      if (under) {
        let at = 0;
        for (const below of this.layers) {
          if (below === it) break;
          under.outer.points.set(below.base, at);
          at += below.base.length;
        }
        under.outer.fill(base, it.mask);
        under.whole.fill(base, EVERY);
        it.rests.fill(NaN);
        for (let k = 0; k < AGAIN; k++) {
          this.over(it, under.outer);
          this.unfold(it, 0);
        }
        this.free(it, under.whole, under.outer, null, it.onCloth);
      } else this.unfold(it, 0);
      this.free(it, skin, skin, this.hidden, it.onSkin);
      this.thick(it);
      this.unfold(it, n);
      this.finish(it);
    }
    return this.layers.map((l) => l.settled);
  }

  private clear(it: Layer, body: Surface): void {
    const { clearance, base, parts, start, beside, still, left, onSkin: last } = it;
    const n = parts.length;
    const { hit } = body;
    for (let v = 0, p = 0; v < n; v++, p += 3) {
      left[v] = 0;
      still[v] = 1;
      if (body.away(base[p], base[p + 1], base[p + 2])) continue;
      const found = body.nearest(base[p], base[p + 1], base[p + 2], parts[v], last[v]);
      last[v] = body.found >= 0 ? body.found : last[v];
      if (!found || hit[0] > clearance[v] + FAR) left[v] = 1;
      else if (hit[0] < clearance[v]) still[v] = 0;
    }
    for (let round = 0; round <= ROUNDS; round++) {
      const { moved } = it;
      let any = false;
      for (let v = 0, p = 0; v < n; v++, p += 3) {
        moved[p] = moved[p + 1] = moved[p + 2] = 0;
        if (still[v]) continue;
        const x = base[p], y = base[p + 1], z = base[p + 2];
        if (body.away(x, y, z)) continue;
        const far = clearance[v];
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
  private over(it: Layer, under: Surface): void {
    const { garment, base, parts, start, beside, rests, onCloth: last } = it;
    const n = parts.length;
    const { hit } = under;
    for (let round = 0; round <= ROUNDS; round++) {
      const { moved } = it;
      let any = false;
      for (let v = 0, p = 0; v < n; v++, p += 3) {
        moved[p] = moved[p + 1] = moved[p + 2] = 0;
        if (under.beyond(base[p], base[p + 1], base[p + 2])) continue;
        if (rests[p] === base[p] && rests[p + 1] === base[p + 1] && rests[p + 2] === base[p + 2]) continue;
        rests[p] = base[p];
        rests[p + 1] = base[p + 1];
        rests[p + 2] = base[p + 2];
        const found = under.nearest(base[p], base[p + 1], base[p + 2], parts[v], last[v], LAP);
        last[v] = found ? under.found : -1;
        if (!found) continue;
        const rx = base[p] - hit[1], ry = base[p + 1] - hit[2], rz = base[p + 2] - hit[3];
        const side = rx * hit[4] + ry * hit[5] + rz * hit[6];
        const gap = v < garment.points ? GAP : GAP + garment.thickness;
        if (side >= gap || side < -LAP) continue;
        const past = Math.sqrt(Math.max(0, rx * rx + ry * ry + rz * rz - side * side));
        const by = (gap - side) * Math.min(1, Math.max(0, 1 - (past - EDGE) / FADE));
        if (by <= 0) continue;
        any = true;
        rests[p] = NaN;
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

  /** Where a triangle of the garment is still cut, in a crease between points that are each clear, its points go a little further out. */
  private free(it: Layer, solid: Surface, skin: Surface, spared: Uint8Array | null, last: Int32Array): void {
    const { garment, base, parts, marked } = it;
    const { faces } = garment;
    for (let round = 0; round < NUDGES; round++) {
      let any = false;
      for (let f = 0; f < faces.length; f += 3) {
        const a = faces[f], b = faces[f + 1], c = faces[f + 2];
        if (!solid.crossed(base, a * 3, b * 3, c * 3, parts[a] | parts[b] | parts[c], spared)) continue;
        if (!any) marked.fill(0);
        any = true;
        marked[a] = marked[b] = marked[c] = 1;
      }
      if (!any) return;
      for (let v = 0, p = 0; v < marked.length; v++, p += 3) {
        if (!marked[v] || !skin.nearest(base[p], base[p + 1], base[p + 2], parts[v], last[v])) continue;
        base[p] += skin.hit[4] * NUDGE;
        base[p + 1] += skin.hit[5] * NUDGE;
        base[p + 2] += skin.hit[6] * NUDGE;
      }
    }
  }

  /** Opens small pleats of one layer: points of a triangle that faces against the cloth round it go toward their neighbours, and out again if that brought them near the skin. */
  private unfold(it: Layer, at: number): void {
    const { garment, faces, base, way, lean, old, parts, clearance, start, beside, hem, marked, onSkin: last } = it;
    const n = garment.points, from = at * 3;
    const { skin } = this;
    for (let round = 0; round < PLEATS; round++) {
      facing(way, lean, base, from, faces);
      let any = false;
      for (let f = 0; f < faces.length; f += 3) {
        const a = faces[f], b = faces[f + 1], c = faces[f + 2];
        if (against(way, f, lean, a * 3, b * 3, c * 3) >= 0.45) continue;
        if (!any) marked.fill(0);
        any = true;
        marked[a] = marked[b] = marked[c] = 1;
      }
      if (!any) return;
      for (let wider = Math.min(3, Math.floor((8 * round) / PLEATS)); wider > 0; wider--) {
        for (let v = 0; v < n; v++) if (marked[v] === 1) for (let i = start[v]; i < start[v + 1]; i++) if (beside[i] < n && !marked[beside[i]]) marked[beside[i]] = 2;
        for (let v = 0; v < n; v++) if (marked[v]) marked[v] = 1;
      }
      old.set(base.subarray(from, from + n * 3));
      for (let v = 0, p = from; v < n; v++, p += 3) {
        if (!marked[v]) continue;
        let x = 0, y = 0, z = 0, count = 0;
        const add = (u: number): void => {
          x += old[u * 3];
          y += old[u * 3 + 1];
          z += old[u * 3 + 2];
          count++;
        };
        const rim = hem[v];
        if (rim) rim.forEach(add);
        else for (let i = start[v]; i < start[v + 1]; i++) if (beside[i] < n) add(beside[i]);
        if (!count) continue;
        x = old[v * 3] + (x / count - old[v * 3]) * LEAD;
        y = old[v * 3 + 1] + (y / count - old[v * 3 + 1]) * LEAD;
        z = old[v * 3 + 2] + (z / count - old[v * 3 + 2]) * LEAD;
        const least = (0.5 - (0.45 * round) / PLEATS) * clearance[v + at];
        const { hit } = skin;
        const out = skin.nearest(x, y, z, parts[v], last[v + at]) && hit[0] < least && hit[0] > -least ? least - hit[0] : 0;
        base[p] = x + (out && hit[4] * out);
        base[p + 1] = y + (out && hit[5] * out);
        base[p + 2] = z + (out && hit[6] * out);
      }
    }
  }

  /** Lays the outer layer back over the inner one along the cloth's own normals, thinner in a crease tighter than the cloth is thick. */
  private thick(it: Layer): void {
    const { garment, faces, base, way, lean, old: up, has, start, beside } = it;
    const n = garment.points, h = n * 3, full = garment.thickness;
    facing(way, lean, base, 0, faces);
    up.set(lean);
    for (let v = 0, p = 0; v < n; v++, p += 3) {
      const x = base[p + h] - base[p], y = base[p + h + 1] - base[p + 1], z = base[p + h + 2] - base[p + 2];
      has[v] = Math.min(full, Math.max(0.25 * full, Math.sqrt(x * x + y * y + z * z)));
    }
    for (let round = 0; round < THINNER; round++) {
      for (let v = 0, p = 0; v < n; v++, p += 3) {
        base[p + h] = base[p] + up[p] * has[v];
        base[p + h + 1] = base[p + 1] + up[p + 1] * has[v];
        base[p + h + 2] = base[p + 2] + up[p + 2] * has[v];
      }
      facing(way, lean, base, h, faces);
      let thin = false;
      for (let f = 0; f < faces.length; f += 3) {
        const corners = [faces[f], faces[f + 1], faces[f + 2]];
        const [a, b, c] = [corners[0] * 3, corners[1] * 3, corners[2] * 3];
        if (against(way, f, lean, a, b, c) >= 0.2 && along(way, f, base, a, b, c) >= 0.3) continue;
        let x = up[a] + up[b] + up[c], y = up[a + 1] + up[b + 1] + up[c + 1], z = up[a + 2] + up[b + 2] + up[c + 2];
        const long = Math.sqrt(x * x + y * y + z * z);
        [x, y, z] = long > 0 ? [x / long, y / long, z / long] : [up[a], up[a + 1], up[a + 2]];
        for (const v of corners) {
          up[v * 3] = x;
          up[v * 3 + 1] = y;
          up[v * 3 + 2] = z;
          has[v] = Math.max(THINNEST, 0.4 * has[v]);
        }
        thin = true;
      }
      if (!thin) return;
      for (let pass = 0; pass < 3; pass++) for (let v = 0, p = 0; v < n; v++, p += 3) for (let i = start[v]; i < start[v + 1]; i++) {
        const u = beside[i];
        if (u >= n) continue;
        const x = base[u * 3] - base[p], y = base[u * 3 + 1] - base[p + 1], z = base[u * 3 + 2] - base[p + 2];
        const least = has[u] + 0.03 * Math.sqrt(x * x + y * y + z * z);
        if (least < has[v]) has[v] = least;
      }
    }
  }

  private finish(it: Layer): void {
    const { garment, base, way, lean, blend, settled, faces } = it;
    const { posed, positions, normals } = settled;
    const n = garment.points;
    posed.set(base);
    for (let layer = 0; layer < 2; layer++) {
      const from = layer * n * 3, side = layer === 0 ? -1 : 1;
      facing(way, lean, base, from, faces);
      for (let v = 0, p = 0, b = 0; v < n; v++, p += 3, b += 12) {
        if (!invert(blend, b)) continue;
        const w = from + p;
        const x = base[w] - blend[b + 3], y = base[w + 1] - blend[b + 7], z = base[w + 2] - blend[b + 11];
        positions[w] = BACK[0] * x + BACK[1] * y + BACK[2] * z;
        positions[w + 1] = BACK[3] * x + BACK[4] * y + BACK[5] * z;
        positions[w + 2] = BACK[6] * x + BACK[7] * y + BACK[8] * z;
        const nx = lean[p] * side, ny = lean[p + 1] * side, nz = lean[p + 2] * side;
        normals[w] = BACK[0] * nx + BACK[1] * ny + BACK[2] * nz;
        normals[w + 1] = BACK[3] * nx + BACK[4] * ny + BACK[5] * nz;
        normals[w + 2] = BACK[6] * nx + BACK[7] * ny + BACK[8] * nz;
      }
    }
  }
}

/** For each point on an edge of the cloth, the points beside it along that edge. */
function hemOf(faces: Uint32Array, n: number): Array<readonly number[] | undefined> {
  const sides = new Set<number>();
  for (let e = 0; e < faces.length; e++) sides.add(faces[e] * n + faces[e - (e % 3) + ((e + 1) % 3)]);
  const out: Array<number[] | undefined> = new Array(n);
  for (const s of sides) {
    const a = Math.floor(s / n), b = s % n;
    if (sides.has(b * n + a)) continue;
    (out[a] ??= []).push(b);
    (out[b] ??= []).push(a);
  }
  return out;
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

/** How far triangle `f` faces the way its corners do on average, 1 at best; `way` need not be of length 1. */
function against(way: Float32Array, f: number, lean: Float32Array, a: number, b: number, c: number): number {
  const x = lean[a] + lean[b] + lean[c], y = lean[a + 1] + lean[b + 1] + lean[c + 1], z = lean[a + 2] + lean[b + 2] + lean[c + 2];
  const wx = way[f], wy = way[f + 1], wz = way[f + 2];
  return (wx * x + wy * y + wz * z) / (Math.sqrt((wx * wx + wy * wy + wz * wz) * (x * x + y * y + z * z)) || 1);
}

/** The same against the triangle its corners `a`, `b`, `c` make in `at`. */
function along(way: Float32Array, f: number, at: Float32Array, a: number, b: number, c: number): number {
  const ux = at[b] - at[a], uy = at[b + 1] - at[a + 1], uz = at[b + 2] - at[a + 2];
  const vx = at[c] - at[a], vy = at[c + 1] - at[a + 1], vz = at[c + 2] - at[a + 2];
  const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
  const wx = way[f], wy = way[f + 1], wz = way[f + 2];
  return (wx * x + wy * y + wz * z) / (Math.sqrt((wx * wx + wy * wy + wz * wz) * (x * x + y * y + z * z)) || 1);
}

/** The way each triangle of a layer faces, not of length 1, and the way each point does; the layer's points start at `from`. */
function facing(way: Float32Array, out: Float32Array, at: Float32Array, from: number, faces: Uint32Array): void {
  out.fill(0);
  for (let f = 0; f < faces.length; f += 3) {
    const a = faces[f] * 3, b = faces[f + 1] * 3, c = faces[f + 2] * 3;
    const p = a + from, q = b + from, r = c + from;
    const ux = at[q] - at[p], uy = at[q + 1] - at[p + 1], uz = at[q + 2] - at[p + 2];
    const vx = at[r] - at[p], vy = at[r + 1] - at[p + 1], vz = at[r + 2] - at[p + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    way[f] = x;
    way[f + 1] = y;
    way[f + 2] = z;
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
