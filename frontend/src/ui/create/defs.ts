import type { MediaKind, Provider } from '../../io/api';
import type { CreatePageId } from '../../engine/prompt-store';
import type { LightboxAction } from '../lightbox/lightbox';
import type { DeckMode } from '../prompt/reference-deck';

export interface PageDef {
  id: CreatePageId;
  jobKind: string;
  mediaKind: MediaKind;
  icon: string;
  title: string;
  subtitle: string;
  placeholder: string;
  deck: DeckMode | null;
  solid: boolean;
  actions: LightboxAction[];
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
    deck: 'images',
    solid: false,
    actions: ['recreate', 'edit-image', 'make-video', 'download', 'delete'],
  },
  video: {
    id: 'video',
    jobKind: 'gen.video',
    mediaKind: 'video',
    icon: 'video',
    title: 'Create videos',
    subtitle: 'Describe the motion, or start from a frame. Every result is saved to your library.',
    placeholder: 'Describe the video, or add a first frame',
    deck: null,
    solid: false,
    actions: ['recreate', 'make-video', 'download', 'delete'],
  },
  audio: {
    id: 'audio',
    jobKind: 'gen.audio',
    mediaKind: 'audio',
    icon: 'audio',
    title: 'Create audio',
    subtitle: 'Describe a song or a sound, add lyrics if you like, and press Generate.',
    placeholder: 'Describe the song or sound you want',
    deck: 'audio',
    solid: false,
    actions: ['recreate', 'make-video', 'download', 'delete'],
  },
  object: {
    id: 'object',
    jobKind: 'gen.mesh',
    mediaKind: 'model',
    icon: 'cube',
    title: 'Create 3D objects',
    subtitle: 'Describe an object or start from a picture, choose a model and press Generate. Every result is saved to your library.',
    placeholder: 'Describe the object you want, or add a picture of it',
    deck: 'images',
    solid: true,
    actions: ['recreate', 'download', 'delete'],
  },
  world: {
    id: 'world',
    jobKind: 'gen.splat',
    mediaKind: 'splat',
    icon: 'globe',
    title: 'Create worlds',
    subtitle: 'Describe a place, or add pictures of it, and press Generate. The result is a 3D scene you can look around in.',
    placeholder: 'Describe the world you want (optional when you add pictures)',
    deck: 'images',
    solid: true,
    actions: ['recreate', 'download', 'delete'],
  },
};

export const PROVIDER_NAME: Record<Provider, string> = { fal: 'fal', worldlabs: 'World Labs' };

export const COSTLY_USD = 1;
export const PLAN_DELAY_MS = 250;
