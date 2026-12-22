import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import type { ClipSource } from '../../../engine/scene/types';
import { mediaFileUrl } from '../../../io/api';
import { download } from '../../viewers/download';
import type { KitApi, SkinnedInfo } from '../contract';
import { normaliseBone } from '../objects/bones';
import { kitClipFor } from '../rig/retarget';

const MAX_LIBRARY = 24;
const library = new Map<string, Promise<THREE.AnimationClip[]>>();

async function fetchLibrary(mediaId: string): Promise<THREE.AnimationClip[]> {
  const url = mediaFileUrl(mediaId);
  const bytes = await download(url, () => undefined, new AbortController().signal);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await loader.parseAsync(bytes.buffer as ArrayBuffer, THREE.LoaderUtils.extractUrlBase(url));
  const clips = gltf.animations ?? [];
  const about = (gltf.parser.json as { extras?: Record<string, unknown> }).extras;
  const hips = about?.form3d_game_skeleton ? gltf.scene.getObjectByName('Hips') : undefined;
  if (hips) for (const clip of clips) clip.userData = { ...clip.userData, hipsRest: hips.position.length() };
  return clips;
}

export function libraryClips(mediaId: string): Promise<THREE.AnimationClip[]> {
  const have = library.get(mediaId);
  if (have) return have;
  if (library.size >= MAX_LIBRARY) library.delete(library.keys().next().value as string);
  const job = fetchLibrary(mediaId).catch((err: unknown) => {
    library.delete(mediaId);
    throw err;
  });
  library.set(mediaId, job);
  return job;
}

export interface RawClip {
  clip: THREE.AnimationClip;
  foreign: boolean;
  loop: boolean | null;
}

export async function rawClip(kit: KitApi, source: ClipSource, info: SkinnedInfo | null): Promise<RawClip | null> {
  if ('kit' in source) {
    const made = await kit.clip(source.kit);
    const clip = (info?.rig ? kitClipFor(made, info) : null) ?? made;
    const flag = (clip.userData as { loop?: unknown }).loop;
    return { clip, foreign: false, loop: typeof flag === 'boolean' ? flag : null };
  }
  if ('embedded' in source) {
    const clip = info?.clips[source.embedded];
    return clip ? { clip, foreign: false, loop: null } : null;
  }
  const list = await libraryClips(source.$media);
  const clip = list[source.clip ?? 0];
  return clip ? { clip, foreign: true, loop: null } : null;
}

interface Targets {
  exact: Set<string>;
  byKey: Map<string, string>;
  hips: string | null;
}

function targetsOf(info: SkinnedInfo): Targets {
  const exact = new Set<string>();
  const byKey = new Map<string, string>();
  let hips: string | null = info.rig?.bones.get('Hips')?.name ?? null;
  info.root.traverse((node) => {
    if (node === info.root || !node.name) return;
    exact.add(node.name);
    const key = normaliseBone(node.name);
    if (!byKey.has(key)) byKey.set(key, node.name);
  });
  for (const bone of info.bones) {
    const key = normaliseBone(bone.name);
    if (!hips && (key === 'hips' || key === 'pelvis')) hips = bone.name;
  }
  return { exact, byKey, hips };
}

function nodeOf(trackName: string): { node: string; rest: string } | null {
  try {
    const parsed = THREE.PropertyBinding.parseTrackName(trackName);
    const node = parsed.nodeName;
    if (!node || !trackName.startsWith(`${node}.`)) return null;
    return { node, rest: trackName.slice(node.length) };
  } catch {
    return null;
  }
}

export function prepareClip(raw: THREE.AnimationClip, info: SkinnedInfo, foreign: boolean, hipsRest: THREE.Vector3 | null): THREE.AnimationClip {
  const clip = raw.clone();
  const targets = targetsOf(info);
  const kept: THREE.KeyframeTrack[] = [];
  const from = (raw.userData as { hipsRest?: unknown } | undefined)?.hipsRest;
  const hipsFrom = typeof from === 'number' && from > 1e-6 ? from : null;
  const same = hipsFrom !== null && raw.tracks.every((track) => targets.exact.has(nodeOf(track.name)?.node ?? ''));
  for (const track of clip.tracks) {
    const split = nodeOf(track.name);
    if (!split) continue;
    const target = targets.exact.has(split.node) ? split.node : targets.byKey.get(normaliseBone(split.node));
    if (!target) continue;
    const property = split.rest.slice(1);
    const isHips = target === targets.hips;
    if (foreign && !same && property !== 'quaternion' && !(isHips && property === 'position')) continue;
    if (foreign && isHips && property === 'position' && hipsRest) {
      const v = track.values;
      const first = hipsFrom ?? Math.hypot(v[0] ?? 0, v[1] ?? 0, v[2] ?? 0);
      const ratio = first > 1e-6 ? hipsRest.length() / first : 1;
      if (Number.isFinite(ratio) && ratio > 1e-3 && ratio < 1e3 && Math.abs(ratio - 1) > 1e-6) for (let i = 0; i < v.length; i++) v[i] *= ratio;
    }
    if (target !== split.node) track.name = `${target}${split.rest}`;
    kept.push(track);
  }
  clip.tracks = kept;
  clip.resetDuration();
  clip.duration = Math.max(raw.duration, clip.duration);
  return clip;
}
