import type { Media } from '../../../io/api';
import type { ObjectKind } from '../../../engine/scene/types';
import { t } from '../../i18n';
import type { SceneContext } from '../context';

const KINDS: Readonly<Partial<Record<Media['kind'], ObjectKind>>> = { model: 'model', splat: 'splat', image: 'image', video: 'video' };
const PLANE_LIFT = 0.5;
const PLACE_DISTANCE = 4;

function nameOf(media: Media): string {
  const base = media.name.replace(/\.[a-z0-9]{1,5}$/i, '').trim();
  return base || media.id;
}

export function placeMedia(ctx: Pick<SceneContext, 'store' | 'view' | 'toast'>, media: Media): string | null {
  const kind = KINDS[media.kind];
  if (!kind) {
    ctx.toast(t('This kind of file cannot be placed in a scene.'), 'warning', { key: 'scene-place' });
    return null;
  }
  const at = ctx.view.floorInFront(PLACE_DISTANCE);
  const flat = kind === 'image' || kind === 'video';
  const eye = ctx.view.camera.position;
  const yaw = flat ? Math.atan2(eye.x - at.x, eye.z - at.z) : 0;
  const aspect = media.width && media.height ? Math.min(20, Math.max(0.05, media.width / media.height)) : 1;
  const made = ctx.store.create(kind, {
    name: nameOf(media),
    asset: { $media: media.id },
    transform: { position: [at.x, flat ? PLANE_LIFT : 0, at.z], rotation: [0, yaw, 0] },
    plane: flat ? { aspect } : undefined,
  });
  return made ? made.id : null;
}
