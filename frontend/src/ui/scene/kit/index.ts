import type * as THREE from 'three';
import type { KitApi, KitItem, KitPose } from '../contract';
import type { ShapeKey, SkyboxId } from '../../../engine/scene/types';
import { CREATURE_DEFS } from './creatures';
import { BODY_SPECS, buildCharacter } from './mannequin';
import { buildClip, MOTION_DEFS } from './motions';
import { applyPose, buildPose, POSE_DEFS, type KitPoseEx } from './poses';
import { packKit } from '../pack/bridge';
import { buildProp, PROP_DEFS } from './props';
import { HUMANOID_RIG } from './rig';
import { buildSet, SET_DEFS } from './sets';
import { createThumbs } from './thumbs';
import { instantiate } from './util';

const SHAPES: { key: ShapeKey; name: string; description: string }[] = [
  { key: 'cube', name: 'Cube', description: 'A one-metre box with sharp corners, the basic block for walls, floors and platforms.' },
  { key: 'sphere', name: 'Sphere', description: 'A smooth ball, useful as a stand-in for a head, a planet or a bouncing prop.' },
  { key: 'cylinder', name: 'Cylinder', description: 'A straight round column, for pillars, drums and tubes.' },
  { key: 'torus', name: 'Donut', description: 'A ring with a round cross-section, for wheels, halos and lifebuoys.' },
  { key: 'cone', name: 'Cone', description: 'A pointed cone on a round base, for hats, roofs and markers.' },
  { key: 'capsule', name: 'Capsule', description: 'A cylinder with rounded ends, a quick body or limb stand-in.' },
];

const SKIES: { id: SkyboxId; name: string; description: string }[] = [
  { id: 'empty', name: 'Empty', description: 'No sky at all, just the plain studio background.' },
  { id: 'day', name: 'Day', description: 'A clear blue daytime sky with a bright horizon.' },
  { id: 'night', name: 'Night', description: 'A deep indigo night sky scattered with stars.' },
  { id: 'overcast', name: 'Overcast', description: 'A soft grey cloud ceiling with flat, even light.' },
  { id: 'black', name: 'Black', description: 'Pure black, for dramatic lighting and glowing subjects.' },
];

const items: KitItem[] = [];
const byId = new Map<string, KitItem>();
const builders = new Map<string, () => THREE.Object3D>();

function register(item: KitItem, build?: () => THREE.Object3D): void {
  items.push(item);
  byId.set(item.id, item);
  if (build) builders.set(item.id, build);
}

for (const s of BODY_SPECS) {
  register({ id: s.id, category: 'characters', name: s.name, description: s.description, kind: 'model', role: 'character', rig: HUMANOID_RIG }, () => buildCharacter(s));
}
for (const c of CREATURE_DEFS) {
  register({ id: c.id, category: 'creatures', name: c.name, description: c.description, kind: 'model', role: 'creature', rig: c.rig }, c.build);
}
for (const o of PROP_DEFS) {
  register({ id: o.id, category: 'objects', name: o.name, description: o.description, kind: 'model', role: 'object' }, () => buildProp(o));
}
for (const s of SET_DEFS) {
  register({ id: s.id, category: 'sets', name: s.name, description: s.description, kind: 'model', role: 'set' }, () => buildSet(s));
}
for (const s of SHAPES) {
  register({ id: `shape.${s.key}`, category: 'shapes', name: s.name, description: s.description, kind: 'shape', shape: s.key });
}
for (const s of SKIES) {
  register({ id: `sky.${s.id}`, category: 'skybox', name: s.name, description: s.description, skybox: s.id });
}
for (const m of MOTION_DEFS) {
  register({ id: m.id, category: 'animations', name: m.name, description: m.description, rig: HUMANOID_RIG, seconds: m.seconds });
}
for (const d of POSE_DEFS) {
  register({ id: d.id, category: 'poses', name: d.name, description: d.description, rig: HUMANOID_RIG });
}

const templates = new Map<string, THREE.Object3D>();
const clips = new Map<string, THREE.AnimationClip>();
const poses = new Map<string, KitPoseEx>();

function template(id: string): THREE.Object3D {
  let t = templates.get(id);
  if (!t) {
    const build = builders.get(id);
    if (!build) throw new Error(`kit: ${id} is not a model`);
    t = build();
    templates.set(id, t);
  }
  return t;
}

function clipSync(id: string): THREE.AnimationClip {
  let c = clips.get(id);
  if (!c) {
    const def = MOTION_DEFS.find((m) => m.id === id);
    if (!def) throw new Error(`kit: ${id} is not an animation`);
    c = buildClip(def);
    clips.set(id, c);
  }
  return c;
}

function poseSync(id: string): KitPoseEx | undefined {
  let p = poses.get(id);
  if (!p) {
    const def = POSE_DEFS.find((d) => d.id === id);
    if (!def) return undefined;
    p = buildPose(def);
    poses.set(id, p);
  }
  return p;
}

const thumbs = createThumbs({
  byId,
  template: (id) => instantiate(template(id)),
  clip: clipSync,
  pose: poseSync,
  applyPose,
});

const pack = packKit(items, byId);

export const kit: KitApi = {
  items,
  item: (id) => byId.get(id),
  model: async (id) => (pack.has(id) ? pack.model(id) : instantiate(template(id))),
  clip: async (id) => clipSync(id),
  pose: (id): KitPose | undefined => poseSync(id),
  thumb: (id) => (pack.has(id) ? pack.thumb(id) : thumbs.thumb(id)),
};

export function poseHips(id: string): [number, number, number] | undefined {
  return poseSync(id)?.hips;
}

export function releaseThumbs(): void {
  thumbs.release();
}

export { applyPose };
export type { KitPoseEx };
