import { DEFAULT_CLIP_SECONDS } from '../../engine/edit/elements';
import type { EditStore } from '../../engine/edit/store';
import { secondsToTicks } from '../../engine/edit/time';
import type { Tick } from '../../engine/edit/types';
import { getMedia, type Media } from '../../io/api';
import { probeMedia, type MediaProbe } from '../../io/api-edit';
import { t } from '../i18n';
import { toast } from '../toasts';

const CONCURRENT = 4;
const WRONG_CODECS = /^(hevc|h265|hvc1|hev1)/i;

type Kind = 'video' | 'image' | 'audio';

interface Prepared {
  media: Media;
  kind: Kind;
  probe: MediaProbe | null;
}

const kindOf = (m: Media): Kind | null => (m.kind === 'video' || m.kind === 'image' || m.kind === 'audio' ? m.kind : null);

async function prepare(id: string): Promise<Prepared | string> {
  let media: Media;
  try {
    media = await getMedia(id);
  } catch {
    return t('A file could not be found in the library.');
  }
  const kind = kindOf(media);
  if (!kind) return t('Unsupported file type: {name}').replace('{name}', media.name);
  let probe: MediaProbe | null = null;
  if (kind !== 'image') probe = await probeMedia(id).catch(() => null);
  if (kind === 'video' && probe?.videoCodec && WRONG_CODECS.test(probe.videoCodec)) {
    return t('{name} uses a video format this window cannot play. Convert it to H.264 MP4 and add it again.').replace('{name}', media.name);
  }
  return { media, kind, probe };
}

export async function addMediaToStore(store: EditStore, ids: readonly string[], at: Tick): Promise<number> {
  const unique = Array.from(new Set(ids.filter((id) => !!id)));
  const prepared: Array<Prepared | string> = [];
  for (let i = 0; i < unique.length; i += CONCURRENT) {
    prepared.push(...(await Promise.all(unique.slice(i, i + CONCURRENT).map(prepare))));
  }
  let cursor = at;
  let added = 0;
  const problems: string[] = [];
  for (const item of prepared) {
    if (typeof item === 'string') {
      problems.push(item);
      continue;
    }
    const { media, kind, probe } = item;
    const seconds = kind === 'image' ? null : probe?.durationSec ?? media.durationSec ?? null;
    const width = probe?.width ?? media.width ?? 0;
    const height = probe?.height ?? media.height ?? 0;
    const info = {
      mediaId: media.id,
      kind,
      durationSec: seconds,
      width,
      height,
      hasAudio: kind === 'audio' ? true : probe?.hasAudio === true,
      fps: kind === 'video' && probe?.fps ? probe.fps.num / probe.fps.den : undefined,
      name: media.name,
    };
    try {
      store.addMediaClip(info, cursor);
      added++;
      cursor += secondsToTicks(seconds && seconds > 0 ? seconds : DEFAULT_CLIP_SECONDS);
    } catch (err) {
      console.error('[edit] add media', err);
      problems.push(t('{name} could not be added.').replace('{name}', media.name));
    }
  }
  if (problems.length) toast(problems.slice(0, 3).join('\n'), added ? 'warning' : 'error', { key: 'edit-add-media' });
  return added;
}
