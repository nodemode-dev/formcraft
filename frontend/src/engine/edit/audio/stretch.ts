export const STRETCH_MIN = 0.25;
export const STRETCH_MAX = 8;

function hann(n: number): Float32Array {
  const w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
  return w;
}

function bestOffset(ref: Float32Array, refStart: number, mono: Float32Array, ideal: number, tol: number, len: number): number {
  const n = mono.length;
  const lo = Math.max(-tol, -ideal);
  const hi = Math.min(tol, n - len - 1 - ideal);
  if (hi < lo) return 0;
  const score = (d: number, step: number): number => {
    let dot = 0;
    let energy = 1e-9;
    const base = ideal + d;
    for (let i = 0; i < len; i += step) {
      const a = mono[base + i];
      dot += ref[refStart + i] * a;
      energy += a * a;
    }
    return dot / Math.sqrt(energy);
  };
  let best = 0;
  let bestScore = -Infinity;
  for (let d = lo; d <= hi; d += 4) {
    const s = score(d, 4);
    if (s > bestScore) {
      bestScore = s;
      best = d;
    }
  }
  const from = Math.max(lo, best - 3);
  const to = Math.min(hi, best + 3);
  bestScore = -Infinity;
  let fine = best;
  for (let d = from; d <= to; d++) {
    const s = score(d, 2);
    if (s > bestScore) {
      bestScore = s;
      fine = d;
    }
  }
  return fine;
}

export function timeStretch(channels: Float32Array[], sampleRate: number, rate: number): Float32Array[] {
  const r = Math.min(STRETCH_MAX, Math.max(STRETCH_MIN, rate));
  const inLen = channels.length ? channels[0].length : 0;
  if (!inLen || Math.abs(r - 1) < 1e-4) return channels.map((c) => c.slice());
  const outLen = Math.max(1, Math.round(inLen / r));
  const frame = Math.max(256, 2 * Math.round((sampleRate * 0.04 * Math.min(4, Math.max(1, r))) / 2));
  const hop = frame / 2;
  const analysisHop = hop * r;
  const tol = Math.round(sampleRate * 0.012 * Math.min(4, Math.max(1, r)));
  if (inLen < frame * 2) return channels.map((c) => resampleLinear(c, outLen));
  const win = hann(frame);
  const mono = new Float32Array(inLen);
  for (const c of channels) for (let i = 0; i < inLen; i++) mono[i] += c[i] / channels.length;
  const outs = channels.map(() => new Float32Array(outLen + frame));
  const frames = Math.ceil(outLen / hop) + 1;
  let prevPos = 0;
  const ref = new Float32Array(hop);
  for (let k = 0; k < frames; k++) {
    const outPos = k * hop;
    let pos: number;
    if (k === 0) pos = 0;
    else {
      const ideal = Math.min(inLen - frame - 1, Math.round(k * analysisHop));
      const refFrom = prevPos + hop;
      if (refFrom + hop >= inLen) {
        pos = Math.max(0, ideal);
      } else {
        for (let i = 0; i < hop; i++) ref[i] = mono[refFrom + i];
        pos = Math.max(0, ideal + bestOffset(ref, 0, mono, Math.max(0, ideal), tol, hop));
      }
    }
    pos = Math.min(pos, inLen - frame);
    if (pos < 0) break;
    for (let ci = 0; ci < channels.length; ci++) {
      const src = channels[ci];
      const dst = outs[ci];
      for (let i = 0; i < frame; i++) {
        const o = outPos + i;
        if (o >= dst.length) break;
        const g = k === 0 && i < hop ? 1 : win[i];
        dst[o] += src[pos + i] * g;
      }
    }
    prevPos = pos;
  }
  return outs.map((o) => o.slice(0, outLen));
}

export function resampleLinear(src: Float32Array, outLen: number): Float32Array {
  const out = new Float32Array(outLen);
  if (!src.length) return out;
  const step = src.length / outLen;
  for (let i = 0; i < outLen; i++) {
    const p = i * step;
    const a = Math.floor(p);
    const f = p - a;
    out[i] = src[a] * (1 - f) + (src[Math.min(src.length - 1, a + 1)] ?? 0) * f;
  }
  return out;
}
