import { models } from '../../../engine/models';
import { frameMedia, frameModels, frameSlot } from '../../scene/generate/frame-models';
import type { Mode, Pad } from './session';
import type { GenerateRequest, WindowModel } from '../../../io/api';
import { importBlob } from '../../tools/hidden-import';
import { stamp } from '../base/util';
import type { CanvasContext } from '../context';

export type Refs = Record<string, string | string[]>;
export type Path = 'inpaint' | 'edit';

export const inpaintCapable = (m: WindowModel | null): boolean => !!m && !!m.inputs.mask && (m.inputs.mask.max ?? 1) >= 1;

export const maskEdit = (m: WindowModel): 'white' | 'black' => (m.inputs.mask?.edit === 'black' ? 'black' : 'white');

export interface Prepared {
  path: Path;
  media: Refs;
  dropped: boolean;
}

export function requestFor(model: WindowModel, prompt: string, options: Record<string, unknown>, media: Refs): GenerateRequest {
  return { model: model.id, page: 'image', prompt, options, media, strategy: null, subscriberId: 'canvas' };
}

export async function prepare(ctx: CanvasContext, model: WindowModel, refs: Refs, allowMask = true): Promise<Prepared | null> {
  const base = ctx.store.base;
  if (!base) return null;
  const baked = await ctx.bake({ maskEdit: maskEdit(model) });
  const useMask = allowMask && inpaintCapable(model) && ctx.store.mask.length > 0 && baked.mask !== null;
  const slot = frameSlot(model);
  if (!slot) return null;
  if (useMask && baked.mask) {
    const c = ctx.store.content;
    const s = ctx.store.size;
    const plain = ctx.store.nodes.length === 0 && base.kind === 'media' && c.x === 0 && c.y === 0 && c.width === s.width && c.height === s.height;
    const image = plain ? base.$media : (await importBlob(baked.composite, `canvas-${stamp()}.png`, { hidden: true })).id;
    const maskMedia = await importBlob(baked.mask,`canvas-mask-${stamp()}.png`, { hidden: true });
    const media: Refs = { mask: maskMedia.id };
    if (slot === 'sourceImage') media.sourceImage = image;
    else media.referenceImages = [image];
    const extra = Object.values(refs).some((v) => (Array.isArray(v) ? v.length > 0 : !!v));
    return { path: 'inpaint', media, dropped: extra };
  }
  const composite = await importBlob(baked.composite, `canvas-${stamp()}.png`, { hidden: true });
  return { path: 'edit', media: frameMedia(model, composite.id, refs), dropped: false };
}

export async function prepareExtend(ctx: CanvasContext, model: WindowModel, pad: Pad | null): Promise<Prepared | null> {
  const slot = frameSlot(model);
  if (!ctx.store.base || !slot || !inpaintCapable(model)) return null;
  if (pad) {
    const { width, height } = ctx.store.size;
    ctx.store.setFrame({ x: -pad.l, y: -pad.t, width: width + pad.l + pad.r, height: height + pad.t + pad.b }, 'Extend canvas');
  }
  if (!ctx.store.extended) return null;
  const baked = await ctx.bake({ maskEdit: maskEdit(model) });
  if (!baked.mask) return null;
  const image = await importBlob(baked.composite, `canvas-extend-${stamp()}.png`, { hidden: true });
  const mask = await importBlob(baked.mask, `canvas-extend-mask-${stamp()}.png`, { hidden: true });
  const media: Refs = { mask: mask.id };
  if (slot === 'sourceImage') media.sourceImage = image.id;
  else media.referenceImages = [image.id];
  return { path: 'inpaint', media, dropped: false };
}

export function fits(mode: Mode, m: WindowModel): boolean {
  if (frameSlot(m) === null) return false;
  return mode === 'whole' ? true : inpaintCapable(m);
}

export function modelFor(mode: Mode, current: WindowModel | null): WindowModel | null {
  if (current && fits(mode, current)) return current;
  const list = frameModels().filter((m) => fits(mode, m));
  const rank = (m: WindowModel): number => (models.configured(m.provider) ? 0 : 2) + (m.available ? 0 : 1);
  return list.slice().sort((a, b) => rank(a) - rank(b))[0] ?? null;
}
