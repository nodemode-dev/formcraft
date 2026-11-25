import { describe, expect, it } from 'vitest';
import { DEFAULT_HEIGHT, DEFAULT_OBJECT_SIZE, MAX_SIZE, MIN_SIZE, estimateHeight, estimateSize } from '@src/ui/scene/make/size';

describe('estimateSize with a stated measurement', () => {
  it('reads metres', () => {
    expect(estimateSize('a pole 3 meters tall')).toEqual({ metres: 3, basis: 'stated', word: null });
  });

  it('converts centimetres, millimetres, feet and inches to metres', () => {
    expect(estimateSize('a vase 40 cm').metres).toBeCloseTo(0.4, 6);
    expect(estimateSize('a screw 20 mm').metres).toBeCloseTo(0.02, 6);
    expect(estimateSize('a plank 10 ft').metres).toBeCloseTo(3.048, 6);
    expect(estimateSize('a pipe 12 inches').metres).toBeCloseTo(0.3048, 6);
    expect(estimateSize('a nail 3 in').metres).toBeCloseTo(0.0762, 6);
  });

  it('accepts a decimal comma', () => {
    expect(estimateSize('a table 1,5 m').metres).toBeCloseTo(1.5, 6);
  });

  it('prefers the stated size over a known object word', () => {
    const guess = estimateSize('a car 10 m long');
    expect(guess.basis).toBe('stated');
    expect(guess.metres).toBe(10);
  });

  it('clamps a huge stated size to the maximum', () => {
    expect(estimateSize('a wall 5000 m').metres).toBe(MAX_SIZE);
  });

  it('clamps a tiny stated size to the minimum', () => {
    expect(estimateSize('a speck 1 mm').metres).toBe(MIN_SIZE);
  });

  it('ignores a zero measurement', () => {
    const guess = estimateSize('a thing 0 m');
    expect(guess.basis).toBe('default');
    expect(guess.metres).toBe(DEFAULT_OBJECT_SIZE);
  });
});

describe('estimateSize with known object words', () => {
  it('finds the word and its typical size', () => {
    expect(estimateSize('a red car')).toEqual({ metres: 4.5, basis: 'known', word: 'car' });
  });

  it('matches plurals', () => {
    expect(estimateSize('three cats').word).toBe('cat');
  });

  it('prefers the longest matching word', () => {
    const guess = estimateSize('a grand piano');
    expect(guess.word).toBe('grand piano');
    expect(guess.metres).toBe(2.2);
  });

  it('does not match inside a longer word', () => {
    expect(estimateSize('a carpenter').basis).toBe('default');
    expect(estimateSize('scatter').word).toBeNull();
  });

  it('is case insensitive and ignores punctuation', () => {
    expect(estimateSize('A HOUSE!').word).toBe('house');
    expect(estimateSize('dog, cat').basis).toBe('known');
  });

  it('scales down for small words', () => {
    expect(estimateSize('a tiny house').metres).toBeCloseTo(4.5, 6);
    expect(estimateSize('a miniature car').metres).toBeCloseTo(2.25, 6);
  });

  it('scales up for big words', () => {
    expect(estimateSize('a giant tree').metres).toBeCloseTo(13.2, 6);
    expect(estimateSize('a large bench').metres).toBeCloseTo(2.24, 6);
  });

  it('uses the first matching scale group when several apply', () => {
    expect(estimateSize('a tiny huge house').metres).toBeCloseTo(4.5, 6);
  });

  it('clamps a scaled size to the maximum', () => {
    expect(estimateSize('a giant skyscraper').metres).toBe(MAX_SIZE);
  });

  it('falls back to the default for unknown or empty text', () => {
    expect(estimateSize('')).toEqual({ metres: DEFAULT_OBJECT_SIZE, basis: 'default', word: null });
    expect(estimateSize('zzz qqq').basis).toBe('default');
  });
});

describe('estimateHeight', () => {
  it('uses a stated height in a plausible range', () => {
    expect(estimateHeight('a knight 1.9 m')).toEqual({ metres: 1.9, basis: 'stated', word: null });
    expect(estimateHeight('a man 6 ft').metres).toBeCloseTo(1.8288, 6);
  });

  it('ignores a stated height outside 0.3 to 40 metres', () => {
    expect(estimateHeight('a hero 100 m').basis).toBe('default');
    expect(estimateHeight('a hero 10 cm').basis).toBe('default');
  });

  it('accepts the range boundaries', () => {
    expect(estimateHeight('a hero 30 cm').basis).toBe('stated');
    expect(estimateHeight('a hero 40 m').basis).toBe('stated');
  });

  it('maps descriptive words to heights', () => {
    expect(estimateHeight('a baby')).toMatchObject({ metres: 0.85, basis: 'known', word: 'baby' });
    expect(estimateHeight('a kid with a hat').metres).toBe(1.2);
    expect(estimateHeight('a goblin').metres).toBe(1.2);
    expect(estimateHeight('an ogre').metres).toBe(3.2);
    expect(estimateHeight('a tall woman').metres).toBe(1.98);
    expect(estimateHeight('a short man').metres).toBe(1.55);
  });

  it('uses the earlier table row when two words apply', () => {
    expect(estimateHeight('a tall child').metres).toBe(1.2);
  });

  it('defaults to the adult height', () => {
    expect(estimateHeight('a woman in a coat')).toEqual({ metres: DEFAULT_HEIGHT, basis: 'default', word: null });
    expect(estimateHeight('').metres).toBe(DEFAULT_HEIGHT);
  });
});
