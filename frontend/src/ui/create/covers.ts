import { getMedia, listMedia, type Job, type Media, type MediaKind } from '../../io/api';
import { ensureCover } from '../viewers/cover';

const SWEEP_LIMIT = 40;
const FRESH_MS = 120000;

const wants = (m: Media): boolean => (m.kind === 'model' || m.kind === 'splat') && m.source === 'generated' && !m.coverId;

export function queueCover(m: Media): void {
  if (wants(m)) void ensureCover(m);
}

export async function sweepCovers(kind: MediaKind): Promise<void> {
  try {
    const page = await listMedia({ kind, source: 'generated', offset: 0, limit: SWEEP_LIMIT });
    for (const m of page.items) queueCover(m);
  } catch {
    return;
  }
}

export async function coverJob(job: Job): Promise<void> {
  const done = Date.parse(job.finishedAt ?? job.updatedAt) || 0;
  if (job.status !== 'succeeded' || Date.now() - done > FRESH_MS) return;
  for (const id of job.results) {
    try {
      queueCover(await getMedia(id));
    } catch {
      continue;
    }
  }
}
