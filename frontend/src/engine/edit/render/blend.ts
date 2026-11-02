import type { BlendMode } from '../types';
import type { Ctx2D } from '../raster';

export const BLEND_MODES: readonly { mode: BlendMode; label: string }[] = [
  { mode: 'normal', label: 'Normal' },
  { mode: 'multiply', label: 'Multiply' },
  { mode: 'screen', label: 'Screen' },
  { mode: 'overlay', label: 'Overlay' },
  { mode: 'darken', label: 'Darken' },
  { mode: 'lighten', label: 'Lighten' },
  { mode: 'color-dodge', label: 'Colour dodge' },
  { mode: 'color-burn', label: 'Colour burn' },
  { mode: 'hard-light', label: 'Hard light' },
  { mode: 'soft-light', label: 'Soft light' },
  { mode: 'difference', label: 'Difference' },
  { mode: 'exclusion', label: 'Exclusion' },
  { mode: 'hue', label: 'Hue' },
  { mode: 'saturation', label: 'Saturation' },
  { mode: 'color', label: 'Colour' },
  { mode: 'luminosity', label: 'Luminosity' },
  { mode: 'add', label: 'Add' },
];

export function blendOp(mode: BlendMode): GlobalCompositeOperation {
  switch (mode) {
    case 'normal':
      return 'source-over';
    case 'add':
      return 'lighter';
    default:
      return mode;
  }
}

const probed = new WeakMap<object, Map<BlendMode, boolean>>();

export function supportsBlend(ctx: Ctx2D, mode: BlendMode): boolean {
  let table = probed.get(ctx);
  if (!table) {
    table = new Map();
    probed.set(ctx, table);
  }
  let known = table.get(mode);
  if (known === undefined) {
    const op = blendOp(mode);
    const before = ctx.globalCompositeOperation;
    ctx.globalCompositeOperation = op;
    known = ctx.globalCompositeOperation === op;
    ctx.globalCompositeOperation = before;
    table.set(mode, known);
  }
  return known;
}

export function setBlend(ctx: Ctx2D, mode: BlendMode): void {
  ctx.globalCompositeOperation = supportsBlend(ctx, mode) ? blendOp(mode) : 'source-over';
}
