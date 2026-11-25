import { describe, expect, it } from 'vitest';
import {
  AUDIO_RATIO,
  MAX_SLOTS,
  ago,
  clampRatio,
  clockText,
  expectedSec,
  failureLabel,
  failureMessage,
  jobLabel,
  jobProgress,
  jobPrompt,
  jobRatio,
  mediaRatio,
  parseRatio,
  providerName,
  queuePosition,
  referenceId,
  sameRun,
  sendingText,
  slotCount,
  span,
  stageOf,
  usually,
} from '@src/ui/feed/model';
import { makeJob, makeMedia } from '../../_support/CF04';

describe('ratios', () => {
  it('clamps ratios into the shown range and falls back to square for bad numbers', () => {
    expect(clampRatio(0.1)).toBe(0.5);
    expect(clampRatio(10)).toBe(2.5);
    expect(clampRatio(1.5)).toBe(1.5);
    expect(clampRatio(0)).toBe(1);
    expect(clampRatio(-2)).toBe(1);
    expect(clampRatio(Number.NaN)).toBe(1);
    expect(clampRatio(Number.POSITIVE_INFINITY)).toBe(1);
  });

  it('parses colon, slash and x separated aspect ratios with spaces and decimals', () => {
    expect(parseRatio('16:9')).toBeCloseTo(16 / 9);
    expect(parseRatio(' 4 / 3 ')).toBeCloseTo(4 / 3);
    expect(parseRatio('2.35x1')).toBe(2.35);
    expect(parseRatio('1:10')).toBe(0.5);
  });

  it('refuses malformed, zero and non string ratios', () => {
    expect(parseRatio('0:9')).toBeNull();
    expect(parseRatio('16:0')).toBeNull();
    expect(parseRatio('16-9')).toBeNull();
    expect(parseRatio('-1:2')).toBeNull();
    expect(parseRatio('wide')).toBeNull();
    expect(parseRatio('')).toBeNull();
    expect(parseRatio(1.5)).toBeNull();
    expect(parseRatio(null)).toBeNull();
  });

  it('uses the media size when known and the kind fallback otherwise', () => {
    expect(mediaRatio(makeMedia({ width: 200, height: 100 }))).toBe(2);
    expect(mediaRatio(makeMedia({ width: 5000, height: 100 }))).toBe(2.5);
    expect(mediaRatio(makeMedia({ kind: 'video', width: 0, height: 100 }))).toBeCloseTo(16 / 9);
    expect(mediaRatio(makeMedia({ kind: 'image' }))).toBe(1);
    expect(mediaRatio(makeMedia({ kind: 'audio', width: 100, height: 400 }))).toBe(AUDIO_RATIO);
  });

  it('reads the job ratio from the request options before the payload', () => {
    const job = makeJob({ payload: { aspectRatio: '1:1', request: { options: { aspectRatio: '2:1' } } } });
    expect(jobRatio(job, 'image')).toBe(2);
    expect(jobRatio(makeJob({ payload: { aspectRatio: '3:2' } }), 'image')).toBe(1.5);
    expect(jobRatio(makeJob({ payload: { aspectRatio: 'junk' } }), 'video')).toBeCloseTo(16 / 9);
    expect(jobRatio(job, 'audio')).toBe(AUDIO_RATIO);
  });
});

describe('job fields', () => {
  it('prefers the request prompt and falls back to the payload prompt', () => {
    expect(jobPrompt(makeJob({ payload: { prompt: 'outer', request: { prompt: 'inner' } } }))).toBe('inner');
    expect(jobPrompt(makeJob({ payload: { prompt: 'outer', request: { prompt: '' } } }))).toBe('outer');
    expect(jobPrompt(makeJob({ payload: { prompt: 5, request: [] } }))).toBe('');
  });

  it('labels a job by payload label, then title, then model', () => {
    expect(jobLabel(makeJob({ payload: { label: 'L' }, title: 'T', model: 'M' }))).toBe('L');
    expect(jobLabel(makeJob({ title: 'T', model: 'M' }))).toBe('T');
    expect(jobLabel(makeJob({ model: 'M' }))).toBe('M');
    expect(jobLabel(makeJob())).toBe('');
  });

  it('names known providers and passes others through', () => {
    expect(providerName('worldlabs')).toBe('World Labs');
    expect(providerName('fal')).toBe('fal');
    expect(providerName('other')).toBe('other');
    expect(providerName(null)).toBe('');
  });

  it('accepts only positive finite expected seconds', () => {
    expect(expectedSec(makeJob({ payload: { expectedSec: 30 } }))).toBe(30);
    expect(expectedSec(makeJob({ payload: { expectedSec: 0 } }))).toBeNull();
    expect(expectedSec(makeJob({ payload: { expectedSec: -3 } }))).toBeNull();
    expect(expectedSec(makeJob({ payload: { expectedSec: '30' } }))).toBeNull();
    expect(expectedSec(makeJob({ payload: { expectedSec: Number.POSITIVE_INFINITY } }))).toBeNull();
  });

  it('reports clamped progress only while running', () => {
    expect(jobProgress(makeJob({ status: 'running', progress: 0.4 }))).toBe(0.4);
    expect(jobProgress(makeJob({ status: 'running', progress: 1.7 }))).toBe(1);
    expect(jobProgress(makeJob({ status: 'running', progress: -1 }))).toBe(0);
    expect(jobProgress(makeJob({ status: 'running', progress: null }))).toBeNull();
    expect(jobProgress(makeJob({ status: 'queued', progress: 0.4 }))).toBeNull();
  });

  it('accepts only whole non negative queue positions', () => {
    expect(queuePosition(makeJob({ payload: { queuePosition: 0 } }))).toBe(0);
    expect(queuePosition(makeJob({ payload: { queuePosition: 3 } }))).toBe(3);
    expect(queuePosition(makeJob({ payload: { queuePosition: 1.5 } }))).toBeNull();
    expect(queuePosition(makeJob({ payload: { queuePosition: -1 } }))).toBeNull();
    expect(stageOf(makeJob({ payload: { stage: 'upload' } }))).toBe('upload');
    expect(stageOf(makeJob({ payload: { stage: 4 } }))).toBe('');
  });

  it('finds the first reference media id in priority order', () => {
    const media = { endFrame: 'end', sourceImage: 'src', referenceImages: ['r1', 'r2'] };
    expect(referenceId(makeJob({ payload: { request: { media } } }))).toBe('r1');
    expect(referenceId(makeJob({ payload: { request: { media: { startFrame: 'start', ...media } } } }))).toBe('start');
    expect(referenceId(makeJob({ payload: { request: { media: { referenceImages: [], endFrame: 'end' } } } }))).toBe('end');
    expect(referenceId(makeJob({ payload: { request: { media: { startFrame: '' } } } }))).toBeNull();
    expect(referenceId(makeJob())).toBeNull();
  });
});

describe('sending text', () => {
  it('names the provider and shows the attempt only after the first', () => {
    const first = sendingText(makeJob({ provider: 'fal', payload: { sendAttempt: 1, sendAttempts: 3 } }));
    expect(first).toContain('fal');
    expect(first).not.toContain('3');
    const retry = sendingText(makeJob({ provider: 'worldlabs', payload: { sendAttempt: 2, sendAttempts: 3 } }));
    expect(retry).toContain('World Labs');
    expect(retry).toContain('2');
    expect(retry).toContain('3');
    expect(retry).not.toMatch(/[{}]/);
  });

  it('ignores an attempt larger than the total and fills in the text without a provider', () => {
    const over = sendingText(makeJob({ payload: { sendAttempt: 4, sendAttempts: 3 } }));
    expect(over).not.toMatch(/\d/);
    const anon = sendingText(makeJob({ payload: { sendAttempt: 2, sendAttempts: 5 } }));
    expect(anon).toContain('2');
    expect(anon).toContain('5');
    expect(anon).not.toMatch(/[{}]/);
  });
});

describe('runs and slots', () => {
  const base = { kind: 'image', model: 'm', subscriberId: 's', payload: { prompt: 'cat', request: { options: { count: 4 } } } };

  it('treats jobs within three seconds with the same kind, model, owner and prompt as one run', () => {
    const a = makeJob({ ...base, id: 'a', createdAt: '2025-01-01T00:00:00.000Z' });
    expect(sameRun(a, makeJob({ ...base, id: 'b', createdAt: '2025-01-01T00:00:03.000Z' }))).toBe(true);
    expect(sameRun(a, makeJob({ ...base, id: 'b', createdAt: '2025-01-01T00:00:03.001Z' }))).toBe(false);
    expect(sameRun(a, makeJob({ ...base, id: 'b', model: 'n' }))).toBe(false);
    expect(sameRun(a, makeJob({ ...base, id: 'b', subscriberId: 't' }))).toBe(false);
    expect(sameRun(a, makeJob({ ...base, id: 'b', payload: { prompt: 'dog' } }))).toBe(false);
    expect(sameRun(a, makeJob({ ...base, id: 'b', createdAt: 'never' }))).toBe(false);
  });

  it('splits the wanted count across the jobs of one run', () => {
    const jobs = ['a', 'b', 'c', 'd'].map((id) => makeJob({ ...base, id }));
    expect(slotCount(jobs[0], jobs)).toBe(1);
    expect(slotCount(jobs[0], jobs.slice(0, 2))).toBe(2);
    expect(slotCount(jobs[0], jobs.slice(0, 3))).toBe(2);
    expect(slotCount(jobs[0], [])).toBe(4);
  });

  it('clamps the wanted count between one and the slot limit', () => {
    const big = makeJob({ ...base, payload: { request: { options: { count: 99 } } } });
    expect(slotCount(big, [big])).toBe(MAX_SLOTS);
    const zero = makeJob({ ...base, payload: { request: { options: { count: 0 } } } });
    expect(slotCount(zero, [zero])).toBe(1);
    const junk = makeJob({ ...base, payload: { request: { options: { count: 'lots' } } } });
    expect(slotCount(junk, [junk])).toBe(1);
    const missing = makeJob();
    expect(slotCount(missing, [missing])).toBe(1);
  });
});

describe('failures', () => {
  it('labels failures by category, by timeout status, and generically otherwise', () => {
    const generic = failureLabel(makeJob({ status: 'failed' }));
    const billing = failureLabel(makeJob({ status: 'failed', error: { category: 'billing', message: 'x' } as never }));
    const timedOut = failureLabel(makeJob({ status: 'timed_out', error: { category: 'billing', message: 'x' } as never }));
    const timeoutCat = failureLabel(makeJob({ status: 'failed', error: { category: 'timeout', message: 'x' } as never }));
    const unknown = failureLabel(makeJob({ status: 'failed', error: { category: 'weird', message: 'x' } as never }));
    expect(billing).not.toBe(generic);
    expect(timedOut).toBe(timeoutCat);
    expect(timedOut).not.toBe(billing);
    expect(unknown).toBe(generic);
  });

  it('returns the error message or nothing', () => {
    expect(failureMessage(makeJob({ error: { category: 'auth', message: 'bad key' } as never }))).toBe('bad key');
    expect(failureMessage(makeJob())).toBe('');
  });
});

describe('time text', () => {
  it('shows seconds, minutes with padded seconds, and hours with padded minutes', () => {
    expect(span(-5000)).toMatch(/^0\D/);
    expect(span(59_999)).toContain('59');
    const ms = span(65_000);
    expect(ms).toContain('1');
    expect(ms).toContain('05');
    const hm = span(3_600_000 + 7 * 60_000 + 30_000);
    expect(hm).toContain('1');
    expect(hm).toContain('07');
    expect(hm).not.toContain('30');
  });

  it('rounds usual durations to seconds below ninety and minutes above', () => {
    expect(usually(44.6)).toContain('45');
    const minutes = usually(150);
    expect(minutes).toContain('3');
    expect(minutes).not.toContain('150');
  });

  it('describes elapsed time in growing units', () => {
    const now = 1_000_000_000_000;
    expect(ago(0, now)).toBe('');
    const justNow = ago(now - 10_000, now);
    expect(ago(now + 60_000, now)).toBe(justNow);
    expect(ago(now - 44_000, now)).toBe(justNow);
    expect(ago(now - 46_000, now)).toMatch(/^1\D/);
    expect(ago(now - 30 * 60_000, now)).toMatch(/^30\D/);
    expect(ago(now - 5 * 3_600_000, now)).toMatch(/^5\D/);
    expect(ago(now - 3 * 86_400_000, now)).toMatch(/^3\D/);
    expect(ago(now - 14 * 86_400_000, now)).toMatch(/^2\D/);
    expect(ago(now - 90 * 86_400_000, now)).toMatch(/^3\D/);
    expect(ago(now - 800 * 86_400_000, now)).toMatch(/^2\D/);
  });

  it('uses a different unit for each scale', () => {
    const now = 1_000_000_000_000;
    const units = [30 * 60_000, 5 * 3_600_000, 3 * 86_400_000, 14 * 86_400_000, 90 * 86_400_000, 800 * 86_400_000].map((d) =>
      ago(now - d, now).replace(/^\d+/, ''),
    );
    expect(new Set(units).size).toBe(units.length);
  });

  it('formats a clock as minutes and padded seconds', () => {
    expect(clockText(0)).toBe('0:00');
    expect(clockText(-4)).toBe('0:00');
    expect(clockText(59.6)).toBe('1:00');
    expect(clockText(125)).toBe('2:05');
    expect(clockText(3725)).toBe('62:05');
  });
});
