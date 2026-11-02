import { hooks } from '../../../app';
import { models } from '../../../engine/models';
import { ApiError, generate, planRequest, type GenerateRequest, type Job, type Media, type WindowModel } from '../../../io/api';
import { COSTLY_USD, PROVIDER_NAME } from '../../create/defs';
import { confirmAction } from '../../dialogs';
import { t } from '../../i18n';
import { loadPrefs } from '../../prefs';
import { toast } from '../../toasts';
import type { SceneContext } from '../context';
import { importFrame } from './frame';
import { frameMedia } from './frame-models';

export interface Snapshot {
  modelId: string;
  prompt: string;
  options: Record<string, unknown>;
  refs: Record<string, string | string[]>;
}

export interface Outcome {
  jobs: Job[];
  frame?: Media;
}

function uuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

export function baseRequest(model: WindowModel, snap: Snapshot): GenerateRequest {
  return {
    model: model.id,
    page: 'image',
    prompt: snap.prompt,
    options: snap.options,
    media: snap.refs,
    strategy: null,
    subscriberId: 'scene',
  };
}

export function needKey(model: WindowModel, message?: string): void {
  const name = PROVIDER_NAME[model.provider];
  toast(message ?? t('Add your {provider} key to generate with {model}.').replace('{provider}', name).replace('{model}', model.label), 'warning', {
    key: 'scene-gen-key',
    actions: [{ label: t('Open Preferences'), run: () => hooks.openPreferences?.('connections') }],
  });
}

const reason = (err: unknown, fallback: string): string => (err instanceof ApiError && err.message ? err.message : err instanceof Error && err.message ? err.message : fallback);

export async function submitFrame(ctx: SceneContext, model: WindowModel, snap: Snapshot): Promise<Outcome | null> {
  if (!models.configured(model.provider)) {
    needKey(model);
    return null;
  }
  let frame: Media;
  try {
    frame = await importFrame(ctx, true);
  } catch (err) {
    toast(reason(err, t('The scene frame could not be captured.')), 'error', { key: 'scene-gen-frame' });
    return null;
  }
  const out = await sendPlanned(model, { ...baseRequest(model, snap), media: frameMedia(model, frame.id, snap.refs) });
  return out ? { ...out, frame } : null;
}

export async function sendPlanned(model: WindowModel, req: GenerateRequest): Promise<Outcome | null> {
  try {
    const plan = await planRequest(req);
    if (plan.errors.length) {
      toast(plan.errors[0].message, 'error', { key: 'scene-gen-plan' });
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
    const extra = res.warnings.filter((w) => !plan.warnings.includes(w));
    if (extra.length) toast(extra.join(' '), 'info', { key: 'scene-gen-warn' });
    return { jobs: res.jobs };
  } catch (err) {
    if (err instanceof ApiError && err.code === 'provider_not_configured') {
      needKey(model, err.message);
      void models.refresh();
      return null;
    }
    toast(reason(err, t('The request could not be sent.')), 'error', { key: 'scene-gen-send' });
    return null;
  }
}
