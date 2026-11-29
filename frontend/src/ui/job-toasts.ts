import { commands } from '../engine/commands';
import { jobs } from '../engine/jobs';
import { onJobCreateFailed, type Job } from '../io/api';
import { t } from './i18n';
import { revealAction, savedFolder } from './output-files';
import { outputActions } from './projects/outputs';
import { toast } from './toasts';

const FRESH_MS = 10000;
const QUEUED_MS = 4000;
const FAILED_MS = 12000;

const WORK: Record<string, string> = {
  import: 'Import',
  wait: 'Wait',
  download: 'Download',
  'download-batch': 'Download',
  image: 'Image generation',
  video: 'Video generation',
  audio: 'Audio generation',
  object: '3D model generation',
  world: 'World generation',
  'gen.image': 'Image generation',
  'gen.video': 'Video generation',
  'gen.audio': 'Audio generation',
  'gen.mesh': '3D model generation',
  'gen.splat': 'World generation',
};

export const jobToastKey = (id: string): string => `job:${id}`;

export function workName(kind: string): string {
  const known = WORK[kind];
  if (known) return t(known);
  const plain = kind.replace(/[_-]+/g, ' ').trim();
  return t(plain ? plain.charAt(0).toUpperCase() + plain.slice(1) : 'Job');
}

function distinct(job: Job, work: string): string {
  const title = (job.title || '').trim();
  if (!title) return '';
  const low = title.toLowerCase();
  return low.startsWith(work.toLowerCase()) || low.startsWith(job.kind.toLowerCase()) ? '' : title;
}

function queued(job: Job): void {
  const name = (job.title || '').trim() || workName(job.kind);
  toast(t('Queued: {name}').replace('{name}', name), 'info', {
    key: jobToastKey(job.id),
    ms: QUEUED_MS,
    actions: [{ label: t('Jobs'), run: () => void commands.run('jobs-toggle') }],
  });
}

function succeeded(job: Job): void {
  const work = workName(job.kind);
  const extra = distinct(job, work);
  const text = extra ? t('{work} finished: {title}').replace('{work}', work).replace('{title}', extra) : t('{work} finished.').replace('{work}', work);
  const ids = job.results ?? [];
  toast(ids.length ? `${text} ${t('It is in the library.')}` : text, 'success', { key: jobToastKey(job.id), actions: outputActions(ids, revealAction(savedFolder(job))) });
}

function failed(job: Job): void {
  const work = workName(job.kind);
  const reason = (job.error?.message || '').trim();
  const text = reason
    ? `${work}: ${reason}`
    : t(job.status === 'timed_out' ? '{work} timed out.' : '{work} failed.').replace('{work}', work);
  toast(text, 'error', { key: jobToastKey(job.id), ms: FAILED_MS });
}

let wired = false;

export function wireJobToasts(): void {
  if (wired) return;
  wired = true;
  const seen = new Map<string, Job['status']>();

  jobs.on('change', (job) => {
    const before = seen.get(job.id);
    seen.set(job.id, job.status);
    if (before === job.status || job.dismissed) return;
    if (jobs.syncing) return;
    if (before === undefined && Date.now() - (Date.parse(job.createdAt) || 0) > FRESH_MS) return;
    if (job.status === 'queued') queued(job);
    else if (job.status === 'succeeded') succeeded(job);
    else if (job.status === 'failed' || job.status === 'timed_out') failed(job);
  });

  onJobCreateFailed((err, req) => {
    const title = (req.title || '').trim();
    const lead = title ? t('Could not queue {name}.').replace('{name}', title) : t('Could not queue the job.');
    toast(`${lead} ${err.message}`, 'error', { key: `job-create-failed:${title || req.kind}`, ms: FAILED_MS });
  });
}
