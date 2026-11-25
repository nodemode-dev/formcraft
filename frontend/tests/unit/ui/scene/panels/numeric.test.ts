import { describe, expect, it } from 'vitest';
import { acceptsText, readNumber, showNumber, toDegrees, toRadians, trimmed } from '@src/ui/scene/panels/numeric';

describe('degree conversion', () => {
  it('converts known angles', () => {
    expect(toDegrees(Math.PI)).toBeCloseTo(180, 10);
    expect(toRadians(90)).toBeCloseTo(Math.PI / 2, 10);
    expect(toDegrees(0)).toBe(0);
  });

  it('round trips and keeps sign', () => {
    expect(toRadians(toDegrees(1.234))).toBeCloseTo(1.234, 12);
    expect(toDegrees(-Math.PI / 2)).toBeCloseTo(-90, 10);
  });
});

describe('acceptsText', () => {
  it('accepts partial numbers while typing', () => {
    for (const text of ['', '-', '.', '-.', '12', '12.', '-0.5', '.5']) expect(acceptsText(text, 3)).toBe(true);
  });

  it('refuses more decimals than allowed', () => {
    expect(acceptsText('1.234', 3)).toBe(true);
    expect(acceptsText('1.2345', 3)).toBe(false);
    expect(acceptsText('1.5', 0)).toBe(false);
    expect(acceptsText('1.', 0)).toBe(true);
  });

  it('refuses letters, signs in the middle and extra points', () => {
    for (const text of ['abc', '1e5', '1-2', '+1', '1.2.3', '--1', ' 1', '1 ']) expect(acceptsText(text, 3)).toBe(false);
  });

  it('limits the integer part to seven digits', () => {
    expect(acceptsText('1234567', 2)).toBe(true);
    expect(acceptsText('12345678', 2)).toBe(false);
  });
});

describe('readNumber', () => {
  it('parses complete numbers', () => {
    expect(readNumber('12')).toBe(12);
    expect(readNumber('-3.5')).toBe(-3.5);
    expect(readNumber('.25')).toBe(0.25);
    expect(readNumber('7.')).toBe(7);
  });

  it('returns null for incomplete or malformed text', () => {
    for (const text of ['', '-', '.', '-.', 'abc', '1e3', '1,5', '1.2.3', ' 4']) expect(readNumber(text)).toBeNull();
  });
});

describe('showNumber', () => {
  it('formats with a fixed number of decimals', () => {
    expect(showNumber(1.5, 2)).toBe('1.50');
    expect(showNumber(3, 0)).toBe('3');
    expect(showNumber(-2.345, 1)).toBe('-2.3');
  });

  it('drops the sign of a negative zero result', () => {
    expect(showNumber(-0.0001, 2)).toBe('0.00');
    expect(showNumber(-0, 1)).toBe('0.0');
    expect(showNumber(-0.4, 0)).toBe('0');
  });

  it('keeps the sign of small values that survive rounding', () => {
    expect(showNumber(-0.05, 2)).toBe('-0.05');
  });
});

describe('trimmed', () => {
  it('removes float noise at six decimals by default', () => {
    expect(trimmed(0.1 + 0.2)).toBe(0.3);
    expect(trimmed(1.23456789)).toBe(1.234568);
  });

  it('honours an explicit number of decimals', () => {
    expect(trimmed(2.718281, 2)).toBe(2.72);
    expect(trimmed(-2.5, 0)).toBe(-3);
  });
});
