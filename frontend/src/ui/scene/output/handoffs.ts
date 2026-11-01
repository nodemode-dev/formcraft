import { makeVideo, modeOf, toImage, toVideo } from '../../../engine/handoff';
import { acceptsInput, models } from '../../../engine/models';
import { promptStore, type MediaValue } from '../../../engine/prompt-store';
import type { Media, WindowModel } from '../../../io/api';
import { confirmAndDelete } from '../../delete-media';
import { t } from '../../i18n';
import { openLightbox, type LightboxAction } from '../../lightbox/lightbox';
import { saveMedia } from '../../save-media';
import { toast } from '../../toasts';

function pick(page: 'image' | 'video', usable: (m: WindowModel) => boolean): string | undefined {
  const current = promptStore.get(page).modelId || models.selected(page)?.id || '';
  const have = current ? models.get(current) : undefined;
  if (have && usable(have)) return have.id;
  const preferred = models.defaultFor(page);
  const fallback = preferred ? models.get(preferred) : undefined;
  if (fallback && fallback.available && usable(fallback)) return fallback.id;
  const list = models.list(page).filter(usable);
  return (list.find((m) => m.available) ?? list[0])?.id;
}

export function makeImageFrom(media: Media): boolean {
  const id = pick('image', (m) => acceptsInput(m, 'sourceImage') || acceptsInput(m, 'referenceImages'));
  const model = id ? models.get(id) : undefined;
  const value: MediaValue = model && acceptsInput(model, 'sourceImage') ? { sourceImage: media.id } : { referenceImages: [media.id] };
  toImage({ media: value, mode: modeOf(value), ...(id ? { modelId: id } : {}) });
  return true;
}

export function makeVideoFrom(media: Media): boolean {
  if (media.kind === 'image') {
    makeVideo(media.id);
    return true;
  }
  const id = pick('video', (m) => acceptsInput(m, 'referenceVideos'));
  if (!id) {
    toast(t('None of the video models can take a video as input yet.'), 'info', { key: 'scene-output-no-video-input' });
    return false;
  }
  const value: MediaValue = { referenceVideos: [media.id] };
  toVideo({ media: value, mode: modeOf(value), modelId: id });
  return true;
}

export function openInLightbox(media: Media): void {
  const actions: LightboxAction[] = media.kind === 'image' ? ['make-video', 'download', 'delete'] : ['download', 'delete'];
  openLightbox([media], 0, {
    actions,
    onAction: (action, item) => {
      if (action === 'make-video') makeVideo(item.id);
      else if (action === 'download') void saveMedia([item.id]);
      else if (action === 'delete') void confirmAndDelete([item.id]);
    },
  });
}
