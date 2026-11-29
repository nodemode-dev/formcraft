import {
  insertSorted,
  insertTrack,
  mainIndex,
  newTrackFor,
  newTrackIndex,
  overlaps,
  trackAccepts,
} from './tracks';
import type { EditElement, EditScene, EditTrack, PlacementStrategy } from './types';

export interface Placed {
  scene: EditScene;
  trackId: string;
}

function fits(track: EditTrack, el: EditElement): boolean {
  return !track.locked && trackAccepts(track, el) && !overlaps(track, el.start, el.start + el.duration);
}

function nearestFirst(scene: EditScene, el: EditElement): EditTrack[] {
  const main = mainIndex(scene);
  return scene.tracks
    .map((t, i) => ({ t, i }))
    .filter(({ t }) => !t.locked && trackAccepts(t, el))
    .sort((a, b) => Math.abs(a.i - main) - Math.abs(b.i - main) || a.i - b.i)
    .map(({ t }) => t);
}

function putInto(scene: EditScene, trackId: string, el: EditElement): Placed {
  return { scene: { ...scene, tracks: scene.tracks.map((t) => (t.id === trackId ? insertSorted(t, [el]) : t)) }, trackId };
}

function putNew(scene: EditScene, el: EditElement, anchorId: string | null): Placed {
  const anchor = anchorId === null ? -1 : scene.tracks.findIndex((t) => t.id === anchorId);
  const track = { ...newTrackFor(el.kind), elements: [el] };
  const index = newTrackIndex(scene, el.kind, anchor < 0 ? null : anchor);
  return { scene: insertTrack(scene, track, index), trackId: track.id };
}

export function placeElement(scene: EditScene, el: EditElement, strategy: PlacementStrategy, ref?: string): Placed {
  const refTrack = ref ? scene.tracks.find((t) => t.id === ref) : undefined;
  switch (strategy) {
    case 'explicit':
      if (refTrack && fits(refTrack, el)) return putInto(scene, refTrack.id, el);
      return putNew(scene, el, refTrack ? refTrack.id : null);
    case 'preferred-index':
      if (refTrack && fits(refTrack, el)) return putInto(scene, refTrack.id, el);
      return placeElement(scene, el, 'first-available');
    case 'above-source':
      return putNew(scene, el, refTrack ? refTrack.id : null);
    case 'always-new':
      return putNew(scene, el, null);
    case 'first-available': {
      const hit = nearestFirst(scene, el).find((t) => !overlaps(t, el.start, el.start + el.duration));
      return hit ? putInto(scene, hit.id, el) : putNew(scene, el, null);
    }
  }
}
