import * as THREE from 'three';

const PER_SET = 4;

function setsOf(geometry: THREE.BufferGeometry): Array<[THREE.BufferAttribute, THREE.BufferAttribute]> {
  const out: Array<[THREE.BufferAttribute, THREE.BufferAttribute]> = [];
  const first = geometry.getAttribute('skinIndex') as THREE.BufferAttribute | undefined;
  const firstW = geometry.getAttribute('skinWeight') as THREE.BufferAttribute | undefined;
  if (first && firstW) out.push([first, firstW]);
  for (let n = 1; ; n++) {
    const j = geometry.getAttribute(`joints_${n}`) as THREE.BufferAttribute | undefined;
    const w = geometry.getAttribute(`weights_${n}`) as THREE.BufferAttribute | undefined;
    if (!j || !w) return out;
    out.push([j, w]);
  }
}

function drop(geometry: THREE.BufferGeometry): void {
  for (const name of Object.keys(geometry.attributes)) if (/^(joints|weights)_\d+$|^_(joints|weights)_reduced$/.test(name)) geometry.deleteAttribute(name);
}

export function fourInfluences(mesh: THREE.SkinnedMesh): 'kept' | 'engine' | 'reduced' {
  const { geometry } = mesh;
  const sets = setsOf(geometry);
  if (sets.length < 2) {
    drop(geometry);
    return 'kept';
  }
  const joints = geometry.getAttribute('_joints_reduced') as THREE.BufferAttribute | undefined;
  const weights = geometry.getAttribute('_weights_reduced') as THREE.BufferAttribute | undefined;
  if (joints && weights && joints.itemSize === PER_SET && weights.itemSize === PER_SET) {
    geometry.setAttribute('skinIndex', joints);
    geometry.setAttribute('skinWeight', weights);
    drop(geometry);
    mesh.normalizeSkinWeights();
    return 'engine';
  }
  const count = sets[0][0].count;
  const outJ = new Uint16Array(count * PER_SET);
  const outW = new Float32Array(count * PER_SET);
  const pairs: Array<[number, number]> = [];
  for (let v = 0; v < count; v++) {
    pairs.length = 0;
    let rest = 0;
    for (const [, w] of sets.slice(1)) for (let k = 0; k < PER_SET; k++) rest += w.getComponent(v, k);
    for (const [j, w] of sets) {
      const share = w === sets[0][1] ? Math.max(0, 1 - rest) : 1;
      for (let k = 0; k < PER_SET; k++) {
        const weight = w.getComponent(v, k) * share;
        if (!(weight > 0)) continue;
        const bone = j.getComponent(v, k);
        const have = pairs.find((p) => p[0] === bone);
        if (have) have[1] += weight;
        else pairs.push([bone, weight]);
      }
    }
    pairs.sort((a, b) => b[1] - a[1]);
    let sum = 0;
    for (let k = 0; k < Math.min(PER_SET, pairs.length); k++) sum += pairs[k][1];
    for (let k = 0; k < Math.min(PER_SET, pairs.length); k++) {
      outJ[v * PER_SET + k] = pairs[k][0];
      outW[v * PER_SET + k] = pairs[k][1] / (sum || 1);
    }
  }
  geometry.setAttribute('skinIndex', new THREE.BufferAttribute(outJ, PER_SET));
  geometry.setAttribute('skinWeight', new THREE.BufferAttribute(outW, PER_SET));
  drop(geometry);
  return 'reduced';
}
