import { describe, expect, it } from 'vitest';
import {
  BACK_SEC,
  DEFAULT_SEC,
  DOC_VERSION,
  MAX_SEC,
  MIN_SEC,
  SHOTS_MAX,
  TEXT_MAX,
  TITLE_MAX,
  blankShot,
  clampSec,
  coverOf,
  formatClock,
  formatSeconds,
  indexAt,
  layout,
  milli,
  moveItem,
  newId,
  nextStart,
  parseDoc,
  previousStart,
  tenth,
  toDoc,
  totalOf,
  type Shot,
} from '@src/ui/tools/storyboard/model';

const shot = (id: string, duration: number, image: string | null = null): Shot => ({ id, title: '', dialogue: '', action: '', notes: '', duration, image });
const MEDIA = 'a'.repeat(32);

describe('storyboard durations', () => {
  it('rounds to a tenth and a thousandth', () => {
    expect(tenth(1.26)).toBe(1.3);
    expect(tenth(1.24)).toBe(1.2);
    expect(milli(0.30000000000000004)).toBe(0.3);
    expect(milli(1.23456)).toBe(1.235);
  });

  it('clamps a duration into the allowed range', () => {
    expect(clampSec(0.1)).toBe(MIN_SEC);
    expect(clampSec(-5)).toBe(MIN_SEC);
    expect(clampSec(9999)).toBe(MAX_SEC);
    expect(clampSec(2.26)).toBe(2.3);
  });

  it('falls back to the default for values that are not numbers', () => {
    expect(clampSec(NaN)).toBe(DEFAULT_SEC);
    expect(clampSec(Infinity)).toBe(DEFAULT_SEC);
    expect(clampSec(-Infinity)).toBe(DEFAULT_SEC);
  });
});

describe('storyboard ids and blank shots', () => {
  it('builds prefixed hex ids that differ each call', () => {
    const a = newId();
    expect(a).toMatch(/^shot_[0-9a-f]{12}$/);
    expect(newId()).not.toBe(a);
    expect(newId('x')).toMatch(/^x_[0-9a-f]{12}$/);
  });

  it('makes an empty shot with the default duration and no image', () => {
    const s = blankShot();
    expect(s).toMatchObject({ title: '', dialogue: '', action: '', notes: '', duration: DEFAULT_SEC, image: null });
    expect(s.id).toMatch(/^shot_/);
  });
});

describe('storyboard layout', () => {
  it('places shots back to back from zero', () => {
    const slots = layout([shot('a', 2), shot('b', 3.5), shot('c', 1)]);
    expect(slots.map((s) => [s.id, s.index, s.start, s.end])).toEqual([
      ['a', 0, 0, 2],
      ['b', 1, 2, 5.5],
      ['c', 2, 5.5, 6.5],
    ]);
  });

  it('does not accumulate floating point drift', () => {
    const slots = layout(Array.from({ length: 30 }, (_, i) => shot(`s${i}`, 0.3)));
    expect(slots[29].end).toBe(9);
  });

  it('gives an empty list no slots and zero total', () => {
    expect(layout([])).toEqual([]);
    expect(totalOf([])).toBe(0);
  });

  it('reports the end of the last slot as the total', () => {
    expect(totalOf(layout([shot('a', 2), shot('b', 1.5)]))).toBe(3.5);
  });
});

describe('storyboard time lookup', () => {
  const slots = layout([shot('a', 2), shot('b', 3), shot('c', 1)]);

  it('finds the slot containing a time', () => {
    expect(indexAt(slots, 0)).toBe(0);
    expect(indexAt(slots, 1.99)).toBe(0);
    expect(indexAt(slots, 2)).toBe(1);
    expect(indexAt(slots, 5.5)).toBe(2);
  });

  it('clamps times past the end to the last slot and before zero to the first', () => {
    expect(indexAt(slots, 100)).toBe(2);
    expect(indexAt(slots, -3)).toBe(0);
  });

  it('returns -1 when there are no slots', () => {
    expect(indexAt([], 1)).toBe(-1);
  });

  it('goes to the start of the current shot when well into it', () => {
    expect(previousStart(slots, 3.5)).toBe(2);
  });

  it('goes to the previous shot when near the start of the current one', () => {
    expect(previousStart(slots, 2 + BACK_SEC)).toBe(0);
    expect(previousStart(slots, 2.1)).toBe(0);
  });

  it('stays at zero from the first shot start', () => {
    expect(previousStart(slots, 0)).toBe(0);
    expect(previousStart([], 4)).toBe(0);
  });

  it('finds the next shot start or null on the last shot', () => {
    expect(nextStart(slots, 0.5)).toBe(2);
    expect(nextStart(slots, 2)).toBe(5);
    expect(nextStart(slots, 5.2)).toBeNull();
    expect(nextStart([], 0)).toBeNull();
  });
});

describe('moveItem', () => {
  it('moves an item forward and backward without touching the input', () => {
    const list = ['a', 'b', 'c', 'd'];
    expect(moveItem(list, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveItem(list, 3, 1)).toEqual(['a', 'd', 'b', 'c']);
    expect(list).toEqual(['a', 'b', 'c', 'd']);
  });

  it('clamps the destination to the ends', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 99)).toEqual(['b', 'c', 'a']);
    expect(moveItem(['a', 'b', 'c'], 2, -4)).toEqual(['c', 'a', 'b']);
  });
});

describe('parseDoc', () => {
  it('returns an empty document for junk input', () => {
    for (const raw of [null, undefined, 5, 'x', [], {}, { shots: 'no' }]) {
      expect(parseDoc(raw)).toEqual({ shots: [], selected: null });
    }
  });

  it('keeps valid shots and normalises fields', () => {
    const doc = parseDoc({
      shots: [{ id: 's1', title: 'T', dialogue: 'D', action: 'A', notes: 'N', duration: 2.26, image: { $media: MEDIA } }],
      selected: 's1',
    });
    expect(doc.selected).toBe('s1');
    expect(doc.shots[0]).toEqual({ id: 's1', title: 'T', dialogue: 'D', action: 'A', notes: 'N', duration: 2.3, image: MEDIA });
  });

  it('skips entries that are not objects', () => {
    const doc = parseDoc({ shots: [null, 3, 'x', { id: 'ok' }] });
    expect(doc.shots.map((s) => s.id)).toEqual(['ok']);
  });

  it('truncates long text and replaces non strings with empty text', () => {
    const doc = parseDoc({ shots: [{ id: 'a', title: 'x'.repeat(TITLE_MAX + 50), dialogue: 'y'.repeat(TEXT_MAX + 1), action: 7, notes: null }] });
    expect(doc.shots[0].title).toHaveLength(TITLE_MAX);
    expect(doc.shots[0].dialogue).toHaveLength(TEXT_MAX);
    expect(doc.shots[0].action).toBe('');
    expect(doc.shots[0].notes).toBe('');
  });

  it('clamps durations and defaults missing or non numeric ones', () => {
    const doc = parseDoc({ shots: [{ id: 'a', duration: 0 }, { id: 'b', duration: 5000 }, { id: 'c' }, { id: 'd', duration: '4' }] });
    expect(doc.shots.map((s) => s.duration)).toEqual([MIN_SEC, MAX_SEC, DEFAULT_SEC, DEFAULT_SEC]);
  });

  it('assigns fresh ids to missing, empty and duplicate ids', () => {
    const doc = parseDoc({ shots: [{ id: 'dup' }, { id: 'dup' }, {}, { id: '' }] });
    const ids = doc.shots.map((s) => s.id);
    expect(new Set(ids).size).toBe(4);
    expect(ids[0]).toBe('dup');
    expect(ids[1]).not.toBe('dup');
  });

  it('accepts only well formed media ids', () => {
    const images = [{ $media: MEDIA }, { $media: 'short' }, { $media: 'G'.repeat(32) }, { $media: 12 }, 'a'.repeat(32), null].map(
      (image, i) => parseDoc({ shots: [{ id: `s${i}`, image }] }).shots[0].image,
    );
    expect(images).toEqual([MEDIA, null, null, null, null, null]);
  });

  it('caps the number of shots', () => {
    const shots = Array.from({ length: SHOTS_MAX + 20 }, (_, i) => ({ id: `s${i}` }));
    expect(parseDoc({ shots }).shots).toHaveLength(SHOTS_MAX);
  });

  it('drops a selection that does not match a kept shot', () => {
    expect(parseDoc({ shots: [{ id: 'a' }], selected: 'zzz' }).selected).toBeNull();
    expect(parseDoc({ shots: [{ id: 'a' }], selected: 4 }).selected).toBeNull();
    const cut = Array.from({ length: SHOTS_MAX + 1 }, (_, i) => ({ id: `s${i}` }));
    expect(parseDoc({ shots: cut, selected: `s${SHOTS_MAX}` }).selected).toBeNull();
  });
});

describe('toDoc', () => {
  it('wraps images as media references and stamps the version', () => {
    const doc = toDoc([shot('a', 2, MEDIA), shot('b', 3)], 'b');
    expect(doc.version).toBe(DOC_VERSION);
    expect(doc.selected).toBe('b');
    expect(doc.shots[0].image).toEqual({ $media: MEDIA });
    expect(doc.shots[1].image).toBeNull();
  });

  it('round trips through parseDoc', () => {
    const shots: Shot[] = [
      { id: 'a', title: 'One', dialogue: 'hi', action: 'run', notes: 'n', duration: 4.5, image: MEDIA },
      shot('b', 1.5),
    ];
    const parsed = parseDoc(JSON.parse(JSON.stringify(toDoc(shots, 'a'))));
    expect(parsed.shots).toEqual(shots);
    expect(parsed.selected).toBe('a');
  });
});

describe('storyboard formatting', () => {
  it('formats a clock as minutes, seconds and tenths', () => {
    expect(formatClock(0)).toBe('0:00.0');
    expect(formatClock(5.5)).toBe('0:05.5');
    expect(formatClock(65.25)).toBe('1:05.2');
    expect(formatClock(600)).toBe('10:00.0');
  });

  it('treats negative time as zero and absorbs float error', () => {
    expect(formatClock(-4)).toBe('0:00.0');
    expect(formatClock(0.3 * 3)).toBe('0:00.9');
    expect(formatClock(2.3)).toBe('0:02.3');
  });

  it('formats seconds without trailing zeros', () => {
    expect(formatSeconds(3)).toBe('3 s');
    expect(formatSeconds(2.5)).toBe('2.5 s');
    expect(formatSeconds(2.04)).toBe('2 s');
  });

  it('picks the first shot image as the cover', () => {
    expect(coverOf([shot('a', 1), shot('b', 1, MEDIA), shot('c', 1, 'b'.repeat(32))])).toBe(MEDIA);
    expect(coverOf([shot('a', 1)])).toBeNull();
    expect(coverOf([])).toBeNull();
  });
});
