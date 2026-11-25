import { describe, expect, it } from 'vitest';
import { evalArithmetic } from '@src/ui/edit/props/arith';

describe('evalArithmetic', () => {
  it('reads a plain number', () => {
    expect(evalArithmetic('42')).toBe(42);
    expect(evalArithmetic('0')).toBe(0);
    expect(evalArithmetic('3.25')).toBe(3.25);
  });

  it('applies operator precedence', () => {
    expect(evalArithmetic('2+3*4')).toBe(14);
    expect(evalArithmetic('10-4/2')).toBe(8);
    expect(evalArithmetic('2*3+4*5')).toBe(26);
  });

  it('evaluates left to right for equal precedence', () => {
    expect(evalArithmetic('10-3-2')).toBe(5);
    expect(evalArithmetic('100/10/5')).toBe(2);
  });

  it('honours parentheses and nesting', () => {
    expect(evalArithmetic('(2+3)*4')).toBe(20);
    expect(evalArithmetic('((1+2)*(3+4))')).toBe(21);
    expect(evalArithmetic('2*(3+(4-1))')).toBe(12);
  });

  it('handles unary minus and plus', () => {
    expect(evalArithmetic('-5')).toBe(-5);
    expect(evalArithmetic('+5')).toBe(5);
    expect(evalArithmetic('--3')).toBe(3);
    expect(evalArithmetic('2*-3')).toBe(-6);
    expect(evalArithmetic('-(2+3)')).toBe(-5);
    expect(evalArithmetic('2--3')).toBe(5);
  });

  it('ignores whitespace anywhere in the text', () => {
    expect(evalArithmetic('  2 +  3 * 4 ')).toBe(14);
    expect(evalArithmetic('1 0 0')).toBe(100);
  });

  it('strips one trailing unit suffix in any case', () => {
    expect(evalArithmetic('12px')).toBe(12);
    expect(evalArithmetic('45deg')).toBe(45);
    expect(evalArithmetic('-6dB')).toBe(-6);
    expect(evalArithmetic('50%')).toBe(50);
    expect(evalArithmetic('3s')).toBe(3);
    expect(evalArithmetic('10 PX')).toBe(10);
  });

  it('applies the unit suffix to the whole expression', () => {
    expect(evalArithmetic('2*5px')).toBe(10);
    expect(evalArithmetic('(1+2)*3deg')).toBe(9);
  });

  it('accepts a comma as the decimal separator', () => {
    expect(evalArithmetic('1,5')).toBe(1.5);
    expect(evalArithmetic('1,5+1,5')).toBe(3);
  });

  it('accepts x and the multiplication sign as multiply', () => {
    expect(evalArithmetic('3x4')).toBe(12);
    expect(evalArithmetic('3X4')).toBe(12);
    expect(evalArithmetic('3\u00d74')).toBe(12);
  });

  it('accepts the division sign as divide', () => {
    expect(evalArithmetic('9\u00f73')).toBe(3);
    expect(evalArithmetic('10/4')).toBe(2.5);
  });

  it('returns null for division by zero', () => {
    expect(evalArithmetic('1/0')).toBeNull();
    expect(evalArithmetic('5/(2-2)')).toBeNull();
    expect(evalArithmetic('0/0')).toBeNull();
  });

  it('returns null for empty or whitespace input', () => {
    expect(evalArithmetic('')).toBeNull();
    expect(evalArithmetic('   ')).toBeNull();
    expect(evalArithmetic('px')).toBeNull();
  });

  it('returns null for letters and other characters', () => {
    expect(evalArithmetic('abc')).toBeNull();
    expect(evalArithmetic('1e3')).toBeNull();
    expect(evalArithmetic('2^3')).toBeNull();
    expect(evalArithmetic('alert(1)')).toBeNull();
    expect(evalArithmetic('1;2')).toBeNull();
  });

  it('returns null for malformed numbers', () => {
    expect(evalArithmetic('1.2.3')).toBeNull();
    expect(evalArithmetic('.')).toBeNull();
    expect(evalArithmetic('1..2')).toBeNull();
  });

  it('returns null for unbalanced or misplaced parentheses', () => {
    expect(evalArithmetic('(1+2')).toBeNull();
    expect(evalArithmetic('1+2)')).toBeNull();
    expect(evalArithmetic('()')).toBeNull();
    expect(evalArithmetic('2(3)')).toBeNull();
  });

  it('returns null for dangling operators', () => {
    expect(evalArithmetic('1+')).toBeNull();
    expect(evalArithmetic('*2')).toBeNull();
    expect(evalArithmetic('-')).toBeNull();
    expect(evalArithmetic('2**3')).toBeNull();
  });

  it('returns null when the result overflows to infinity', () => {
    const big = '9'.repeat(200);
    expect(evalArithmetic(`${big}*${big}`)).toBeNull();
  });

  it('keeps floating point results close to exact', () => {
    expect(evalArithmetic('1/3*3')).toBeCloseTo(1, 10);
    expect(evalArithmetic('0.1+0.2')).toBeCloseTo(0.3, 10);
  });
});
