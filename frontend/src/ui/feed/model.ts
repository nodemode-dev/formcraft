import type { Job, Media, MediaKind } from '../../io/api';
import { t } from '../i18n';

export type FeedView = 'grid' | 'list';
export type CardState = 'pending' | 'failed' | 'media';

export const AUDIO_RATIO = 1.25;
export const MAX_SLOTS = 8;
export const FAILED_SHOWN_MS = 24 * 60 * 60 * 1000;
export const SAME_RUN_MS = 3000;

const RATIO_MIN = 0.5;
const RATIO_MAX = 2.5;

type Rec = Record<string, unknown>;

const rec = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {});
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export const clampRatio = (r: number): number => (Number.isFinite(r) && r > 0 ? Math.min(RATIO_MAX, Math.max(RATIO_MIN, r)) : 1);

export function parseRatio(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const m = /^\s*(\d+(?:\.\d+)?)\s*[:/x]\s*(\d+(?:\.\d+)?)\s*$/.exec(value);
  if (!m) return null;
  const w = Number(m[1]);
  const h = Number(m[2]);
  return w > 0 && h > 0 ? clampRatio(w / h) : null;
}

export function fallbackRatio(kind: MediaKind): number {
  if (kind === 'video') return 16 / 9;
  if (kind === 'audio') return AUDIO_RATIO;
  return 1;
}

export function mediaRatio(m: Media): number {
  if (m.kind === 'audio') return AUDIO_RATIO;
  if (m.width && m.height && m.width > 0 && m.height > 0) return clampRatio(m.width / m.height);
  return fallbackRatio(m.kind);
}

export const requestOf = (job: Job): Rec => rec(job.payload.request);
export const optionsOf = (job: Job): Rec => rec(requestOf(job).options);

export function jobPrompt(job: Job): string {
  return str(requestOf(job).prompt) || str(job.payload.prompt);
}

export function jobRatio(job: Job, kind: MediaKind): number {
  if (kind === 'audio') return AUDIO_RATIO;
  return parseRatio(optionsOf(job).aspectRatio) ?? parseRatio(job.payload.aspectRatio) ?? fallbackRatio(kind);
}

export function jobLabel(job: Job): string {
  return str(job.payload.label) || job.title || job.model || '';
}

export function providerName(provider: string | null): string {
  if (provider === 'fal') return 'fal';
  if (provider === 'worldlabs') return 'World Labs';
  return provider ?? '';
}

export function expectedSec(job: Job): number | null {
  const v = job.payload.expectedSec;
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
}

export function jobProgress(job: Job): number | null {
  if (job.status !== 'running') return null;
  const v = job.progress;
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : null;
}

export function queuePosition(job: Job): number | null {
  const v = job.payload.queuePosition;
  return typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null;
}

export function stageOf(job: Job): string {
  const v = job.payload.stage;
  return typeof v === 'string' ? v : '';
}

export function sendingText(job: Job): string {
  const to = providerName(job.provider);
  const attempt = job.payload.sendAttempt;
  const total = job.payload.sendAttempts;
  if (typeof attempt === 'number' && typeof total === 'number' && Number.isInteger(attempt) && Number.isInteger(total) && attempt > 1 && total >= attempt) {
    const text = to ? t('Sending to {provider}, attempt {n} of {total}').replace('{provider}', to) : t('Sending, attempt {n} of {total}');
    return text.replace('{n}', String(attempt)).replace('{total}', String(total));
  }
  return to ? t('Sending to {provider}').replace('{provider}', to) : t('Sending');
}

export function referenceId(job: Job): string | null {
  const media = rec(requestOf(job).media);
  for (const key of ['startFrame', 'referenceImages', 'sourceImage', 'endFrame']) {
    const v = media[key];
    if (typeof v === 'string' && v) return v;
    if (Array.isArray(v) && typeof v[0] === 'string' && v[0]) return v[0];
  }
  return null;
}

export function sameRun(a: Job, b: Job): boolean {
  if (a.kind !== b.kind || a.model !== b.model || a.subscriberId !== b.subscriberId) return false;
  if (jobPrompt(a) !== jobPrompt(b)) return false;
  return Math.abs(Date.parse(a.createdAt) - Date.parse(b.createdAt)) <= SAME_RUN_MS;
}

export function slotCount(job: Job, siblings: readonly Job[]): number {
  const wanted = Math.round(Number(optionsOf(job).count));
  const n = Number.isFinite(wanted) ? Math.min(MAX_SLOTS, Math.max(1, wanted)) : 1;
  if (n === 1) return 1;
  const group = siblings.filter((s) => s.id === job.id || sameRun(s, job)).length;
  return Math.max(1, Math.ceil(n / Math.max(1, group)));
}

const FAILURES: Record<string, string> = {
  auth: 'The provider did not accept your key.',
  provider_not_configured: 'There is no key for this provider yet.',
  billing: 'Your account at the provider is out of credit.',
  invalid_input: 'The provider did not accept one of the inputs.',
  content_policy: 'The provider blocked this under its content policy.',
  rate_limited: 'The provider is busy with too many requests. Try again in a minute.',
  unavailable: 'The provider is not available right now.',
  network: 'The connection to the provider was lost.',
  timeout: 'This took too long and was stopped.',
  interrupted: 'This stopped when formcraft closed.',
  cancelled: 'This was cancelled.',
  provider: 'The provider could not make this.',
};

export function failureLabel(job: Job): string {
  if (job.status === 'timed_out') return t(FAILURES.timeout);
  return t(FAILURES[job.error?.category ?? ''] ?? 'The provider could not make this.');
}

const FETCHABLE = new Set(['network', 'unavailable', 'timeout', 'rate_limited', 'auth', 'provider', 'internal']);

export function canFetch(job: Job): boolean {
  if ((job.status !== 'failed' && job.status !== 'timed_out') || !job.kind.startsWith('gen.')) return false;
  const remote = rec(job.payload.remote);
  return !!remote.requestId && !!remote.handles && !remote.refused && FETCHABLE.has(job.error?.category ?? '');
}

export function needsKey(job: Job): boolean {
  const c = job.error?.category ?? '';
  return c === 'auth' || c === 'provider_not_configured';
}

export function jobCost(job: Job): string {
  const remote = rec(job.payload.remote);
  const usd = rec(remote.cost).usd;
  const of = typeof remote.of === 'number' && remote.of > 0 ? remote.of : 1;
  if (typeof usd !== 'number' || !Number.isFinite(usd)) return '';
  if (usd <= 0) return t('Free');
  const each = usd / of;
  const text = each < 0.01 ? '< $0.01' : `$${each.toFixed(each < 1 ? 3 : 2).replace(/0$/, '')}`;
  return t('about {price}').replace('{price}', text);
}

export function failureMessage(job: Job): string {
  return job.error?.message ?? '';
}

export function span(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return t('{n} s').replace('{n}', String(s));
  const m = Math.floor(s / 60);
  if (m < 60) return t('{m} m {s} s').replace('{m}', String(m)).replace('{s}', String(s % 60).padStart(2, '0'));
  return t('{h} h {m} m').replace('{h}', String(Math.floor(m / 60))).replace('{m}', String(m % 60).padStart(2, '0'));
}

export function usually(sec: number): string {
  const text = sec < 90 ? t('{n} s').replace('{n}', String(Math.round(sec))) : t('{n} min').replace('{n}', String(Math.round(sec / 60)));
  return t('usually about {time}').replace('{time}', text);
}

export function ago(ts: number, now = Date.now()): string {
  if (!ts) return '';
  const s = Math.max(0, (now - ts) / 1000);
  if (s < 45) return t('just now');
  const min = Math.max(1, Math.round(s / 60));
  if (min < 60) return t('{n} min ago').replace('{n}', String(min));
  const h = Math.round(s / 3600);
  if (h < 24) return t('{n} h ago').replace('{n}', String(h));
  const d = Math.round(s / 86400);
  if (d < 7) return t('{n} d ago').replace('{n}', String(d));
  if (d < 35) return t('{n} wk ago').replace('{n}', String(Math.max(1, Math.round(d / 7))));
  if (d < 365) return t('{n} mo ago').replace('{n}', String(Math.max(1, Math.round(d / 30))));
  return t('{n} y ago').replace('{n}', String(Math.max(1, Math.round(d / 365))));
}

export function clockText(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
