import { isActive, jobs } from '../../../engine/jobs';
import type { Job } from '../../../io/api';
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
  jobs.on('sync', () => {
    sweep();
    ctx.store.reconcilePending((id) => {
      const job = jobs.get(id);
      return !!job && isActive(job);
    });
  });
  ctx.store.on('reset', () => {
    sweep();
    if (!jobs.syncing) void jobs.resync();
  });
  sweep();
}
