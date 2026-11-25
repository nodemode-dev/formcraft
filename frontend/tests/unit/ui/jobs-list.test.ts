import { describe, expect, it } from 'vitest';
import { tally } from '@src/ui/jobs-list';
import { makeJob } from '../_support/CF04';

describe('tally', () => {
  it('counts nothing for an empty list', () => {
    expect(tally([])).toEqual({ running: 0, queued: 0, failed: 0, finished: 0, total: 0, value: null });
  });

  it('counts each status, with failures and timeouts as failed and every end state as finished', () => {
    const list = [
      makeJob({ status: 'running', progress: 0.5 }),
      makeJob({ status: 'queued' }),
      makeJob({ status: 'queued' }),
      makeJob({ status: 'succeeded' }),
      makeJob({ status: 'failed' }),
      makeJob({ status: 'timed_out' }),
      makeJob({ status: 'cancelled' }),
    ];
    expect(tally(list)).toEqual({ running: 1, queued: 2, failed: 2, finished: 4, total: 7, value: 0.5 });
  });

  it('averages progress over running jobs with each value clamped', () => {
    const t = tally([makeJob({ status: 'running', progress: 1.8 }), makeJob({ status: 'running', progress: -0.4 }), makeJob({ status: 'running', progress: 0.5 })]);
    expect(t.value).toBeCloseTo(0.5);
  });

  it('has no overall value when any running job has unknown progress', () => {
    expect(tally([makeJob({ status: 'running', progress: 0.5 }), makeJob({ status: 'running', progress: null })]).value).toBeNull();
    expect(tally([makeJob({ status: 'running', progress: Number.NaN })]).value).toBeNull();
  });

  it('ignores progress on jobs that are not running', () => {
    const t = tally([makeJob({ status: 'queued', progress: 0.9 }), makeJob({ status: 'succeeded', progress: 1 })]);
    expect(t.value).toBeNull();
    expect(tally([makeJob({ status: 'running', progress: 0.2 }), makeJob({ status: 'succeeded', progress: 1 })]).value).toBeCloseTo(0.2);
  });
});
