const REACH = 0.1;
const COARSE = 0.02;
const FINE = 0.01;
const MARGIN = REACH + FINE;
/** How deep one garment may lie inside another before they count as apart, in metres. */
export const LAP = 0.04;
const OUTSIDE = 1;
const BESIDE = 2;

function edgesAcross(faces: Uint32Array): Int32Array {
  const open = new Map<number, number>();
  const out = new Int32Array(faces.length).fill(-1);
  for (let e = 0; e < faces.length; e++) {
    const f = e - (e % 3);
    const a = faces[e], b = faces[f + ((e + 1) % 3)];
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

/**
 * A posed surface for nearest points. One is kept per body and filled again for each pose. The triangles sit in a fine
 * grid round the cloth only; a closed body also gets a coarse grid, filled from outside, that tells which cloth hangs
 * clear of it without a search.
 */
export class Surface {
  /** After `nearest`: how far the point stands outside (negative inside), the nearest point, the way out. */
  readonly hit = new Float64Array(7);
  /** The triangle `nearest` found, to start the next search for the same point from. */
  found = -1;
  private readonly over: Int32Array;
  private readonly about: Uint32Array;
  private readonly aboutFrom: Uint32Array;
  private readonly seen: Int32Array;
  private stamp = 0;
  private lx = 0;
  private ly = 0;
  private lz = 0;
  private nx = 1;
  private ny = 1;
  private nz = 1;
  private start = new Int32Array(2);
  private next = new Int32Array(1);
  private held = new Int32Array(0);
  private cx = 0;
  private cy = 0;
  private cz = 0;
  private mx = 1;
  private my = 1;
  private mz = 1;
  /** The middle of each triangle in the fine grid and how far its corners reach from there. */
  private readonly ball: Float32Array;
  private state = new Uint8Array(1);
  private open = new Int32Array(1);
  private ax = 0;
  private ay = 0;
  private az = 0;
  private on = 0;

  constructor(
    readonly points: Float32Array,
    private readonly faces: Uint32Array,
    private readonly zones: Uint16Array,
    private readonly closed = false,
  ) {
    this.over = edgesAcross(faces);
    this.seen = new Int32Array(faces.length / 3);
    this.ball = new Float32Array((faces.length / 3) * 4);
    this.aboutFrom = new Uint32Array(points.length / 3 + 1);
    for (const v of faces) this.aboutFrom[v + 1]++;
    for (let v = 1; v < this.aboutFrom.length; v++) this.aboutFrom[v] += this.aboutFrom[v - 1];
    this.about = new Uint32Array(faces.length);
    const next = this.aboutFrom.slice();
    for (let e = 0; e < faces.length; e++) this.about[next[faces[e]]++] = e;
  }

  /** Takes the pose in `points`; `cloth` holds the points that will be asked for, `mask` the parts they answer to; `same` says the pose is that of the last call. */
  fill(cloth: Float32Array, mask: number, same = false): void {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < cloth.length; i += 3) for (let x = 0; x < 3; x++) {
      const v = cloth[i + x];
      if (v < lo[x]) lo[x] = v;
      if (v > hi[x]) hi[x] = v;
    }
    this.fine(lo.map((v) => v - MARGIN), hi.map((v) => v + MARGIN), mask);
    if (same) return;
    if (this.closed) this.coarse();
    else this.bound();
  }

  /** Marks the cells an open surface goes through and those beside them. */
  private bound(): void {
    const { points, faces } = this;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < points.length; i++) {
      if (points[i] < lo[i % 3]) lo[i % 3] = points[i];
      if (points[i] > hi[i % 3]) hi[i % 3] = points[i];
    }
    [this.cx, this.cy, this.cz] = lo.map((v) => v - LAP);
    [this.mx, this.my, this.mz] = hi.map((v, x) => Math.floor((v - lo[x]) / LAP) + 3);
    const { cx, cy, cz, mx, my, mz } = this;
    const cells = mx * my * mz;
    if (this.state.length < cells) this.state = new Uint8Array(cells + (cells >> 1));
    else this.state.fill(0);
    const { state } = this;
    for (let f = 0; f < faces.length; f += 3) {
      const a = faces[f] * 3, b = faces[f + 1] * 3, c = faces[f + 2] * 3;
      const x0 = Math.max(0, Math.floor((Math.min(points[a], points[b], points[c]) - cx) / LAP) - 1), x1 = Math.min(mx - 1, Math.floor((Math.max(points[a], points[b], points[c]) - cx) / LAP) + 1);
      const y0 = Math.max(0, Math.floor((Math.min(points[a + 1], points[b + 1], points[c + 1]) - cy) / LAP) - 1), y1 = Math.min(my - 1, Math.floor((Math.max(points[a + 1], points[b + 1], points[c + 1]) - cy) / LAP) + 1);
      const z0 = Math.max(0, Math.floor((Math.min(points[a + 2], points[b + 2], points[c + 2]) - cz) / LAP) - 1), z1 = Math.min(mz - 1, Math.floor((Math.max(points[a + 2], points[b + 2], points[c + 2]) - cz) / LAP) + 1);
      for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) state[x + mx * (y + my * z)] = BESIDE;
    }
  }

  private fine(lo: number[], hi: number[], mask: number): void {
    const { points, faces, zones } = this;
    [this.lx, this.ly, this.lz] = lo;
    [this.nx, this.ny, this.nz] = hi.map((v, x) => Math.floor((v - lo[x]) / FINE) + 1);
    const { lx, ly, lz, nx, ny, nz } = this;
    const cells = nx * ny * nz;
    if (this.start.length <= cells) {
      this.start = new Int32Array(cells + (cells >> 1) + 1);
      this.next = new Int32Array(this.start.length);
    } else this.start.fill(0, 0, cells + 1);
    const { start } = this;
    const per = 1 / FINE;
    for (let pass = 0; pass < 2; pass++) {
      for (let f = 0, k = 0; f < faces.length; f += 3, k++) {
        if (!(zones[k] & mask)) continue;
        const a = faces[f] * 3, b = faces[f + 1] * 3, c = faces[f + 2] * 3;
        const x0 = Math.floor((Math.min(points[a], points[b], points[c]) - lx) * per), x1 = Math.floor((Math.max(points[a], points[b], points[c]) - lx) * per);
        if (x1 < 0 || x0 >= nx) continue;
        const y0 = Math.floor((Math.min(points[a + 1], points[b + 1], points[c + 1]) - ly) * per), y1 = Math.floor((Math.max(points[a + 1], points[b + 1], points[c + 1]) - ly) * per);
        if (y1 < 0 || y0 >= ny) continue;
        const z0 = Math.floor((Math.min(points[a + 2], points[b + 2], points[c + 2]) - lz) * per), z1 = Math.floor((Math.max(points[a + 2], points[b + 2], points[c + 2]) - lz) * per);
        if (z1 < 0 || z0 >= nz) continue;
        if (pass === 0) this.round(k, a, b, c);
        for (let z = Math.max(0, z0); z <= z1 && z < nz; z++) for (let y = Math.max(0, y0); y <= y1 && y < ny; y++) for (let x = Math.max(0, x0); x <= x1 && x < nx; x++) {
          const at = x + nx * (y + ny * z);
          if (pass === 0) start[at + 1]++;
          else this.held[this.next[at]++] = k;
        }
      }
      if (pass === 1) break;
      for (let i = 1; i <= cells; i++) start[i] += start[i - 1];
      this.next.set(start.subarray(0, cells));
      if (this.held.length < start[cells]) this.held = new Int32Array(start[cells] + (start[cells] >> 1));
    }
  }

  private round(k: number, a: number, b: number, c: number): void {
    const { points, ball } = this;
    const x = (points[a] + points[b] + points[c]) / 3, y = (points[a + 1] + points[b + 1] + points[c + 1]) / 3, z = (points[a + 2] + points[b + 2] + points[c + 2]) / 3;
    let far = 0;
    for (let i = 0, p = a; i < 3; i++, p = i === 1 ? b : c) far = Math.max(far, (points[p] - x) ** 2 + (points[p + 1] - y) ** 2 + (points[p + 2] - z) ** 2);
    ball[k * 4] = x;
    ball[k * 4 + 1] = y;
    ball[k * 4 + 2] = z;
    ball[k * 4 + 3] = Math.sqrt(far) + 1e-5;
  }

  private coarse(): void {
    const { points, faces } = this;
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < points.length; i += 3) for (let x = 0; x < 3; x++) {
      const v = points[i + x];
      if (v < lo[x]) lo[x] = v;
      if (v > hi[x]) hi[x] = v;
    }
    [this.cx, this.cy, this.cz] = lo.map((v) => v - COARSE);
    [this.mx, this.my, this.mz] = hi.map((v, x) => Math.floor((v - lo[x]) / COARSE) + 3);
    const { cx, cy, cz, mx, my, mz } = this;
    const cells = mx * my * mz;
    if (this.state.length < cells) {
      this.state = new Uint8Array(cells + (cells >> 1));
      this.open = new Int32Array(this.state.length);
    } else this.state.fill(0);
    const { state, open } = this;
    const per = 1 / COARSE;
    const slice = mx * my;
    for (let f = 0; f < faces.length; f += 3) {
      const a = faces[f] * 3, b = faces[f + 1] * 3, c = faces[f + 2] * 3;
      const x0 = ((Math.min(points[a], points[b], points[c]) - cx) * per) | 0, x1 = ((Math.max(points[a], points[b], points[c]) - cx) * per) | 0;
      const y0 = ((Math.min(points[a + 1], points[b + 1], points[c + 1]) - cy) * per) | 0, y1 = ((Math.max(points[a + 1], points[b + 1], points[c + 1]) - cy) * per) | 0;
      const z0 = ((Math.min(points[a + 2], points[b + 2], points[c + 2]) - cz) * per) | 0, z1 = ((Math.max(points[a + 2], points[b + 2], points[c + 2]) - cz) * per) | 0;
      for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) state[x + mx * (y + my * z)] = BESIDE;
    }
    let top = 0;
    const put = (n: number): void => {
      if (state[n] !== 0) return;
      state[n] = OUTSIDE;
      open[top++] = n;
    };
    put(0);
    while (top > 0) {
      const c = open[--top];
      const x = c % mx, y = ((c / mx) | 0) % my, z = (c / slice) | 0;
      if (x > 0) put(c - 1);
      if (x + 1 < mx) put(c + 1);
      if (y > 0) put(c - mx);
      if (y + 1 < my) put(c + mx);
      if (z > 0) put(c - slice);
      if (z + 1 < mz) put(c + slice);
    }
  }

  /** Whether a point is sure to be farther than `LAP` from an open surface. */
  beyond(px: number, py: number, pz: number): boolean {
    const { mx, my, mz, state } = this;
    const x = Math.floor((px - this.cx) / LAP), y = Math.floor((py - this.cy) / LAP), z = Math.floor((pz - this.cz) / LAP);
    return x < 0 || y < 0 || z < 0 || x >= mx || y >= my || z >= mz || state[x + mx * (y + my * z)] === 0;
  }

  /** Whether a point hangs clear of a closed body: outside it, with no skin in its cell or a cell beside it. */
  away(px: number, py: number, pz: number): boolean {
    if (!this.closed) return false;
    const { mx, my, mz, state } = this;
    const x = Math.floor((px - this.cx) / COARSE), y = Math.floor((py - this.cy) / COARSE), z = Math.floor((pz - this.cz) / COARSE);
    if (x < 0 || y < 0 || z < 0 || x >= mx || y >= my || z >= mz) return true;
    for (let k = Math.max(0, z - 1); k <= z + 1 && k < mz; k++) for (let j = Math.max(0, y - 1); j <= y + 1 && j < my; j++) for (let i = Math.max(0, x - 1); i <= x + 1 && i < mx; i++) if (state[i + mx * (j + my * k)] !== OUTSIDE) return false;
    return true;
  }

  nearest(px: number, py: number, pz: number, mask: number, from: number, most = REACH): boolean {
    const { zones, seen, start, held, ball, nx, ny, nz, lx, ly, lz } = this;
    const stamp = ++this.stamp;
    let best = Infinity, bx = 0, by = 0, bz = 0, bf = -1, on = 0;
    if (from >= 0 && zones[from] & mask) {
      seen[from] = stamp;
      best = this.closest(px, py, pz, from);
      bf = from;
      bx = this.ax;
      by = this.ay;
      bz = this.az;
      on = this.on;
    }
    let reach = Math.min(most, bf < 0 ? 1.2 * FINE : Math.sqrt(best) + 1e-7);
    let long = Math.sqrt(best);
    for (;;) {
      const x0 = Math.max(0, Math.floor((px - reach - lx) / FINE)), x1 = Math.min(nx - 1, Math.floor((px + reach - lx) / FINE));
      const y0 = Math.max(0, Math.floor((py - reach - ly) / FINE)), y1 = Math.min(ny - 1, Math.floor((py + reach - ly) / FINE));
      const z0 = Math.max(0, Math.floor((pz - reach - lz) / FINE)), z1 = Math.min(nz - 1, Math.floor((pz + reach - lz) / FINE));
      for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const c = x + nx * (y + ny * z);
        for (let i = start[c], end = start[c + 1]; i < end; i++) {
          const f = held[i];
          if (seen[f] === stamp) continue;
          seen[f] = stamp;
          if (!(zones[f] & mask)) continue;
          const wx = ball[f * 4] - px, wy = ball[f * 4 + 1] - py, wz = ball[f * 4 + 2] - pz, off = long + ball[f * 4 + 3];
          if (wx * wx + wy * wy + wz * wz > off * off) continue;
          const d = this.closest(px, py, pz, f);
          if (d < best) {
            best = d;
            long = Math.sqrt(d);
            bf = f;
            bx = this.ax;
            by = this.ay;
            bz = this.az;
            on = this.on;
          }
        }
      }
      if (best <= reach * reach || reach >= most) break;
      reach = Math.min(most, reach * 2);
    }
    this.found = bf;
    if (bf < 0 || best > most * most) return false;
    this.lean(bf, on);
    const { hit } = this;
    const d = Math.sqrt(best);
    const ox = px - bx, oy = py - by, oz = pz - bz;
    const outside = d >= 1e-6 && ox * hit[4] + oy * hit[5] + oz * hit[6] >= 0;
    hit[0] = d < 1e-6 ? 0 : outside ? d : -d;
    hit[1] = bx;
    hit[2] = by;
    hit[3] = bz;
    if (outside) {
      hit[4] = ox / d;
      hit[5] = oy / d;
      hit[6] = oz / d;
    }
    return true;
  }

  /** How far a part of the body in `mask` that faces the nearest point is from it, as in a hip fold or an armpit. */
  gap(reach: number, mask: number): number {
    const { start, held, seen, faces, zones, points, hit, nx, ny, nz, lx, ly, lz } = this;
    const stamp = ++this.stamp;
    const qx = hit[1], qy = hit[2], qz = hit[3], wx = hit[4], wy = hit[5], wz = hit[6];
    const ex = qx + wx * reach, ey = qy + wy * reach, ez = qz + wz * reach;
    const x0 = Math.max(0, Math.floor((Math.min(qx, ex) - lx) / FINE)), x1 = Math.min(nx - 1, Math.floor((Math.max(qx, ex) - lx) / FINE));
    const y0 = Math.max(0, Math.floor((Math.min(qy, ey) - ly) / FINE)), y1 = Math.min(ny - 1, Math.floor((Math.max(qy, ey) - ly) / FINE));
    const z0 = Math.max(0, Math.floor((Math.min(qz, ez) - lz) / FINE)), z1 = Math.min(nz - 1, Math.floor((Math.max(qz, ez) - lz) / FINE));
    let best = Infinity;
    for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const c = x + nx * (y + ny * z);
      for (let i = start[c], end = start[c + 1]; i < end; i++) {
        const k = held[i];
        if (seen[k] === stamp) continue;
        seen[k] = stamp;
        if (!(zones[k] & mask)) continue;
        const a = faces[k * 3] * 3, b = faces[k * 3 + 1] * 3, e = faces[k * 3 + 2] * 3;
        const ux = points[b] - points[a], uy = points[b + 1] - points[a + 1], uz = points[b + 2] - points[a + 2];
        const vx = points[e] - points[a], vy = points[e + 1] - points[a + 1], vz = points[e + 2] - points[a + 2];
        const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
        const along = fx * wx + fy * wy + fz * wz;
        if (along >= 0 || along * along < 0.0025 * (fx * fx + fy * fy + fz * fz)) continue;
        const d = ((points[a] - qx) * fx + (points[a + 1] - qy) * fy + (points[a + 2] - qz) * fz) / along;
        if (d <= 1e-5 || d >= best || d > reach) continue;
        if (within(points, a, b, e, qx + wx * d, qy + wy * d, qz + wz * d, fx, fy, fz)) best = d;
      }
    }
    return best;
  }

  /** Whether a triangle, given by its corners' places in `of`, is cut by one of this surface that is not in `spared`. */
  crossed(of: Float32Array, a: number, b: number, c: number, mask: number, spared: Uint8Array | null): boolean {
    const { start, held, seen, faces, zones, points, nx, ny, nz, lx, ly, lz } = this;
    const stamp = ++this.stamp;
    const x0 = Math.min(of[a], of[b], of[c]), x1 = Math.max(of[a], of[b], of[c]);
    const y0 = Math.min(of[a + 1], of[b + 1], of[c + 1]), y1 = Math.max(of[a + 1], of[b + 1], of[c + 1]);
    const z0 = Math.min(of[a + 2], of[b + 2], of[c + 2]), z1 = Math.max(of[a + 2], of[b + 2], of[c + 2]);
    const i0 = Math.max(0, Math.floor((x0 - lx) / FINE)), i1 = Math.min(nx - 1, Math.floor((x1 - lx) / FINE));
    const j0 = Math.max(0, Math.floor((y0 - ly) / FINE)), j1 = Math.min(ny - 1, Math.floor((y1 - ly) / FINE));
    const k0 = Math.max(0, Math.floor((z0 - lz) / FINE)), k1 = Math.min(nz - 1, Math.floor((z1 - lz) / FINE));
    for (let k = k0; k <= k1; k++) for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const cell = i + nx * (j + ny * k);
      for (let h = start[cell], end = start[cell + 1]; h < end; h++) {
        const f = held[h];
        if (seen[f] === stamp) continue;
        seen[f] = stamp;
        if (!(zones[f] & mask) || spared?.[f]) continue;
        const p = faces[f * 3] * 3, q = faces[f * 3 + 1] * 3, r = faces[f * 3 + 2] * 3;
        if (Math.min(points[p], points[q], points[r]) > x1 || Math.max(points[p], points[q], points[r]) < x0) continue;
        if (Math.min(points[p + 1], points[q + 1], points[r + 1]) > y1 || Math.max(points[p + 1], points[q + 1], points[r + 1]) < y0) continue;
        if (Math.min(points[p + 2], points[q + 2], points[r + 2]) > z1 || Math.max(points[p + 2], points[q + 2], points[r + 2]) < z0) continue;
        if (pierces(of, a, b, points, p, q, r) || pierces(of, b, c, points, p, q, r) || pierces(of, c, a, points, p, q, r)) return true;
        if (pierces(points, p, q, of, a, b, c) || pierces(points, q, r, of, a, b, c) || pierces(points, r, p, of, a, b, c)) return true;
      }
    }
    return false;
  }

  private turned(f: number, share: number): void {
    const { faces, points, hit } = this;
    const a = faces[f * 3] * 3, b = faces[f * 3 + 1] * 3, c = faces[f * 3 + 2] * 3;
    const ux = points[b] - points[a], uy = points[b + 1] - points[a + 1], uz = points[b + 2] - points[a + 2];
    const vx = points[c] - points[a], vy = points[c + 1] - points[a + 1], vz = points[c + 2] - points[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    const long = share / (Math.sqrt(x * x + y * y + z * z) || 1);
    hit[4] += x * long;
    hit[5] += y * long;
    hit[6] += z * long;
  }

  /** The way out of the surface at a face, an edge or a corner of triangle `f`. */
  private lean(f: number, on: number): void {
    const { hit, faces, points } = this;
    hit[4] = hit[5] = hit[6] = 0;
    if (on < 4) {
      this.turned(f, 1);
      const beside = on > 0 ? this.over[f * 3 + on - 1] : -1;
      if (beside >= 0) this.turned(beside, 1);
    } else {
      const v = faces[f * 3 + on - 4];
      for (let i = this.aboutFrom[v]; i < this.aboutFrom[v + 1]; i++) {
        const e = this.about[i];
        const k = e - (e % 3);
        this.turned(k / 3, angle(points, v * 3, faces[k + ((e + 1) % 3)] * 3, faces[k + ((e + 2) % 3)] * 3));
      }
    }
    const long = Math.sqrt(hit[4] * hit[4] + hit[5] * hit[5] + hit[6] * hit[6]) || 1;
    hit[4] /= long;
    hit[5] /= long;
    hit[6] /= long;
  }

  private closest(px: number, py: number, pz: number, f: number): number {
    const { points, faces } = this;
    const a = faces[f * 3] * 3, b = faces[f * 3 + 1] * 3, c = faces[f * 3 + 2] * 3;
    const ax = points[a], ay = points[a + 1], az = points[a + 2];
    const ux = points[b] - ax, uy = points[b + 1] - ay, uz = points[b + 2] - az;
    const vx = points[c] - ax, vy = points[c + 1] - ay, vz = points[c + 2] - az;
    const wx = px - ax, wy = py - ay, wz = pz - az;
    const d1 = ux * wx + uy * wy + uz * wz, d2 = vx * wx + vy * wy + vz * wz;
    let s = 0, t = 0, on = 4;
    if (d1 > 0 || d2 > 0) {
      const uv = ux * vx + uy * vy + uz * vz;
      const d3 = d1 - (ux * ux + uy * uy + uz * uz), d4 = d2 - uv, d5 = d1 - uv, d6 = d2 - (vx * vx + vy * vy + vz * vz);
      const vc = d1 * d4 - d3 * d2, vb = d5 * d2 - d1 * d6, va = d3 * d6 - d5 * d4;
      if (d3 >= 0 && d4 <= d3) {
        s = 1;
        on = 5;
      } else if (vc <= 0 && d1 >= 0 && d3 <= 0) {
        s = d1 / (d1 - d3);
        on = 1;
      } else if (d6 >= 0 && d5 <= d6) {
        t = 1;
        on = 6;
      } else if (vb <= 0 && d2 >= 0 && d6 <= 0) {
        t = d2 / (d2 - d6);
        on = 3;
      } else if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
        t = (d4 - d3) / (d4 - d3 + d5 - d6);
        s = 1 - t;
        on = 2;
      } else {
        const k = 1 / (va + vb + vc);
        s = vb * k;
        t = vc * k;
        on = 0;
      }
    }
    this.ax = ax + ux * s + vx * t;
    this.ay = ay + uy * s + vy * t;
    this.az = az + uz * s + vz * t;
    this.on = on;
    const x = this.ax - px, y = this.ay - py, z = this.az - pz;
    return x * x + y * y + z * z;
  }
}

/** Whether the segment from `p` to `q` goes through a triangle. */
function pierces(at: Float32Array, p: number, q: number, of: Float32Array, a: number, b: number, c: number): boolean {
  const ax = of[a], ay = of[a + 1], az = of[a + 2];
  const ux = of[b] - ax, uy = of[b + 1] - ay, uz = of[b + 2] - az;
  const vx = of[c] - ax, vy = of[c + 1] - ay, vz = of[c + 2] - az;
  const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const s = (at[p] - ax) * nx + (at[p + 1] - ay) * ny + (at[p + 2] - az) * nz;
  const e = (at[q] - ax) * nx + (at[q + 1] - ay) * ny + (at[q + 2] - az) * nz;
  if (s * e >= 0) return false;
  const k = s / (s - e);
  const x = at[p] + (at[q] - at[p]) * k, y = at[p + 1] + (at[q + 1] - at[p + 1]) * k, z = at[p + 2] + (at[q + 2] - at[p + 2]) * k;
  const ab = side(of, a, b, x, y, z, nx, ny, nz), bc = side(of, b, c, x, y, z, nx, ny, nz), ca = side(of, c, a, x, y, z, nx, ny, nz);
  return (ab > 0 && bc > 0 && ca > 0) || (ab < 0 && bc < 0 && ca < 0);
}

function side(of: Float32Array, a: number, b: number, x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
  const ux = of[b] - of[a], uy = of[b + 1] - of[a + 1], uz = of[b + 2] - of[a + 2];
  const vx = x - of[a], vy = y - of[a + 1], vz = z - of[a + 2];
  return (uy * vz - uz * vy) * nx + (uz * vx - ux * vz) * ny + (ux * vy - uy * vx) * nz;
}

function within(at: Float32Array, a: number, b: number, c: number, x: number, y: number, z: number, fx: number, fy: number, fz: number): boolean {
  let p = a, q = b;
  for (let k = 0; k < 3; k++) {
    const ux = at[q] - at[p], uy = at[q + 1] - at[p + 1], uz = at[q + 2] - at[p + 2];
    const vx = x - at[p], vy = y - at[p + 1], vz = z - at[p + 2];
    if ((uy * vz - uz * vy) * fx + (uz * vx - ux * vz) * fy + (ux * vy - uy * vx) * fz < 0) return false;
    p = q;
    q = k === 0 ? c : a;
  }
  return true;
}

function angle(at: Float32Array, p: number, q: number, r: number): number {
  const ux = at[q] - at[p], uy = at[q + 1] - at[p + 1], uz = at[q + 2] - at[p + 2];
  const vx = at[r] - at[p], vy = at[r + 1] - at[p + 1], vz = at[r + 2] - at[p + 2];
  const long = Math.sqrt((ux * ux + uy * uy + uz * uz) * (vx * vx + vy * vy + vz * vz)) || 1;
  return Math.acos(Math.min(1, Math.max(-1, (ux * vx + uy * vy + uz * vz) / long)));
}
