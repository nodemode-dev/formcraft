import * as THREE from 'three';

const SIZE = 256;
const COMPONENTS = 28;
const STRENGTH = 0.16;

interface Wave {
  fx: number;
  fy: number;
  amp: number;
  phase: number;
}

function prng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function components(): Wave[] {
  const rand = prng(1729);
  const list: Wave[] = [];
  while (list.length < COMPONENTS) {
    const fx = Math.round((rand() * 2 - 1) * 14);
    const fy = Math.round((rand() * 2 - 1) * 14);
    const mag = Math.hypot(fx, fy);
    if (mag < 2 || mag > 14) continue;
    list.push({ fx, fy, amp: 1 / Math.pow(mag, 0.95), phase: rand() * Math.PI * 2 });
  }
  return list;
}

function render(): THREE.DataTexture {
  const waves = components();
  const data = new Uint8Array(SIZE * SIZE * 4);
  const slopes = new Float32Array(SIZE * SIZE * 2);
  const tau = Math.PI * 2;
  let energy = 0;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const v = y / SIZE;
      let dx = 0;
      let dy = 0;
      for (const w of waves) {
        const slope = w.amp * tau * Math.cos(tau * (w.fx * u + w.fy * v) + w.phase);
        dx += slope * w.fx;
        dy += slope * w.fy;
      }
      const at = (y * SIZE + x) * 2;
      slopes[at] = dx;
      slopes[at + 1] = dy;
      energy += dx * dx + dy * dy;
    }
  }
  const gain = STRENGTH / Math.sqrt(energy / (SIZE * SIZE));
  for (let i = 0; i < SIZE * SIZE; i++) {
    const nx = -slopes[i * 2] * gain;
    const ny = -slopes[i * 2 + 1] * gain;
    const len = Math.hypot(nx, ny, 1);
    data[i * 4] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
    data[i * 4 + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
    data[i * 4 + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

let shared: { texture: THREE.DataTexture; refs: number } | null = null;

export function acquireWaves(): THREE.DataTexture {
  if (!shared) shared = { texture: render(), refs: 0 };
  shared.refs++;
  return shared.texture;
}

export function releaseWaves(): void {
  if (!shared) return;
  shared.refs--;
  if (shared.refs > 0) return;
  shared.texture.dispose();
  shared = null;
}
