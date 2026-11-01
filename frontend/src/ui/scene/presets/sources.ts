import type { Media, MediaKind } from '../../../io/api';
import { t } from '../../i18n';
import { openLibraryPicker } from '../../library/library-modal';
import { openUploadDialog } from '../../upload/upload-dialog';
import type { SceneContext } from '../context';
import { placeAll, spotInFront, type Spot } from './place';

export type UploadKind = 'model' | 'image' | 'splat';

const PICK_KINDS: MediaKind[] = ['model', 'splat', 'image', 'video'];
const PICK_MAX = 12;
const PLACEABLE = new Set<MediaKind>(PICK_KINDS);

export const placeable = (items: readonly Media[]): Media[] => items.filter((m) => PLACEABLE.has(m.kind));

export function addMedia(ctx: SceneContext, items: readonly Media[], spot?: Spot): string[] {
  const list = placeable(items);
  if (!list.length) return [];
  return placeAll(ctx, list, spot ?? spotInFront(ctx));
}

export async function fromLibrary(ctx: SceneContext): Promise<string[]> {
  const picked = await openLibraryPicker({ kinds: PICK_KINDS, max: PICK_MAX, title: t('Add to the scene') });
  return addMedia(ctx, picked);
}

export async function fromUpload(ctx: SceneContext, kind: UploadKind): Promise<string[]> {
  const done = await openUploadDialog({ kinds: [kind] });
  return addMedia(ctx, done);
}
