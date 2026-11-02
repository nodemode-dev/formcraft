import type { EditElement, ElementKind, ParamSpec } from './types';

export interface ColorSpec {
  key: string;
  label: string;
  animatable: boolean;
}

const num = (key: string, label: string, min: number, max: number, step: number, def: number, unit?: string, animatable = true): ParamSpec => ({
  key,
  label,
  min,
  max,
  step,
  def,
  animatable,
  ...(unit ? { unit } : {}),
});

export const TRANSFORM_PARAMS: readonly ParamSpec[] = [
  num('x', 'X', -100000, 100000, 1, 0, 'px'),
  num('y', 'Y', -100000, 100000, 1, 0, 'px'),
  num('scale', 'Scale', 0.01, 100, 0.01, 1),
  num('scaleX', 'Scale X', 0.01, 100, 0.01, 1),
  num('scaleY', 'Scale Y', 0.01, 100, 0.01, 1),
  num('rotation', 'Rotation', -36000, 36000, 0.1, 0, 'deg'),
  num('opacity', 'Opacity', 0, 1, 0.01, 1),
];

export const AUDIO_PARAMS: readonly ParamSpec[] = [num('volumeDb', 'Volume', -60, 20, 0.1, 0, 'dB')];

export const TEXT_PARAMS: readonly ParamSpec[] = [
  num('text.fontSize', 'Size', 1, 1000, 0.5, 5),
  num('text.letterSpacing', 'Spacing', -100, 1000, 0.5, 0),
  num('text.lineHeight', 'Line height', 0.1, 10, 0.05, 1.2),
  num('text.plateRadius', 'Plate radius', 0, 1000, 1, 0, 'px'),
  num('text.strokeWidth', 'Outline', 0, 200, 0.5, 0, 'px'),
];

export const GRAPHIC_PARAMS: readonly ParamSpec[] = [
  num('graphic.stroke', 'Stroke', 0, 64, 0.5, 0),
  num('graphic.sides', 'Sides', 3, 12, 1, 6),
  num('graphic.points', 'Points', 3, 12, 1, 5),
  num('graphic.depth', 'Depth', 1, 99, 1, 50),
  num('graphic.radius', 'Corner radius', 0, 256, 1, 0),
];

export const TEXT_COLORS: readonly ColorSpec[] = [
  { key: 'text.color', label: 'Colour', animatable: true },
  { key: 'text.plateColor', label: 'Plate', animatable: true },
  { key: 'text.strokeColor', label: 'Outline colour', animatable: true },
];

export const GRAPHIC_COLORS: readonly ColorSpec[] = [
  { key: 'graphic.fill', label: 'Fill', animatable: true },
  { key: 'graphic.strokeColor', label: 'Stroke colour', animatable: true },
];

export const NON_ANIMATABLE: readonly string[] = [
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
];

export function paramsFor(kind: ElementKind): readonly ParamSpec[] {
  switch (kind) {
    case 'text':
      return [...TRANSFORM_PARAMS, ...TEXT_PARAMS];
    case 'graphic':
      return [...TRANSFORM_PARAMS, ...GRAPHIC_PARAMS];
    case 'video':
      return [...TRANSFORM_PARAMS, ...AUDIO_PARAMS];
    case 'audio':
      return AUDIO_PARAMS;
    case 'effect':
      return [TRANSFORM_PARAMS[6]];
    default:
      return TRANSFORM_PARAMS;
  }
}

export function colorParamsFor(kind: ElementKind): readonly ColorSpec[] {
  if (kind === 'text') return TEXT_COLORS;
  if (kind === 'graphic') return GRAPHIC_COLORS;
  return [];
}

export function paramSpec(kind: ElementKind, key: string): ParamSpec | null {
  return paramsFor(kind).find((p) => p.key === key) ?? null;
}

export function isColorParam(kind: ElementKind, key: string): boolean {
  return colorParamsFor(kind).some((c) => c.key === key);
}

export function isAnimatable(kind: ElementKind, key: string): boolean {
  if (key.startsWith('fx.')) return true;
  if (NON_ANIMATABLE.includes(key) || key.startsWith('mask.')) return false;
  const spec = paramSpec(kind, key);
  if (spec) return spec.animatable;
  return colorParamsFor(kind).some((c) => c.key === key && c.animatable);
}

export function clampParam(kind: ElementKind, key: string, v: number): number {
  const spec = paramSpec(kind, key);
  if (!spec || !Number.isFinite(v)) return v;
  return Math.min(spec.max, Math.max(spec.min, v));
}

export function animatableKeys(el: EditElement): string[] {
  return [...paramsFor(el.kind).map((p) => p.key), ...colorParamsFor(el.kind).map((c) => c.key)].filter((k) => isAnimatable(el.kind, k));
}
