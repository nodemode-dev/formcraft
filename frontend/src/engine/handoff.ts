import type { GenerateRequest, Media, WindowModel } from '../io/api';
import { acceptsInput, models } from './models';
import { isCreatePage, promptStore, type CreatePageId, type InputMode, type MediaValue, type PageState } from './prompt-store';
import { studios } from './studios';

const HANDOFF = 'handoff';

function go(page: CreatePageId, patch: Partial<PageState>): void {
  promptStore.patch(page, patch, HANDOFF);
  studios.activate(page);
}

export const toImage = (patch: Partial<PageState> = {}): void => go('image', patch);
export const toVideo = (patch: Partial<PageState> = {}): void => go('video', patch);
export const toAudio = (patch: Partial<PageState> = {}): void => go('audio', patch);

export function modeOf(media: MediaValue): InputMode {
  return ['referenceImages', 'referenceVideos', 'referenceAudios'].some((k) => k in media) ? 'reference' : 'keyframe';
}

function cleanMedia(raw: unknown): MediaValue {
  const out: MediaValue = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string' && v) out[k] = v;
    else if (Array.isArray(v)) {
      const ids = v.filter((x): x is string => typeof x === 'string' && x !== '');
      if (ids.length) out[k] = ids;
    }
  }
  return out;
}

export interface RecreateResult { page: CreatePageId; modelFound: boolean }

export function recreate(request: Partial<GenerateRequest>, fallback: CreatePageId): RecreateResult {
  const page = isCreatePage(request.page) ? request.page : fallback;
  const media = cleanMedia(request.media);
  const wanted = typeof request.model === 'string' ? models.get(request.model) : undefined;
  const found = !!wanted && wanted.pages.includes(page);
  const patch: Partial<PageState> = {
    text: typeof request.prompt === 'string' ? request.prompt : '',
    options: request.options && typeof request.options === 'object' ? { ...request.options } : {},
    media,
    mode: modeOf(media),
  };
  if (found && wanted) patch.modelId = wanted.id;
  go(page, patch);
  return { page, modelFound: found || typeof request.model !== 'string' };
}

function videoModelForFrame(): string | undefined {
  const current = promptStore.get('video').modelId || models.selected('video')?.id || '';
  const have = current ? models.get(current) : undefined;
  if (have && acceptsInput(have, 'startFrame')) return have.id;
  const preferred = models.defaultFor('video');
  const fallback = preferred ? models.get(preferred) : undefined;
  if (fallback && fallback.available && acceptsInput(fallback, 'startFrame')) return fallback.id;
  const list = models.list('video').filter((m) => acceptsInput(m, 'startFrame'));
  return (list.find((m) => m.available) ?? list[0])?.id;
}

export function makeVideo(imageId: string): void {
  const patch: Partial<PageState> = { media: { startFrame: imageId }, mode: 'keyframe' };
  const id = videoModelForFrame();
  if (id) patch.modelId = id;
  go('video', patch);
}

type Intake = (media: Media) => boolean;

const intakes = new Map<string, Intake>();

export function registerIntake(tool: string, take: Intake): void {
  intakes.set(tool, take);
}

export function toRemoveBackground(media: Media): boolean {
  const take = intakes.get('remove-background');
  if (!take || !take(media)) return false;
  studios.activate('remove-background');
  return true;
}

function takesImage(model: WindowModel): boolean {
  return (acceptsInput(model, 'sourceImage') || acceptsInput(model, 'referenceImages')) && (model.inputs.sourceMesh?.min ?? 0) < 1;
}

function solidModelForImage(page: 'object' | 'world'): WindowModel | undefined {
  const current = promptStore.get(page).modelId || models.selected(page)?.id || '';
  const have = current ? models.get(current) : undefined;
  if (have && takesImage(have)) return have;
  const preferred = models.defaultFor(page);
  const fallback = preferred ? models.get(preferred) : undefined;
  if (fallback && fallback.available && takesImage(fallback)) return fallback;
  const list = models.list(page).filter(takesImage);
  return list.find((m) => m.available) ?? list[0];
}

function toSolid(page: 'object' | 'world', imageId: string): void {
  const model = solidModelForImage(page);
  const key = model && acceptsInput(model, 'sourceImage') ? 'sourceImage' : 'referenceImages';
  const patch: Partial<PageState> = { media: { [key]: imageId } };
  if (model) patch.modelId = model.id;
  go(page, patch);
}

export const makeObject = (imageId: string): void => toSolid('object', imageId);
export const makeWorld = (imageId: string): void => toSolid('world', imageId);
