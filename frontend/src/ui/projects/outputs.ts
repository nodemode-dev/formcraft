import { studios } from '../../engine/studios';
import { capabilities, getMedia } from '../../io/api';
import { t } from '../i18n';
import { inDesktop, invokeHost } from '../prefs';
import { joinPath } from '../save-media';
import { toast, type ToastAction } from '../toasts';
import { revealLabel } from './disk';

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'video/mp4': 'mp4', 'video/webm': 'webm', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'model/gltf-binary': 'glb' };

async function revealMedia(id: string): Promise<void> {
  try {
    const [caps, media] = await Promise.all([capabilities(), getMedia(id)]);
    const dir = joinPath(joinPath(caps.dataDir, 'library'), id.slice(0, 2));
    const dot = media.name.lastIndexOf('.');
    for (const ext of new Set([dot > 0 ? media.name.slice(dot + 1).toLowerCase() : '', EXT[media.mime] ?? ''].filter(Boolean))) {
      try {
        await invokeHost<void>('reveal_path', { path: joinPath(dir, `${id}.${ext}`) });
        return;
      } catch {
        continue;
      }
    }
    await invokeHost<void>('reveal_path', { path: dir });
  } catch (err) {
    toast(typeof err === 'string' && err ? err : t('The folder could not be shown.'), 'error', { key: 'output-reveal' });
  }
}

export function outputActions(ids: readonly string[], reveal: ToastAction[] = []): ToastAction[] {
  if (!ids.length) return reveal;
  const list: ToastAction[] = [{ label: t('Show in Library'), run: () => void studios.activate('library') }];
  if (reveal.length) list.push(...reveal);
  else if (inDesktop()) list.push({ label: t(revealLabel()), run: () => void revealMedia(ids[0]) });
  return list;
}

export function announceOutput(ids: readonly string[], text: string, key: string): void {
  if (!ids.length) return;
  toast(`${text} ${t('It is in the library.')}`, 'success', { key, actions: outputActions(ids) });
}
