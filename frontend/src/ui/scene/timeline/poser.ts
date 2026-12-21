import * as THREE from 'three';
import type { Pose, Strip } from '../../../engine/scene/types';
import type { RowWeights } from '../../../engine/scene/timeline';
import type { KitApi, SkinnedInfo } from '../contract';
import { normaliseBone } from '../objects/bones';
import { REST_MORPHS } from '../objects/parts';
import { prepareClip, rawClip } from './clips';

interface Snap {
  node: THREE.Object3D;
  position: THREE.Vector3;
  quaternion: THREE.Quaternion;
  scale: THREE.Vector3;
}

export interface ClipEntry {
  clip: THREE.AnimationClip;
  length: number;
  action: THREE.AnimationAction | null;
}

export function clipTime(loop: boolean, local: number, length: number): number {
  if (!(length > 0)) return 0;
  if (!loop) return Math.min(Math.max(local, 0), length);
  const wrapped = local - Math.floor(local / length) * length;
  return wrapped >= length ? 0 : wrapped;
}

function eachOwn(node: THREE.Object3D, fn: (node: THREE.Object3D) => void): void {
  if (node.userData.handBone) return;
  fn(node);
  for (const child of node.children) eachOwn(child, fn);
}

function snapOf(node: THREE.Object3D): Snap {
  return { node, position: node.position.clone(), quaternion: node.quaternion.clone(), scale: node.scale.clone() };
}

export class Poser {
  readonly info: SkinnedInfo;
  private readonly mixer: THREE.AnimationMixer;
  private readonly bind: Snap[] = [];
  private readonly byName = new Map<string, number>();
  private readonly byKey = new Map<string, number>();
  private hipsIndex = -1;
  private rest: Snap[] = [];
  private readonly entries = new Map<string, ClipEntry>();
  private readonly loading = new Map<string, Promise<ClipEntry | null>>();
  private readonly failed = new Set<string>();

  constructor(info: SkinnedInfo) {
    this.info = info;
    this.mixer = new THREE.AnimationMixer(info.root);
    eachOwn(info.root, (node) => {
      if (node === info.root) return;
      const at = this.bind.length;
      this.bind.push(snapOf(node));
      if (node.name) {
        if (!this.byName.has(node.name)) this.byName.set(node.name, at);
        const key = normaliseBone(node.name);
        if (!this.byKey.has(key)) this.byKey.set(key, at);
      }
    });
    const mapped = info.rig?.bones.get('Hips');
    if (mapped) this.hipsIndex = this.byName.get(mapped.name) ?? -1;
    for (const bone of info.bones) {
      const key = normaliseBone(bone.name);
      if (this.hipsIndex < 0 && (key === 'hips' || key === 'pelvis')) this.hipsIndex = this.byName.get(bone.name) ?? -1;
    }
    this.rest = this.bind;
  }

  get hipsBind(): THREE.Vector3 | null {
    return this.hipsIndex >= 0 ? this.bind[this.hipsIndex].position : null;
  }

  setPose(pose: Pose | null): void {
    if (!pose) {
      this.rest = this.bind;
      return;
    }
    const next = this.bind.map((s) => ({ node: s.node, position: s.position.clone(), quaternion: s.quaternion.clone(), scale: s.scale.clone() }));
    for (const [name, q] of Object.entries(pose.bones)) {
      const at = this.byName.get(name) ?? this.byKey.get(normaliseBone(name));
      if (at !== undefined && Array.isArray(q) && q.length === 4) next[at].quaternion.set(q[0], q[1], q[2], q[3]);
    }
    if (pose.hips && this.hipsIndex >= 0) next[this.hipsIndex].position.set(pose.hips[0], pose.hips[1], pose.hips[2]);
    this.rest = next;
  }

  restore(): void {
    for (const s of this.rest) {
      s.node.position.copy(s.position);
      s.node.quaternion.copy(s.quaternion);
      s.node.scale.copy(s.scale);
      const morphs = s.node.userData[REST_MORPHS] as number[] | undefined;
      const live = morphs ? (s.node as THREE.Mesh).morphTargetInfluences : undefined;
      if (morphs && live) for (let i = 0; i < live.length; i++) live[i] = morphs[i] ?? 0;
    }
  }

  ready(stripId: string): boolean {
    return this.entries.has(stripId);
  }

  broken(stripId: string): boolean {
    return this.failed.has(stripId);
  }

  entry(stripId: string): ClipEntry | undefined {
    return this.entries.get(stripId);
  }

  load(strip: Strip, kit: KitApi): Promise<ClipEntry | null> {
    const have = this.entries.get(strip.id);
    if (have) return Promise.resolve(have);
    if (this.failed.has(strip.id)) return Promise.resolve(null);
    const running = this.loading.get(strip.id);
    if (running) return running;
    const job = rawClip(kit, strip.source, this.info)
      .then((raw) => {
        if (!raw) {
          this.failed.add(strip.id);
          return null;
        }
        const entry: ClipEntry = { clip: prepareClip(raw.clip, this.info, raw.foreign, this.hipsBind), length: raw.clip.duration, action: null };
        this.entries.set(strip.id, entry);
        return entry;
      })
      .catch((err: unknown) => {
        console.error('[timeline] clip', strip.id, err);
        this.failed.add(strip.id);
        return null;
      })
      .finally(() => {
        this.loading.delete(strip.id);
      });
    this.loading.set(strip.id, job);
    return job;
  }

  prune(live: ReadonlySet<string>): void {
    for (const [id, entry] of this.entries) {
      if (live.has(id)) continue;
      this.mixer.uncacheClip(entry.clip);
      this.entries.delete(id);
    }
    for (const id of this.failed) if (!live.has(id)) this.failed.delete(id);
  }

  pose(weights: RowWeights, strips: ReadonlyMap<string, Strip>): void {
    this.mixer.stopAllAction();
    this.restore();
    for (const w of weights.strips) {
      const strip = strips.get(w.stripId);
      const entry = this.entries.get(w.stripId);
      if (!strip || !entry || !(w.weight > 0)) continue;
      if (!entry.action) entry.action = this.mixer.clipAction(entry.clip);
      const action = entry.action;
      action.play();
      action.time = clipTime(strip.loop, w.localTime, entry.length);
      action.setEffectiveWeight(w.weight);
    }
    this.mixer.update(0);
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.info.root);
    this.entries.clear();
    this.loading.clear();
    this.failed.clear();
  }
}
