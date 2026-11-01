import type { CreatePageId, MediaValue } from '../../engine/prompt-store';
import type { InputLimit, ModelInputs, WindowModel } from '../../io/api';
import { t } from '../i18n';

const FREE_IMAGES = 4;

const ids = (v: string | string[] | undefined): string[] => (Array.isArray(v) ? v : v ? [v] : []);

export function folded(model: WindowModel | null): boolean {
  const i = model?.inputs;
  return !!i && !!i.sourceImage && !!i.views && i.views.max > 0 && !i.referenceImages;
}

export function deckInputs(model: WindowModel): ModelInputs {
  if (!folded(model)) return model.inputs;
  const { sourceImage, views, ...rest } = model.inputs;
  const first = sourceImage as InputLimit;
  const more = views as InputLimit;
  const limit: InputLimit = { min: 0, max: 1 + more.max };
  const mb = first.maxMB ?? more.maxMB;
  const types = first.types ?? more.types;
  if (mb) limit.maxMB = mb;
  if (types) limit.types = types;
  return { ...rest, referenceImages: limit };
}

export function toRequest(model: WindowModel | null, value: MediaValue): MediaValue {
  if (!folded(model)) return value;
  const { referenceImages, ...rest } = value;
  const list = ids(referenceImages);
  const out: MediaValue = { ...rest };
  if (list.length) out.sourceImage = list[0];
  if (list.length > 1) out.views = list.slice(1);
  return out;
}

export function toDeck(model: WindowModel | null, media: MediaValue): MediaValue {
  if (!folded(model)) return media;
  const { sourceImage, views, ...rest } = media;
  const list = [...ids(sourceImage), ...ids(views)];
  return list.length ? { ...rest, referenceImages: list } : rest;
}

export function deckNote(model: WindowModel | null): string | null {
  if (!model || !folded(model)) return null;
  const more = model.inputs.views?.max ?? 0;
  if (more <= 1) return t('The first image is the front view. A second image is used as the back view.');
  return t('The first image is the front view. Add other angles of the same object after it (left, back, right).');
}

export function block(page: CreatePageId, model: WindowModel | null, options: Record<string, unknown>, media: MediaValue): string | null {
  if (!model) return null;
  if (page === 'object' && (model.inputs.sourceMesh?.min ?? 0) >= 1) {
    return t('{model} works on an existing 3D model. Choosing one here arrives with the mesh tools.').replace('{model}', model.label);
  }
  if (page === 'world') {
    const auto = model.options.some((o) => o.key === 'reconstructImages');
    if (auto && ids(media.referenceImages).length > FREE_IMAGES && options.reconstructImages !== true) {
      return t('More than 4 images need Auto layout. Turn it on under More, or remove some images.');
    }
  }
  return null;
}
