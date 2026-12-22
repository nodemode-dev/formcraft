import * as THREE from 'three';
import type { Fitting } from '../objects/cloth';

const PER_SECOND = 12;
const MOST_KEYS = 240;

interface Key {
  clip: number;
  time: number;
  laid: ReturnType<Fitting['at']>;
}

/** Other apps only skin a file, so each clip carries where the clothes settle, as shapes that follow it key by key. */
export function bakeClothes(copy: THREE.Object3D, fitting: Fitting, clips: THREE.AnimationClip[], pose: () => void): void {
  const long = clips.reduce((sum, clip) => sum + clip.duration, 0);
  const rate = Math.min(PER_SECOND, MOST_KEYS / Math.max(long, 1e-3));
  const mixer = new THREE.AnimationMixer(copy);
  const keys: Key[] = [];
  clips.forEach((clip, index) => {
    const count = Math.max(1, Math.round(clip.duration * rate));
    const action = mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1).play();
    action.clampWhenFinished = true;
    for (let i = 0; i <= count; i++) {
      const time = (clip.duration * i) / count;
      mixer.setTime(time);
      keys.push({ clip: index, time, laid: fitting.at(copy) });
    }
    mixer.stopAllAction();
    mixer.uncacheClip(clip);
  });
  pose();
  const still = fitting.at(copy);
  fitting.names.forEach((name, at) => {
    const mesh = copy.getObjectByName(name) as THREE.SkinnedMesh;
    const geometry = mesh.geometry.clone();
    geometry.setAttribute('position', new THREE.BufferAttribute(still[at].positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(still[at].normals, 3));
    geometry.morphTargetsRelative = true;
    if (keys.length) {
      geometry.morphAttributes.position = keys.map((key, k) => {
        const moved = key.laid[at].positions.map((v, i) => v - still[at].positions[i]);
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
      const own = keys.flatMap((key, k) => (key.clip === index ? [k] : []));
      const values = new Float32Array(own.length * keys.length);
      own.forEach((k, row) => {
        values[row * keys.length + k] = 1;
      });
      clip.tracks.push(new THREE.NumberKeyframeTrack(`${mesh.name}.morphTargetInfluences`, own.map((k) => keys[k].time), Array.from(values)));
    });
  });
}
