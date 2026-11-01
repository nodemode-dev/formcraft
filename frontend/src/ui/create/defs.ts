import type { MediaKind, Provider } from '../../io/api';
import type { CreatePageId } from '../../engine/prompt-store';

export interface PageDef {
  id: CreatePageId;
  jobKind: string;
  mediaKind: MediaKind;
  icon: string;
  title: string;
  subtitle: string;
  placeholder: string;
}

export const DEFS: Record<CreatePageId, PageDef> = {
  image: {
    id: 'image',
    jobKind: 'gen.image',
    mediaKind: 'image',
    icon: 'image',
    title: 'Create images',
    subtitle: 'Describe a picture, choose a model and press Generate. Add reference images to guide it.',
    placeholder: 'Describe the image you want to make',
  },
  video: {
    id: 'video',
    jobKind: 'gen.video',
    mediaKind: 'video',
    icon: 'video',
    title: 'Create videos',
    subtitle: 'Describe the motion, or start from a frame. Every result is saved to your library.',
    placeholder: 'Describe the video, or add a first frame',
  },
  audio: {
    id: 'audio',
    jobKind: 'gen.audio',
    mediaKind: 'audio',
    icon: 'audio',
    title: 'Create audio',
    subtitle: 'Describe a song or a sound, add lyrics if you like, and press Generate.',
    placeholder: 'Describe the song or sound you want',
  },
};

export const PROVIDER_NAME: Record<Provider, string> = { fal: 'fal', worldlabs: 'World Labs' };

export const COSTLY_USD = 1;
export const PLAN_DELAY_MS = 250;
