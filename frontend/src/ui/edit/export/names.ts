const UNSAFE = /[\\/:*?"<>|`%'\u0000-\u001f\u007f]/g;
const RESERVED = new Set(['CON', 'PRN', 'AUX', 'NUL', ...Array.from({ length: 9 }, (_, i) => `COM${i + 1}`), ...Array.from({ length: 9 }, (_, i) => `LPT${i + 1}`)]);

export function safeStem(name: string): string {
  let out = name.replace(UNSAFE, '_').replace(/\.{2,}/g, '.').replace(/\s+/g, ' ').replace(/^[ .]+|[ .]+$/g, '');
  out = out.slice(0, 120).replace(/[ .]+$/, '');
  if (!out) return 'edit';
  if (RESERVED.has(out.split('.')[0].toUpperCase())) out = `_${out}`;
  return out;
}

export const exportFileName = (project: string, ext: string): string => `${safeStem(project)}.${ext}`;
