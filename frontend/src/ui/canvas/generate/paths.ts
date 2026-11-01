import { frameMedia, frameSlot } from '../../scene/generate/frame-models';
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

export async function prepare(ctx: CanvasContext, model: WindowModel, refs: Refs): Promise<Prepared | null> {
  const base = ctx.store.base;
  if (!base) return null;
  const baked = await ctx.bake({ maskEdit: maskEdit(model) });
  const useMask = inpaintCapable(model) && ctx.store.mask.length > 0 && baked.mask !== null;
  const slot = frameSlot(model);
  if (!slot) return null;
  if (useMask && baked.mask) {
    const plain = ctx.store.nodes.length === 0 && base.kind === 'media';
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
