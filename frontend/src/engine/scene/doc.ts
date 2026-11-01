import { ASPECTS, MAX_CAMERAS, SCENE_FORMAT, SKYBOXES, type AspectId, type SceneDoc, type SceneObject, type SkyboxId, type Sun, type Vec3, type ViewPose } from './types';
import { newId, validId } from './ids';
import { lookAtEuler } from './matrix';
import { blankTimeline } from './tl-core';
import { parseTimeline } from './timeline';
import { normaliseColor, normaliseObject, newObject } from './objects';

export const MAX_OBJECTS = 2000;
export const MAX_PROMPT = 4000;
export const SUN_COLOR = '#fff1dc';
export const DEFAULT_SUN_INTENSITY = 2;

const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;
const roundVec = (v: Vec3): Vec3 => [round6(v[0]), round6(v[1]), round6(v[2])];

const CAMERA_POSITION: Vec3 = [0, 1.5, 6];
const VIEW_POSITION: Vec3 = [-4.5, 4, 6];

export const defaultViewPose = (): ViewPose => ({ position: [...VIEW_POSITION], rotation: roundVec(lookAtEuler(VIEW_POSITION, [0, 0.5, 0.6])) });

export const defaultSun = (): Sun => ({ direction: [0.45, 0.8, 0.4], color: SUN_COLOR, intensity: DEFAULT_SUN_INTENSITY });

export function defaultCamera(names: Iterable<string> = []): SceneObject {
  return newObject('camera', {
    name: 'Camera',
    names,
    transform: { position: [...CAMERA_POSITION], rotation: roundVec(lookAtEuler(CAMERA_POSITION, [0, 0, 0])), scale: [1, 1, 1] },
  });
}

export function blankScene(): SceneDoc {
  const camera = defaultCamera();
  return {
    format: SCENE_FORMAT,
    objects: [camera],
    activeCamera: camera.id,
    view: defaultViewPose(),
    aspect: '16:9',
    skybox: 'empty',
    sun: defaultSun(),
    timeline: blankTimeline(),
    prompt: '',
  };
}

export interface ParseResult {
  doc: SceneDoc;
  issues: string[];
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function finiteVec(v: unknown, fallback: Vec3, lo: number, hi: number): Vec3 {
  if (!Array.isArray(v) || v.length !== 3 || !v.every((n) => typeof n === 'number' && Number.isFinite(n))) return [...fallback];
  return [Math.min(hi, Math.max(lo, v[0])), Math.min(hi, Math.max(lo, v[1])), Math.min(hi, Math.max(lo, v[2]))];
}

export function cleanSun(v: unknown): Sun {
  const base = defaultSun();
  if (!isRecord(v)) return base;
  let direction = finiteVec(v.direction, base.direction, -1e3, 1e3);
  if (Math.hypot(direction[0], direction[1], direction[2]) < 1e-6) direction = base.direction;
  const intensity = typeof v.intensity === 'number' && Number.isFinite(v.intensity) ? Math.min(20, Math.max(0, v.intensity)) : base.intensity;
  return { direction, color: normaliseColor(v.color, base.color), intensity };
}

export function cleanView(v: unknown): ViewPose {
  const base = defaultViewPose();
  if (!isRecord(v)) return base;
  return { position: finiteVec(v.position, base.position, -1e6, 1e6), rotation: finiteVec(v.rotation, base.rotation, -1e4, 1e4) };
}

function repairParents(objects: SceneObject[], issues: string[]): void {
  const byId = new Map(objects.map((o) => [o.id, o]));
  for (const o of objects) {
    if (o.parent === null) continue;
    const parent = byId.get(o.parent);
    if (!parent || parent.kind !== 'group' || o.kind === 'camera' || parent.id === o.id) {
      issues.push(`object "${o.name}": parent not usable, moved to the top level`);
      o.parent = null;
    }
  }
  for (const o of objects) {
    let cur = o.parent;
    for (let steps = 0; cur && steps <= objects.length; steps++) {
      if (cur === o.id) {
        issues.push(`object "${o.name}": parent loop broken`);
        o.parent = null;
        break;
      }
      cur = byId.get(cur)?.parent ?? null;
    }
  }
}

export function parseScene(input: unknown): ParseResult {
  try {
    return readScene(input);
  } catch (err) {
    return { doc: blankScene(), issues: [`The scene could not be read (${err instanceof Error ? err.message : 'unknown error'}); a blank scene was started.`] };
  }
}

function readScene(input: unknown): ParseResult {
  const issues: string[] = [];
  let raw: unknown = input;
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input);
    } catch {
      return { doc: blankScene(), issues: ['The scene file is not valid JSON; a blank scene was started.'] };
    }
  }
  if (!isRecord(raw)) return { doc: blankScene(), issues: ['The scene file has no readable content; a blank scene was started.'] };
  if (raw.format !== undefined && raw.format !== SCENE_FORMAT) issues.push(`Unknown scene format ${String(raw.format)}; reading what it can.`);

  const list = Array.isArray(raw.objects) ? raw.objects : [];
  if (list.length > MAX_OBJECTS) issues.push(`Only the first ${MAX_OBJECTS} objects were read.`);
  const objects: SceneObject[] = [];
  const seen = new Set<string>();
  let cameras = 0;
  list.slice(0, MAX_OBJECTS).forEach((item, i) => {
    const o = normaliseObject(item);
    if (!o) {
      issues.push(`Object ${i + 1} was skipped (unreadable).`);
      return;
    }
    if (isRecord(item) && !validId(item.id)) issues.push(`Object "${o.name}" had no usable id; a new one was made.`);
    if (seen.has(o.id)) {
      o.id = newId();
      issues.push(`Object "${o.name}" shared an id with another; a new one was made.`);
    }
    if (o.kind === 'camera') {
      if (cameras >= MAX_CAMERAS) {
        issues.push(`Camera "${o.name}" was skipped (at most ${MAX_CAMERAS} cameras).`);
        return;
      }
      cameras++;
    }
    seen.add(o.id);
    objects.push(o);
  });
  repairParents(objects, issues);
  if (!cameras) {
    objects.unshift(defaultCamera(objects.map((o) => o.name)));
    issues.push('The scene had no camera; one was added.');
  }
  const firstCamera = objects.find((o) => o.kind === 'camera') as SceneObject;
  const active = objects.find((o) => o.id === raw.activeCamera && o.kind === 'camera');

  const aspect: AspectId = ASPECTS.includes(raw.aspect as AspectId) ? (raw.aspect as AspectId) : '16:9';
  const skybox: SkyboxId = SKYBOXES.includes(raw.skybox as SkyboxId) ? (raw.skybox as SkyboxId) : 'empty';
  const timeline = parseTimeline(raw.timeline, new Set(objects.map((o) => o.id)), issues);
  const doc: SceneDoc = {
    format: SCENE_FORMAT,
    objects,
    activeCamera: (active ?? firstCamera).id,
    view: cleanView(raw.view),
    aspect,
    skybox,
    sun: cleanSun(raw.sun),
    timeline,
    prompt: typeof raw.prompt === 'string' ? raw.prompt.slice(0, MAX_PROMPT) : '',
  };
  return { doc, issues };
}

export function sceneToPlain(doc: Readonly<SceneDoc>): SceneDoc {
  const objects: SceneObject[] = [];
  for (const o of doc.objects) {
    const clean = normaliseObject(o);
    if (clean) objects.push(clean);
  }
  const ids = new Set(objects.map((o) => o.id));
  const camera = objects.find((o) => o.id === doc.activeCamera && o.kind === 'camera') ?? objects.find((o) => o.kind === 'camera');
  return {
    format: SCENE_FORMAT,
    objects,
    activeCamera: camera ? camera.id : doc.activeCamera,
    view: cleanView(doc.view),
    aspect: ASPECTS.includes(doc.aspect) ? doc.aspect : '16:9',
    skybox: SKYBOXES.includes(doc.skybox) ? doc.skybox : 'empty',
    sun: cleanSun(doc.sun),
    timeline: parseTimeline(doc.timeline, ids, []),
    prompt: typeof doc.prompt === 'string' ? doc.prompt.slice(0, MAX_PROMPT) : '',
  };
}

export function serializeScene(doc: Readonly<SceneDoc>, pretty = false): string {
  return JSON.stringify(sceneToPlain(doc), null, pretty ? 2 : 0);
}

export function contentSignature(doc: Readonly<SceneDoc>): string {
  const keyed = new Set(doc.timeline.tracks.map((t) => t.objectId));
  return JSON.stringify([
    doc.objects.map((o) => (keyed.has(o.id) ? { ...o, transform: null } : o)),
    doc.activeCamera,
    doc.aspect,
    doc.skybox,
    doc.sun,
    doc.timeline,
    doc.prompt,
  ]);
}
