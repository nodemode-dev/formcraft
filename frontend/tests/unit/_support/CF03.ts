import { TICKS_PER_SECOND, type EditDoc, type EditElement, type EditScene, type EditTrack, type Keyframe, type TrackGroup, type TrackType } from '@src/engine/edit/types';

export const SEC = TICKS_PER_SECOND;

export function clip(id: string, start: number, duration: number, extra: Record<string, unknown> = {}): EditElement {
  return {
    id,
    kind: 'video',
    name: id,
    start,
    duration,
    hidden: false,
    muted: false,
    transform: { x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 },
    blend: 'normal',
    anim: {},
    effects: [],
    mask: null,
    media: { $media: 'm1' },
    sourceDuration: duration,
    trimStart: 0,
    trimEnd: 0,
    speed: 1,
    keepPitch: true,
    volumeDb: 0,
    width: 1920,
    height: 1080,
    hasAudio: true,
    audioExtracted: false,
    ...extra,
  } as unknown as EditElement;
}

export function key(id: string, t: number, v: number): Keyframe {
  return { id, t, v, seg: 'linear', tangent: 'auto' };
}

export function track(id: string, group: TrackGroup, type: TrackType, elements: EditElement[] = []): EditTrack {
  return { id, group, type, name: id, muted: false, hidden: false, elements };
}

export function scene(tracks: EditTrack[], bookmarks: EditScene['bookmarks'] = []): EditScene {
  return { id: 's1', name: 'Scene', main: true, tracks, bookmarks };
}

export function doc(tracks: EditTrack[], bookmarks: EditScene['bookmarks'] = []): EditDoc {
  return {
    version: 1,
    kind: 'edit',
    fps: { num: 30, den: 1 },
    canvas: { width: 1920, height: 1080, mode: 'preset', lastCustom: null, original: null },
    background: { kind: 'color', color: '#000000', gradient: '', blur: 0 },
    guides: { kind: 'none', cols: 3, rows: 3 },
    scenes: [scene(tracks, bookmarks)],
    currentScene: 's1',
    view: { zoom: 1, scrollX: 0, scrollY: 0, snapping: true, ripple: false, playhead: 0 },
  };
}
