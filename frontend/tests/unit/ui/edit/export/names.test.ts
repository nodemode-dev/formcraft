import { describe, expect, it } from 'vitest';
import { exportFileName, safeStem } from '@src/ui/edit/export/names';

describe('safeStem', () => {
  it('keeps an ordinary name unchanged', () => {
    expect(safeStem('My Holiday Film')).toBe('My Holiday Film');
  });

  it('replaces path separators and wildcard characters with underscores', () => {
    expect(safeStem('a/b\\c:d*e?f"g<h>i|j')).toBe('a_b_c_d_e_f_g_h_i_j');
  });

  it('replaces quotes, backticks and percent signs', () => {
    expect(safeStem("it's `100%`")).toBe('it_s _100__');
  });

  it('replaces tabs and newlines as control characters', () => {
    expect(safeStem('a\tb\nc')).toBe('a_b_c');
  });

  it('replaces control characters', () => {
    expect(safeStem('a\u0000b\u001fc\u007fd')).toBe('a_b_c_d');
  });

  it('defuses parent folder traversal', () => {
    const out = safeStem('../../etc/passwd');
    expect(out).not.toContain('/');
    expect(out).not.toContain('..');
    expect(out.startsWith('.')).toBe(false);
  });

  it('collapses runs of dots to one', () => {
    expect(safeStem('a...b')).toBe('a.b');
  });

  it('collapses whitespace runs to one space', () => {
    expect(safeStem('a   \u00a0 b')).toBe('a b');
  });

  it('trims leading and trailing spaces and dots', () => {
    expect(safeStem('  .name. ')).toBe('name');
    expect(safeStem('...hidden')).toBe('hidden');
  });

  it('falls back to edit for an empty or fully stripped name', () => {
    expect(safeStem('')).toBe('edit');
    expect(safeStem('   ')).toBe('edit');
    expect(safeStem('...')).toBe('edit');
    expect(safeStem(' . . ')).toBe('edit');
  });

  it('truncates to 120 characters and trims a trailing dot or space after cutting', () => {
    expect(safeStem('x'.repeat(300))).toHaveLength(120);
    const cut = `${'a'.repeat(119)} tail`;
    expect(safeStem(cut)).toBe('a'.repeat(119));
    const dotted = `${'a'.repeat(119)}.b`;
    expect(safeStem(dotted)).toBe('a'.repeat(119));
  });

  it('prefixes reserved device names', () => {
    expect(safeStem('CON')).toBe('_CON');
    expect(safeStem('nul')).toBe('_nul');
    expect(safeStem('Com1')).toBe('_Com1');
    expect(safeStem('LPT9')).toBe('_LPT9');
    expect(safeStem('aux.final')).toBe('_aux.final');
  });

  it('leaves near misses of reserved names alone', () => {
    expect(safeStem('COM0')).toBe('COM0');
    expect(safeStem('CONSOLE')).toBe('CONSOLE');
    expect(safeStem('com10')).toBe('com10');
  });

  it('keeps non latin characters', () => {
    expect(safeStem('\u00e9t\u00e9 2024')).toBe('\u00e9t\u00e9 2024');
  });
});

describe('exportFileName', () => {
  it('joins the safe stem and the extension', () => {
    expect(exportFileName('Trip: Day 1', 'mp4')).toBe('Trip_ Day 1.mp4');
  });

  it('uses the fallback stem for an empty project name', () => {
    expect(exportFileName('', 'webm')).toBe('edit.webm');
  });

  it('never lets the project name escape the folder', () => {
    const name = exportFileName('../../x', 'mp4');
    expect(name).not.toMatch(/[\\/]/);
    expect(name.endsWith('.mp4')).toBe(true);
  });
});
