import { registerOnce, sceneCommand } from '../view/commands';
import type { SceneContext } from '../context';
import { deletePick, keyAtPlayhead, nudgePick } from './ops';

export function registerTimelineCommands(ctx: SceneContext, toggle: () => void): () => void {
  const { store, editor } = ctx;
  const make = (id: string, run: () => void, extra: { enabled?: () => boolean; checked?: () => boolean } = {}) => sceneCommand(ctx, id, run, extra);
  return registerOnce([
    make('scene.togglePlay', () => void editor.togglePlay(), { checked: () => editor.playing }),
    make('scene.timelineToggle', toggle, { checked: () => editor.timelineOpen }),
    make('scene.keyframe', () => {
      if (store.selected) keyAtPlayhead(ctx, store.selected);
    }),
    make('scene.timelineDelete', () => void deletePick(ctx), { enabled: () => editor.timelinePick !== null }),
    make('scene.timelineStart', () => void editor.setPlayhead(0)),
    make('scene.timelineEnd', () => {
      editor.setPlaying(false);
      editor.setPlayhead(editor.duration);
    }),
    make('scene.stepBack', () => {
      editor.setPlaying(false);
      editor.stepFrames(-1);
    }),
    make('scene.stepForward', () => {
      editor.setPlaying(false);
      editor.stepFrames(1);
    }),
    make('scene.nudgeBack', () => void nudgePick(ctx, -1)),
    make('scene.nudgeForward', () => void nudgePick(ctx, 1)),
    make('scene.nudgeBackTen', () => void nudgePick(ctx, -10)),
    make('scene.nudgeForwardTen', () => void nudgePick(ctx, 10)),
  ]);
}
