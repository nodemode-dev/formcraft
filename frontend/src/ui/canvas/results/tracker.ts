import { isActive, jobs } from '../../../engine/jobs';
import { ApiError, getJob, type Job } from '../../../io/api';
import { failureLabel, failureMessage } from '../../feed/model';
import { t } from '../../i18n';
import type { CanvasContext } from '../context';

export function settleJob(ctx: CanvasContext, job: Job): boolean {
  const bundle = ctx.store.bundleByJob(job.id);
  if (!bundle || bundle.status !== 'pending' || isActive(job)) return false;
  if (job.status === 'succeeded') {
    if (job.results.length === 0) ctx.store.failBundle(job.id, t('The model returned no picture.'));
    else ctx.store.resolveBundle(job.id, job.results);
    return true;
  }
  const text = failureMessage(job);
  const label = failureLabel(job);
  ctx.store.failBundle(job.id, text ? `${label}. ${text}` : label);
  return true;
}

export function bindResults(ctx: CanvasContext): void {
  const sweep = (): void => {
    for (const b of ctx.store.pending.slice()) {
      const job = jobs.get(b.jobId);
      if (job) settleJob(ctx, job);
    }
  };
  jobs.on('change', (job) => {
    settleJob(ctx, job);
  });
  const reconcile = async (): Promise<void> => {
    sweep();
    const asked = new Set<string>();
    const alive = new Set<string>();
    await Promise.all(
      ctx.store.pending
        .filter((b) => !jobs.get(b.jobId))
        .map(async ({ jobId }) => {
          asked.add(jobId);
          try {
            const job = await getJob(jobId);
            if (isActive(job)) alive.add(jobId);
            else settleJob(ctx, job);
          } catch (err) {
            if (!(err instanceof ApiError && err.status === 404)) alive.add(jobId);
          }
        }),
    );
    ctx.store.reconcilePending((id) => {
      const job = jobs.get(id);
      if (job) return isActive(job);
      return alive.has(id) || !asked.has(id);
    });
  };
  jobs.on('sync', () => void reconcile());
  ctx.store.on('reset', () => {
    sweep();
    if (!jobs.syncing) void jobs.resync();
  });
  sweep();
}
