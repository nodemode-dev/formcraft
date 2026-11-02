import { models } from '../../../engine/models';
import { ApiError, generate, getMedia, mediaFileUrl, planRequest, type GenerateRequest, type Job, type Media, type WindowModel } from '../../../io/api';
import { importModelFile, patchMediaMeta, type MetaMedia } from '../../../io/api-media-meta';
import { COSTLY_USD } from '../../create/defs';
import { confirmAction } from '../../dialogs';
import { t } from '../../i18n';
import { loadPrefs } from '../../prefs';
import { toast } from '../../toasts';
import { fbxToGlb } from '../../viewers/fbx-convert';
import { needKey } from '../generate/run';
import type { MakeKind } from './types';

export const PAGE_FOR: Record<MakeKind, string> = { object: 'object', character: 'character', world: 'world' };

const uuid = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
};

const reason = (err: unknown, fallback: string): string => (err instanceof ApiError && err.message ? err.message : err instanceof Error && err.message ? err.message : fallback);

export function modelsFor(kind: MakeKind): WindowModel[] {
  const list = models.list(PAGE_FOR[kind]);
  if (kind === 'object') return list.filter((m) => (m.inputs.sourceMesh?.min ?? 0) < 1);
  return list;
}

export function picturesFor(model: WindowModel, picture: string | null): Record<string, string | string[]> {
  if (!picture) return {};
  if (model.inputs.sourceImage && model.inputs.sourceImage.max > 0) return { sourceImage: picture };
  if (model.inputs.referenceImages && model.inputs.referenceImages.max > 0) return { referenceImages: [picture] };
  return {};
}

export function acceptsPicture(model: WindowModel): boolean {
  return Object.keys(picturesFor(model, 'x')).length > 0;
}

export function optionsFor(model: WindowModel, extra: Record<string, unknown>): Record<string, unknown> {
  const wanted: Record<string, unknown> = { ...models.optionDefaults(model) };
  for (const [key, value] of Object.entries(extra)) if (model.options.some((o) => o.key === key)) wanted[key] = value;
  if (model.options.some((o) => o.key === 'textured')) wanted.textured = true;
  return models.reconcile(model, wanted);
}

export function clipPrompt(model: WindowModel, text: string): string {
  const max = model.prompt.maxChars;
  const clean = text.trim();
  return max && clean.length > max ? clean.slice(0, max) : clean;
}

export interface Submitted {
  job: Job;
}

export async function submit(model: WindowModel, page: string, prompt: string, media: Record<string, string | string[]>, options: Record<string, unknown>): Promise<Submitted | null> {
  if (!models.configured(model.provider)) {
    needKey(model);
    return null;
  }
  const req: GenerateRequest = { model: model.id, page, prompt, options, media, strategy: null, subscriberId: 'scene' };
  try {
    const plan = await planRequest(req);
    if (plan.errors.length) {
      toast(plan.errors[0].message, 'error', { key: 'scene-make-plan' });
      return null;
    }
    const usd = plan.cost.usd;
    if (loadPrefs().confirmCostly && usd !== null && usd >= COSTLY_USD) {
      const amount = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(usd);
      const ok = await confirmAction(
        'Confirm a costly run',
        `${t('This run is estimated at about {amount}.').replace('{amount}', amount)} ${plan.cost.basis}. ${t('The final charge is set by the provider. You can turn this check off in Preferences, Generation.')}`,
        'Generate',
      );
      if (!ok) return null;
    }
    const res = await generate({ ...req, clientRequestId: uuid() });
    const job = res.jobs[0];
    if (!job) {
      toast(t('The request could not be sent.'), 'error', { key: 'scene-make-send' });
      return null;
    }
    return { job };
  } catch (err) {
    if (err instanceof ApiError && err.code === 'provider_not_configured') {
      needKey(model, err.message);
      void models.refresh();
      return null;
    }
    toast(reason(err, t('The request could not be sent.')), 'error', { key: 'scene-make-send' });
    return null;
  }
}

const ext = (name: string): string => {
  const at = name.lastIndexOf('.');
  return at > 0 ? name.slice(at + 1).toLowerCase() : '';
};

export async function resultsOf(job: Job): Promise<MetaMedia[]> {
  const out: MetaMedia[] = [];
  for (const id of job.results) {
    try {
      out.push((await getMedia(id)) as MetaMedia);
    } catch {
      continue;
    }
  }
  return out;
}

export async function glbCandidates(list: readonly Media[]): Promise<MetaMedia[]> {
  const models3d = list.filter((m) => m.kind === 'model') as MetaMedia[];
  const glb = models3d.filter((m) => ext(m.name) === 'glb' || ext(m.name) === 'gltf');
  if (glb.length) return glb;
  const fbx = models3d.find((m) => ext(m.name) === 'fbx');
  if (!fbx) return [];
  const blob = await (await fetch(mediaFileUrl(fbx.id))).blob();
  const made = await fbxToGlb(blob);
  const item = await importModelFile(made.glb, fbx.name.replace(/\.[a-z0-9]+$/i, '.glb'), { hidden: false });
  return [await patchMediaMeta(item.id, { meta: { clips: made.clips, rig: made.rig } }).catch(() => item)];
}
