import { boneKey } from '../../../engine/scene/bones';
import type { ClipSource } from '../../../engine/scene/types';
import { mediaFileUrl } from '../../../io/api';
import type { KitApi } from '../contract';

export interface ClipInfo {
  keys: ReadonlySet<string> | null;
  seconds: number;
  loop: boolean;
}

interface GlbClip {
  name: string;
  seconds: number;
  nodes: string[];
}

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const MAX_JSON = 48 * 1024 * 1024;

const infos = new Map<string, Promise<ClipInfo>>();
const files = new Map<string, Promise<GlbClip[]>>();

export function sourceKey(source: ClipSource): string {
  if ('kit' in source) return `kit:${source.kit}`;
  if ('$media' in source) return `media:${source.$media}:${source.clip ?? 0}`;
  return `embedded:${source.embedded}`;
}

function join(chunks: readonly Uint8Array[], total: number): Uint8Array {
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

async function readJson(url: string): Promise<Record<string, unknown>> {
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error('The file could not be read.');
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let have = 0;
  let need = Infinity;
  let glb = false;
  let decided = false;
  for (;;) {
    const part = await reader.read();
    if (part.value) {
      chunks.push(part.value);
      have += part.value.length;
    }
    if (!decided && have >= 20) {
      const head = new DataView(join(chunks, have).buffer);
      decided = true;
      if (head.getUint32(0, true) === GLB_MAGIC) {
        if (head.getUint32(16, true) !== JSON_CHUNK) throw new Error('The file has no animation data.');
        glb = true;
        need = 20 + head.getUint32(12, true);
        if (need > MAX_JSON) throw new Error('The file is too large to read.');
      }
    }
    if (part.done || have >= need) break;
  }
  if (have >= need) void reader.cancel().catch(() => undefined);
  const bytes = join(chunks, have);
  const text = new TextDecoder().decode(glb ? bytes.subarray(20, need) : bytes);
  const parsed: unknown = JSON.parse(text);
  if (typeof parsed !== 'object' || parsed === null) throw new Error('The file has no animation data.');
  return parsed as Record<string, unknown>;
}

function summarise(json: Record<string, unknown>): GlbClip[] {
  const nodes = (Array.isArray(json.nodes) ? json.nodes : []) as Array<{ name?: unknown }>;
  const accessors = (Array.isArray(json.accessors) ? json.accessors : []) as Array<{ max?: unknown }>;
  const list = (Array.isArray(json.animations) ? json.animations : []) as Array<{
    name?: unknown;
    channels?: Array<{ target?: { node?: number; path?: string } }>;
    samplers?: Array<{ input?: number }>;
  }>;
  return list.map((a, i) => {
    const names = new Set<string>();
    for (const ch of a.channels ?? []) {
      const node = typeof ch.target?.node === 'number' ? nodes[ch.target.node] : undefined;
      if (node && typeof node.name === 'string' && ch.target?.path !== 'weights') names.add(node.name);
    }
    let seconds = 0;
    for (const s of a.samplers ?? []) {
      const max = typeof s.input === 'number' ? accessors[s.input]?.max : undefined;
      if (Array.isArray(max) && typeof max[0] === 'number' && max[0] > seconds) seconds = max[0];
    }
    return { name: typeof a.name === 'string' && a.name ? a.name : `Clip ${i + 1}`, seconds, nodes: [...names] };
  });
}

function fileClips(mediaId: string): Promise<GlbClip[]> {
  let p = files.get(mediaId);
  if (!p) {
    p = readJson(mediaFileUrl(mediaId)).then(summarise);
    files.set(mediaId, p);
    p.catch(() => files.delete(mediaId));
  }
  return p;
}

async function load(kit: KitApi, source: ClipSource): Promise<ClipInfo> {
  if ('kit' in source) {
    const clip = await kit.clip(source.kit);
    const keys = new Set<string>();
    for (const track of clip.tracks) keys.add(boneKey(track.name.slice(0, track.name.lastIndexOf('.'))));
    return { keys, seconds: clip.duration, loop: clip.userData?.loop !== false };
  }
  if ('$media' in source) {
    const clips = await fileClips(source.$media);
    const clip = clips[source.clip ?? 0];
    if (!clip) throw new Error('That animation is not in the file.');
    return { keys: new Set(clip.nodes.map(boneKey)), seconds: clip.seconds, loop: true };
  }
  return { keys: null, seconds: 0, loop: true };
}

export function inspectClip(kit: KitApi, source: ClipSource): Promise<ClipInfo> {
  const key = sourceKey(source);
  let p = infos.get(key);
  if (!p) {
    p = load(kit, source);
    infos.set(key, p);
    p.catch(() => infos.delete(key));
  }
  return p;
}
