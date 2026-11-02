import type { EditElement, KeyValue } from './types';

const TRANSFORM_KEYS = new Set(['x', 'y', 'scale', 'scaleX', 'scaleY', 'rotation', 'opacity']);
const DIRECT_KEYS = new Set(['volumeDb', 'width', 'height']);
const GROUPS = new Set(['text', 'graphic', 'mask']);

const STATIC = new Set([
  'blend',
  'muted',
  'hidden',
  'speed',
  'text.content',
  'text.fontFamily',
  'text.align',
  'text.fontWeight',
  'text.italic',
  'text.underline',
  'text.strike',
  'text.plate',
  'text.shadow',
  'graphic.shape',
]);

const COLOURS = new Set(['text.color', 'text.plateColor', 'text.strokeColor', 'graphic.fill', 'graphic.strokeColor']);

export const isAnimatable = (prop: string): boolean => !STATIC.has(prop) && !prop.startsWith('mask.');

export const isColourProp = (prop: string): boolean => COLOURS.has(prop);

function toLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

function fromLinear(c: number): number {
  const v = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.min(1, Math.max(0, v));
}

export function hexToLinear(hex: string): [number, number, number, number] | null {
  const m = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(hex.trim());
  if (!m) return null;
  let h = m[1];
  if (h.length <= 4) h = h.split('').map((c) => c + c).join('');
  const n = (i: number): number => parseInt(h.slice(i, i + 2), 16) / 255;
  return [toLinear(n(0)), toLinear(n(2)), toLinear(n(4)), h.length === 8 ? n(6) : 1];
}

export function linearToHex(v: readonly number[]): string {
  const b = (x: number): string => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0');
  const rgb = `#${b(fromLinear(v[0]))}${b(fromLinear(v[1]))}${b(fromLinear(v[2]))}`;
  return v[3] !== undefined && v[3] < 1 ? rgb + b(v[3]) : rgb;
}

function fxParts(prop: string): { id: string; key: string } | null {
  if (!prop.startsWith('fx.')) return null;
  const rest = prop.slice(3);
  const dot = rest.lastIndexOf('.');
  return dot < 1 ? null : { id: rest.slice(0, dot), key: rest.slice(dot + 1) };
}

export function readBase(el: EditElement, prop: string): KeyValue | undefined {
  const rec = el as unknown as Record<string, unknown>;
  let raw: unknown;
  const fx = fxParts(prop);
  if (fx) raw = el.effects.find((e) => e.id === fx.id)?.params[fx.key];
  else if (TRANSFORM_KEYS.has(prop)) raw = (el.transform as unknown as Record<string, unknown>)[prop];
  else if (DIRECT_KEYS.has(prop)) raw = rec[prop];
  else {
    const [head, key] = prop.split('.');
    if (GROUPS.has(head) && key) raw = (rec[head] as Record<string, unknown> | null | undefined)?.[key];
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
  if (typeof raw === 'string' && isColourProp(prop)) return hexToLinear(raw) ?? undefined;
  return undefined;
}

export function writeBase(el: EditElement, prop: string, value: KeyValue): EditElement {
  const stored = Array.isArray(value) ? (isColourProp(prop) ? linearToHex(value) : undefined) : value;
  if (stored === undefined) return el;
  const fx = fxParts(prop);
  if (fx && typeof stored === 'number') {
    return { ...el, effects: el.effects.map((e) => (e.id === fx.id ? { ...e, params: { ...e.params, [fx.key]: stored } } : e)) };
  }
  if (TRANSFORM_KEYS.has(prop)) return { ...el, transform: { ...el.transform, [prop]: stored } };
  if (DIRECT_KEYS.has(prop) && prop in el) return { ...el, [prop]: stored } as EditElement;
  const [head, key] = prop.split('.');
  const group = (el as unknown as Record<string, unknown>)[head];
  if (GROUPS.has(head) && key && group && typeof group === 'object') {
    return { ...el, [head]: { ...(group as object), [key]: stored } } as EditElement;
  }
  return el;
}
