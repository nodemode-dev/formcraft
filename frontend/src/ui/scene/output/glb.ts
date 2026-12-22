import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import type { SceneObject, Strip } from '../../../engine/scene/types';
import { importModelFile, patchMediaMeta, type MetaMedia } from '../../../io/api-media-meta';
import { t } from '../../i18n';
import { saveMedia } from '../../save-media';
import type { SceneContext } from '../context';
import { loadGlb } from '../make/glb';
import { describeSkinned } from '../objects/bones';
import { fittingOf } from '../objects/cloth';
import { plainStrands, SOFT } from '../objects/strands';
import { sourceKey } from '../anims/inspect';
import { Poser } from '../timeline/poser';
import { bakeClothes } from './clothes';

const MAX_FRAMES = 18000;
const STILL = 1e-6;

export interface ExportedCharacter {
  media: MetaMedia;
  clips: Array<{ name: string; seconds: number }>;
  bones: number;
}

function copyOf(live: THREE.Object3D): THREE.Object3D {
  const kept: Array<[THREE.Object3D, Record<string, unknown>]> = [];
  live.traverse((node) => {
    kept.push([node, node.userData]);
    node.userData = node.userData[SOFT] ? { [SOFT]: true } : {};
  });
  try {
    return SkeletonUtils.clone(live);
  } finally {
    for (const [node, data] of kept) node.userData = data;
  }
}

async function restOf(ctx: SceneContext, o: Readonly<SceneObject>): Promise<THREE.Object3D> {
  if (o.asset && 'kit' in o.asset) return ctx.kit.model(o.asset.kit);
  if (o.asset && '$media' in o.asset) return (await loadGlb({ id: o.asset.$media }, new AbortController().signal)).scene;
  throw new Error(t('This model has no file to export.'));
}

function settle(copy: THREE.Object3D, rest: THREE.Object3D): void {
  const from = new Map<string, THREE.Object3D>();
  rest.traverse((node) => {
    if (node !== rest && node.name && !from.has(node.name)) from.set(node.name, node);
  });
  copy.traverse((node) => {
    const at = node === copy ? undefined : from.get(node.name);
    if (!at) return;
    node.position.copy(at.position);
    node.quaternion.copy(at.quaternion);
    node.scale.copy(at.scale);
  });
}

function sampled(ctx: SceneContext, id: string, poser: Poser, strips: ReadonlyMap<string, Strip>): THREE.AnimationClip {
  const { duration } = ctx.store.doc.timeline;
  const count = Math.min(MAX_FRAMES, Math.max(1, Math.round(duration * (ctx.editor.fps || 30))));
  const bones = poser.info.bones;
  const times = new Float32Array(count + 1);
  const turns = bones.map(() => new Float32Array((count + 1) * 4));
  const places = bones.map(() => new Float32Array((count + 1) * 3));
  for (let f = 0; f <= count; f++) {
    times[f] = (duration * f) / count;
    poser.pose(ctx.store.tl.weights(id, times[f]), strips);
    bones.forEach((bone, i) => {
      bone.quaternion.toArray(turns[i], f * 4);
      bone.position.toArray(places[i], f * 3);
    });
  }
  const tracks: THREE.KeyframeTrack[] = [];
  bones.forEach((bone, i) => {
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone.name}.quaternion`, times, turns[i]));
    if (places[i].some((v, at) => Math.abs(v - places[i][at % 3]) > STILL)) tracks.push(new THREE.VectorKeyframeTrack(`${bone.name}.position`, times, places[i]));
  });
  return new THREE.AnimationClip('Timeline', duration, tracks);
}

export async function exportCharacter(ctx: SceneContext, id: string): Promise<ExportedCharacter> {
  const { store, kit, view } = ctx;
  const o = store.object(id);
  const live = (await view.whenBuilt(id))?.skinned;
  if (!o || !live) throw new Error(t('Select a character or rigged model first.'));
  const rest = await restOf(ctx, o);
  const copy = copyOf(live.root);
  settle(copy, rest);
  copy.name = o.name;
  const info = describeSkinned(copy, live.clips);
  if (!info) throw new Error(t('This model has no skeleton, so it has no motion to export.'));
  const poser = new Poser(info);
  const row = store.tl.strips(id);
  const strips = new Map(row.map((s) => [s.id, s]));
  const clips: THREE.AnimationClip[] = [];
  const names = new Set<string>(['Timeline']);
  const seen = new Set<string>();
  try {
    for (const strip of row) {
      const entry = await poser.load(strip, kit);
      if (!entry) throw new Error(`${t('Could not load the animation')} "${strip.name}".`);
      if (seen.has(sourceKey(strip.source))) continue;
      seen.add(sourceKey(strip.source));
      const clip = entry.clip.clone();
      const stem = strip.name || 'Clip';
      clip.name = stem;
      for (let n = 2; names.has(clip.name); n++) clip.name = `${stem} ${n}`;
      names.add(clip.name);
      clips.push(clip);
    }
    poser.setPose(o.pose ?? null);
    if (row.length) clips.unshift(sampled(ctx, id, poser, strips));
    const still = (): void => poser.pose({ rest: 1, strips: [] }, strips);
    const fitting = fittingOf(live.root);
    if (fitting) await bakeClothes(copy, fitting, clips, still);
    else still();
    plainStrands(copy);
    const out = await new GLTFExporter().parseAsync(copy, { binary: true, onlyVisible: true, animations: clips });
    const about = clips.map((c) => ({ name: c.name, seconds: c.duration }));
    const item = await importModelFile(new Blob([out as ArrayBuffer], { type: 'model/gltf-binary' }), `${o.name}.glb`, { hidden: false });
    const meta = { ...item.meta, clips: about };
    const media = await patchMediaMeta(item.id, { role: 'character', meta });
    return { media, clips: about, bones: info.bones.length };
  } finally {
    poser.dispose();
  }
}

let exporting = false;

export async function exportSelected(ctx: SceneContext, id: string | null = ctx.store.selected): Promise<void> {
  if (!id || exporting) return;
  exporting = true;
  ctx.toast(t('Writing the GLB...'), 'info', { key: 'scene-glb' });
  try {
    const { media, clips } = await exportCharacter(ctx, id);
    const text = clips.length ? t('Saved to the library with its skeleton and motion. The clothes are settled for these clips and this pose only.') : t('Saved to the library with its skeleton. The clothes are settled for this pose only.');
    ctx.toast(text, 'success', { key: 'scene-glb', ms: 9000, actions: [{ label: t('Save a file...'), run: () => void saveMedia([media.id]) }] });
  } catch (err) {
    ctx.toast(err instanceof Error ? err.message : t('The character could not be exported.'), 'error', { key: 'scene-glb' });
  } finally {
    exporting = false;
  }
}
