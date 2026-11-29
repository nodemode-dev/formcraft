import type { ShortcutDef } from '../shortcuts';

export type EditGroup = 'Playback' | 'Navigate' | 'Edit' | 'Clipboard' | 'Selection' | 'Timeline' | 'Keyframes';

export interface EditAction {
  id: string;
  label: string;
  group: EditGroup;
  keys: readonly string[];
  allowWhileTyping?: boolean;
}

const act = (id: string, label: string, group: EditGroup, keys: readonly string[] = []): EditAction => ({ id: `edit.${id}`, label, group, keys });

export const EDIT_ACTIONS: readonly EditAction[] = [
  act('playPause', 'Play or pause', 'Playback', ['Space', 'KeyK']),
  act('seekForward', 'Seek forward 1 second', 'Navigate', ['KeyL']),
  act('seekBack', 'Seek back 1 second', 'Navigate', ['KeyJ']),
  act('stepForward', 'Next frame', 'Navigate', ['ArrowRight']),
  act('stepBack', 'Previous frame', 'Navigate', ['ArrowLeft']),
  act('jumpForward', 'Jump forward 5 seconds', 'Navigate', ['Shift+ArrowRight']),
  act('jumpBack', 'Jump back 5 seconds', 'Navigate', ['Shift+ArrowLeft']),
  act('seekStart', 'Go to the start', 'Navigate', ['Home', 'Enter']),
  act('seekEnd', 'Go to the end', 'Navigate', ['End']),
  act('markIn', 'Set the in point', 'Playback', ['KeyI']),
  act('markOut', 'Set the out point', 'Playback', ['KeyO']),
  act('clearInOut', 'Clear the in and out points', 'Playback', ['Alt+KeyX']),
  act('loop', 'Turn loop playback on or off', 'Playback', ['Shift+KeyL']),
  act('split', 'Split at the playhead', 'Edit', ['KeyS', 'Mod+KeyB']),
  act('splitLeft', 'Split and remove the left part', 'Edit', ['KeyQ']),
  act('splitRight', 'Split and remove the right part', 'Edit', ['KeyW']),
  act('delete', 'Delete', 'Edit', ['Backspace', 'Delete']),
  act('duplicate', 'Duplicate', 'Edit', ['Mod+KeyD']),
  act('undo', 'Undo', 'Edit', ['Mod+KeyZ']),
  act('redo', 'Redo', 'Edit', ['Mod+Shift+KeyZ', 'Mod+KeyY']),
  act('dissolve', 'Add or remove a cross dissolve at the nearest cut', 'Edit', ['Mod+KeyT']),
  act('freeze', 'Freeze the frame at the playhead', 'Edit', ['Shift+KeyF']),
  act('reverse', 'Play the selected clips backwards', 'Edit'),
  act('lockTrack', 'Lock or unlock the tracks of the selected clips', 'Timeline'),
  act('extractAudio', 'Extract audio', 'Edit'),
  act('recoverAudio', 'Recover audio', 'Edit'),
  act('mute', 'Mute or unmute', 'Edit'),
  act('hide', 'Hide or show', 'Edit'),
  act('cut', 'Cut', 'Clipboard', ['Mod+KeyX']),
  act('copy', 'Copy', 'Clipboard', ['Mod+KeyC']),
  act('paste', 'Paste', 'Clipboard', ['Mod+KeyV']),
  act('selectAll', 'Select all', 'Selection', ['Mod+KeyA']),
  act('deselect', 'Deselect all', 'Selection'),
  act('cancel', 'Cancel or clear the selection', 'Selection', ['Escape']),
  act('snapping', 'Turn snapping on or off', 'Timeline', ['KeyN']),
  act('ripple', 'Turn ripple on or off', 'Timeline', ['Shift+KeyR']),
  act('bookmark', 'Add or remove a bookmark', 'Timeline', ['KeyM']),
  act('zoomIn', 'Zoom in', 'Timeline', ['Equal']),
  act('zoomOut', 'Zoom out', 'Timeline', ['Minus']),
  act('zoomFit', 'Zoom to fit', 'Timeline', ['Shift+KeyZ']),
  act('toggleKey', 'Add or remove a keyframe', 'Keyframes', ['Shift+KeyK']),
  act('graph', 'Open the graph editor', 'Keyframes'),
];

const BY_ID = new Map(EDIT_ACTIONS.map((a) => [a.id, a]));

export const editAction = (id: string): EditAction | undefined => BY_ID.get(id);

export interface ShortcutRegistry {
  define(def: ShortcutDef | readonly ShortcutDef[]): void;
  has(action: string): boolean;
}

export function defineEditShortcuts(registry: ShortcutRegistry): string[] {
  const fresh: ShortcutDef[] = [];
  for (const a of EDIT_ACTIONS) {
    if (registry.has(a.id)) continue;
    fresh.push({ action: a.id, surface: 'edit', keys: [...a.keys], group: a.group, allowWhileTyping: a.allowWhileTyping === true });
  }
  if (fresh.length) registry.define(fresh);
  return fresh.map((d) => d.action);
}
