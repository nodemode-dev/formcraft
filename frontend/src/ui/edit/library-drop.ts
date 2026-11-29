import { DEFAULT_CLIP_SECONDS } from '../../engine/edit/elements';
import { secondsToTicks, snapToFrame } from '../../engine/edit/time';
import type { Media } from '../../io/api';
import { probeMedia } from '../../io/api-edit';
import { editApi } from './bridge';
import { timelineDropAt } from './timeline';

export function editTrackAt(clientX: number, clientY: number): string | null {
  for (const lane of document.querySelectorAll<HTMLElement>('.fc-etl-lane[data-track]')) {
    const r = lane.getBoundingClientRect();
    if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY < r.bottom) return lane.dataset.track ?? null;
  }
  return null;
}

export async function dropMediaInEdit(items: readonly Media[], clientX: number, clientY: number): Promise<number> {
  const studio = await editApi();
  if (studio.exporting()) return 0;
  const { store, transport } = studio.ctx();
  const track = editTrackAt(clientX, clientY) ?? undefined;
  let at = snapToFrame(Math.max(0, timelineDropAt(clientX, clientY)?.at ?? transport.playhead), store.doc.fps);
  let added = 0;
  for (const m of items) {
    if (m.kind !== 'video' && m.kind !== 'image' && m.kind !== 'audio') continue;
    const probe = m.kind === 'image' ? null : await probeMedia(m.id).catch(() => null);
    const seconds = m.kind === 'image' ? null : (probe?.durationSec ?? m.durationSec ?? null);
    store.addMediaClip(
      {
        mediaId: m.id,
        kind: m.kind,
        durationSec: seconds,
        width: probe?.width ?? m.width ?? 0,
        height: probe?.height ?? m.height ?? 0,
        hasAudio: m.kind === 'audio' ? true : probe?.hasAudio === true,
        fps: m.kind === 'video' && probe?.fps ? probe.fps.num / probe.fps.den : undefined,
        name: m.name,
      },
      at,
      track ? 'preferred-index' : undefined,
      track,
    );
    added++;
    at += secondsToTicks(seconds && seconds > 0 ? seconds : DEFAULT_CLIP_SECONDS);
  }
  return added;
}
