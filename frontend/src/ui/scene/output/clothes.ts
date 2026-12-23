import * as THREE from 'three';
import type { Fitting } from '../objects/cloth';

const PER_SECOND = 12;
const MOST_KEYS = 240;

const TURN_MS = 60;
const SAME_M = 1e-5;

type Laid = ReturnType<Fitting['at']>;

interface Key {
  clip: number;
  time: number;
  shape: number;
}

const alike = (a: Laid, b: Laid): boolean => a.every((one, g) => one.positions.every((v, i) => Math.abs(v - b[g].positions[i]) < SAME_M));

/** Other apps only skin a file, so each clip carries where the clothes settle, as shapes that follow it key by key. */
export async function bakeClothes(copy: THREE.Object3D, fitting: Fitting, clips: THREE.AnimationClip[], pose: () => void): Promise<void> {
  const long = clips.reduce((sum, clip) => sum + clip.duration, 0);
  const rate = Math.min(PER_SECOND, MOST_KEYS / Math.max(long, 1e-3));
  const mixer = new THREE.AnimationMixer(copy);
  const keys: Key[] = [];
  const shapes: Laid[] = [];
  let since = performance.now();
  for (const [index, clip] of clips.entries()) {
    const count = Math.max(1, Math.round(clip.duration * rate));
    const action = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1).play();
    action.clampWhenFinished = true;
    for (let i = 0; i <= count; i++) {
      const time = (clip.duration * i) / count;
      mixer.setTime(time);
      const laid = fitting.at(copy);
      if (!shapes.length || !alike(laid, shapes[shapes.length - 1])) shapes.push(laid);
      keys.push({ clip: index, time, shape: shapes.length - 1 });
      if (performance.now() - since > TURN_MS) {
        await new Promise((done) => setTimeout(done, 0));
        since = performance.now();
      }
    }
    mixer.stopAllAction();
    mixer.uncacheClip(clip);
  }
  pose();
  const still = fitting.at(copy);
  fitting.names.forEach((name, at) => {
    const mesh = copy.getObjectByName(name) as THREE.SkinnedMesh;
    const geometry = mesh.geometry.clone();
    geometry.setAttribute('position', new THREE.BufferAttribute(still[at].positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(still[at].normals, 3));
    geometry.morphTargetsRelative = true;
    if (shapes.length) {
      geometry.morphAttributes.position = shapes.map((laid, k) => {
        const moved = laid[at].positions.map((v, i) => v - still[at].positions[i]);
        const shape = new THREE.BufferAttribute(moved, 3);
        shape.name = `settle ${k + 1}`;
        return shape;
      });
    }
    mesh.geometry = geometry;
    const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material).clone();
    const { layer, points } = mat.userData as { layer?: number; points?: number };
    mat.userData = { formcraft: 'garment', layer, points };
    mesh.material = mat;
    mesh.updateMorphTargets();
    clips.forEach((clip, index) => {
      const own = keys.filter((key) => key.clip === index);
      const values = new Float32Array(own.length * shapes.length);
      own.forEach((key, row) => {
        values[row * shapes.length + key.shape] = 1;
      });
      clip.tracks.push(new THREE.NumberKeyframeTrack(`${mesh.name}.morphTargetInfluences`, own.map((key) => key.time), Array.from(values)));
    });
  });
}
