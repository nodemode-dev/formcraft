import { models } from '../../../engine/models';
import type { AspectId } from '../../../engine/scene/types';
import type { InputLimit, ModelInputs, WindowModel } from '../../../io/api';

export type FrameSlot = 'sourceImage' | 'referenceImages';

const roomFor = (limit: InputLimit | undefined): boolean => !!limit && (limit.max === undefined || limit.max === null || limit.max >= 1);

export function frameSlot(model: WindowModel): FrameSlot | null {
  const slot: FrameSlot | null = roomFor(model.inputs.sourceImage) ? 'sourceImage' : roomFor(model.inputs.referenceImages) ? 'referenceImages' : null;
  if (!slot) return null;
  for (const [name, limit] of Object.entries(model.inputs)) {
    if (name === slot || !limit) continue;
    if ((limit.min ?? 0) >= 1 && !limit.requiredWithout) return null;
  }
  return slot;
}

export const frameModels = (): WindowModel[] => models.list('image').filter((m) => frameSlot(m) !== null);

export function chooseModel(wanted: string): WindowModel | null {
  const list = frameModels();
  const hit = wanted ? list.find((m) => m.id === wanted) : undefined;
  if (hit) return hit;
  const preferred = models.defaultFor('image');
  const pre = preferred ? list.find((m) => m.id === preferred) : undefined;
  return pre ?? list.find((m) => m.available) ?? list[0] ?? null;
}

export function deckLimits(model: WindowModel): ModelInputs {
  const rest: ModelInputs = { ...model.inputs };
  delete rest.sourceImage;
  const refs = rest.referenceImages;
  if (!refs || frameSlot(model) === 'sourceImage') return rest;
  delete rest.referenceImages;
  if (refs.max === undefined || refs.max === null) return { ...rest, referenceImages: { ...refs, min: 0 } };
  const left = refs.max - 1;
  if (left < 1) return rest;
  return { ...rest, referenceImages: { ...refs, min: Math.max(0, (refs.min ?? 0) - 1), max: left } };
}

function ratioOf(text: string): number | null {
  const m = /^\s*(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)\s*$/.exec(text);
  if (!m) return null;
  const w = Number(m[1]);
  const h = Number(m[2]);
  return w > 0 && h > 0 ? w / h : null;
}

export function fitAspect(model: WindowModel, aspect: AspectId): string | null {
  const option = model.options.find((o) => o.key === 'aspectRatio' && o.type === 'enum');
  const values = (option?.values ?? []).filter((v): v is string => typeof v === 'string');
  if (!values.length) return null;
  if (values.includes(aspect)) return aspect;
  const want = ratioOf(aspect) ?? 1;
  let best: string | null = null;
  let gap = Infinity;
  for (const v of values) {
    const r = ratioOf(v);
    if (r === null) continue;
    const g = Math.abs(Math.log(r / want));
    if (g < gap) {
      gap = g;
      best = v;
    }
  }
  return best;
}

export function frameMedia(model: WindowModel, frameId: string, refs: Record<string, string | string[]>): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = { ...refs };
  delete out.sourceImage;
  if (frameSlot(model) === 'sourceImage') {
    out.sourceImage = frameId;
    return out;
  }
  const raw = refs.referenceImages;
  const more = Array.isArray(raw) ? raw : raw ? [raw] : [];
  out.referenceImages = [frameId, ...more];
  return out;
}

export function frameCounts(model: WindowModel, refs: Record<string, string | string[]>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(refs)) out[k] = Array.isArray(v) ? v.length : v ? 1 : 0;
  if (frameSlot(model) === 'sourceImage') out.sourceImage = 1;
  else out.referenceImages = (out.referenceImages ?? 0) + 1;
  return out;
}
