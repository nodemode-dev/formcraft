import type { ShortcutDef } from '../shortcuts';
import type { SceneMode, SceneSource } from './types';
import type { EditorState } from './editor-state';

export type SceneGate =
  | 'build'
  | 'record'
  | 'selection'
  | 'playback-context'
  | 'timeline-open'
  | 'timeline-selection'
  | 'pose'
  | 'camera-view'
  | 'busy'
  | 'not-busy';

export type GateTerm = SceneGate | `!${SceneGate}`;

export type SceneGroup = 'Camera' | 'Mode' | 'Transform' | 'View' | 'Selection' | 'Edit' | 'File' | 'Timeline';

export interface SceneAction {
  id: string;
  label: string;
  group: SceneGroup;
  keys: readonly string[];
  blender?: readonly string[];
  gate: readonly GateTerm[];
  allowWhileTyping?: boolean;
  held?: boolean;
}

export interface GateFacts {
  mode: SceneMode;
  busy: boolean;
  hasSelection: boolean;
  playbackContext: boolean;
  timelineOpen: boolean;
  timelineSelection: boolean;
  posing: boolean;
  cameraView: boolean;
}

export type GateEditor = Pick<EditorState, 'mode' | 'busy' | 'playbackContext' | 'timelineOpen' | 'timelinePick' | 'poseTarget' | 'cameraView'>;

export function gateFacts(scene: Pick<SceneSource, 'selected'>, editor: GateEditor): GateFacts {
  return {
    mode: editor.mode,
    busy: editor.busy,
    hasSelection: scene.selected !== null,
    playbackContext: editor.playbackContext,
    timelineOpen: editor.timelineOpen,
    timelineSelection: editor.timelineOpen && editor.timelinePick !== null,
    posing: editor.poseTarget !== null,
    cameraView: editor.cameraView,
  };
}

function holds(gate: SceneGate, f: GateFacts): boolean {
  switch (gate) {
    case 'build':
      return f.mode === 'build';
    case 'record':
      return f.mode === 'record';
    case 'selection':
      return f.hasSelection;
    case 'playback-context':
      return f.playbackContext;
    case 'timeline-open':
      return f.timelineOpen;
    case 'timeline-selection':
      return f.timelineSelection;
    case 'pose':
      return f.posing;
    case 'camera-view':
      return f.cameraView;
    case 'busy':
      return f.busy;
    case 'not-busy':
      return !f.busy;
  }
}

export function gateOpen(term: GateTerm, facts: GateFacts): boolean {
  return term.startsWith('!') ? !holds(term.slice(1) as SceneGate, facts) : holds(term as SceneGate, facts);
}

export function actionOpen(action: SceneAction | string, facts: GateFacts): boolean {
  const def = typeof action === 'string' ? sceneAction(action) : action;
  return !!def && def.gate.every((t) => gateOpen(t, facts));
}

const OPPOSED: ReadonlyArray<readonly [SceneGate, SceneGate]> = [
  ['build', 'record'],
  ['busy', 'not-busy'],
];

export function exclusive(a: readonly GateTerm[], b: readonly GateTerm[]): boolean {
  const negates = (x: GateTerm, y: GateTerm): boolean => x === `!${y}` || y === `!${x}`;
  const opposed = (x: GateTerm, y: GateTerm): boolean => OPPOSED.some(([p, q]) => (x === p && y === q) || (x === q && y === p));
  return a.some((x) => b.some((y) => negates(x, y) || opposed(x, y)));
}

const BUILD: readonly GateTerm[] = ['build', 'not-busy'];
const SEL: readonly GateTerm[] = ['build', 'not-busy', 'selection'];

const act = (
  id: string, label: string, group: SceneGroup, keys: readonly string[], gate: readonly GateTerm[],
  extra: { blender?: readonly string[]; allowWhileTyping?: boolean; held?: boolean } = {},
): SceneAction => ({ id: `scene.${id}`, label, group, keys, gate, ...extra });

export const SCENE_ACTIONS: readonly SceneAction[] = [
  act('camForward', 'Fly forward', 'Camera', ['KeyW'], BUILD, { blender: ['Numpad8', 'Digit8'], held: true }),
  act('camBack', 'Fly back', 'Camera', ['KeyS'], BUILD, { blender: ['Numpad2', 'Digit2'], held: true }),
  act('camLeft', 'Fly left', 'Camera', ['KeyA'], BUILD, { blender: ['Numpad4', 'Digit4'], held: true }),
  act('camRight', 'Fly right', 'Camera', ['KeyD'], BUILD, { blender: ['Numpad6', 'Digit6'], held: true }),
  act('camUp', 'Fly up', 'Camera', ['KeyE'], BUILD, { blender: ['Numpad9', 'Digit9'], held: true }),
  act('camDown', 'Fly down', 'Camera', ['KeyQ'], BUILD, { blender: ['Digit3'], held: true }),
  act('lookUp', 'Look up', 'Camera', ['ArrowUp'], [...BUILD, '!timeline-open'], { held: true }),
  act('lookDown', 'Look down', 'Camera', ['ArrowDown'], [...BUILD, '!timeline-open'], { held: true }),
  act('lookLeft', 'Look left', 'Camera', ['ArrowLeft'], [...BUILD, '!timeline-open'], { held: true }),
  act('lookRight', 'Look right', 'Camera', ['ArrowRight'], [...BUILD, '!timeline-open'], { held: true }),

  act('mode', 'Switch between Build and Record', 'Mode', ['Tab'], ['not-busy']),
  act('capture', 'Take a still', 'Mode', ['KeyC'], ['record', 'not-busy']),
  act('record', 'Record the timeline', 'Mode', ['KeyR'], ['record', 'not-busy']),
  act('cancelOutput', 'Stop the render', 'Mode', ['Escape'], ['busy']),

  act('gizmoMove', 'Move tool', 'Transform', ['KeyT'], BUILD),
  act('gizmoRotate', 'Rotate tool', 'Transform', ['KeyR'], BUILD),
  act('gizmoScale', 'Scale tool', 'Transform', ['KeyG'], BUILD, { blender: ['KeyS'] }),
  act('grab', 'Grab with the mouse', 'Transform', [], [...SEL, '!pose', '!camera-view'], { blender: ['KeyG'] }),
  act('toggleSpace', 'Switch between World and Local space', 'Transform', ['KeyX'], BUILD, { blender: ['Backslash'] }),
  act('togglePose', 'Pose mode', 'Transform', ['KeyK'], SEL),
  act('toggleSnapping', 'Snap to steps', 'Transform', ['KeyN'], BUILD),

  act('focus', 'Frame the selection', 'View', ['KeyF'], SEL),
  act('presets', 'Add from presets', 'View', ['KeyB'], BUILD),
  act('cameraView', 'Look through the camera', 'View', ['Space'], [...BUILD, '!playback-context']),
  act('togglePlay', 'Play or pause', 'View', ['Space'], ['playback-context', 'not-busy']),
  act('stats', 'Performance overlay', 'View', ['Backquote'], []),
  act('grid', 'Show or hide the grid', 'View', ['KeyH'], ['not-busy']),
  act('frameAll', 'Frame everything', 'View', ['KeyF'], [...BUILD, '!selection', '!camera-view']),
  act('viewHome', 'Reset the view', 'View', ['Home'], [...BUILD, '!playback-context', '!camera-view']),
  act('viewFront', 'Front view', 'View', ['Numpad1', 'Digit1'], [...BUILD, '!camera-view'], { blender: ['Numpad1'] }),
  act('viewBack', 'Back view', 'View', ['Mod+Numpad1', 'Alt+Digit1'], [...BUILD, '!camera-view'], { blender: ['Mod+Numpad1'] }),
  act('viewRight', 'Right view', 'View', ['Numpad3', 'Digit3'], [...BUILD, '!camera-view'], { blender: ['Numpad3'] }),
  act('viewLeft', 'Left view', 'View', ['Mod+Numpad3', 'Alt+Digit3'], [...BUILD, '!camera-view'], { blender: ['Mod+Numpad3'] }),
  act('viewTop', 'Top view', 'View', ['Numpad7', 'Digit7'], [...BUILD, '!camera-view'], { blender: ['Numpad7'] }),
  act('viewBottom', 'Bottom view', 'View', ['Mod+Numpad7', 'Alt+Digit7'], [...BUILD, '!camera-view'], { blender: ['Mod+Numpad7'] }),
  act('viewOrtho', 'Switch between perspective and orthographic', 'View', ['Numpad5', 'Digit5'], [...BUILD, '!camera-view'], { blender: ['Numpad5'] }),
  act('navHelp', 'Navigation help', 'View', [], []),
  act('displayMenu', 'Display menu', 'View', ['KeyZ'], []),
  act('displayWireToggle', 'Switch wireframe on or off', 'View', ['Shift+KeyZ'], []),
  act('displaySolid', 'Display solid', 'View', [], []),
  act('displayWire', 'Display wireframe', 'View', [], []),
  act('displaySolidWire', 'Display solid with wire', 'View', [], []),
  act('displayMaterial', 'Display material preview', 'View', [], []),
  act('displayBounds', 'Display bounding boxes', 'View', [], []),
  act('overlayAxes', 'Show or hide the axes', 'View', [], []),
  act('overlayLights', 'Show or hide light helpers', 'View', [], []),
  act('overlayCameras', 'Show or hide camera helpers', 'View', [], []),
  act('overlayOutline', 'Show or hide the selection outline', 'View', [], []),
  act('overlayBackface', 'Backface culling', 'View', [], []),
  act('displayAsInherit', 'Display as the viewport setting', 'View', [], ['build', 'selection']),
  act('displayAsWire', 'Display as wireframe', 'View', [], ['build', 'selection']),
  act('displayAsBounds', 'Display as bounding box', 'View', [], ['build', 'selection']),
  act('displayAsNoRender', 'Hide in render', 'View', [], ['build', 'selection']),

  act('escape', 'Back out one step', 'Selection', ['Escape'], ['not-busy']),
  act('deselect', 'Clear the selection', 'Selection', ['Mod+Alt+KeyA'], SEL, { blender: ['Alt+KeyA'] }),
  act('selectAll', 'Select all', 'Selection', ['Mod+KeyA'], BUILD, { blender: ['KeyA'] }),
  act('invertSelection', 'Invert the selection', 'Selection', ['Mod+KeyI'], BUILD, { blender: ['Mod+KeyI'] }),
  act('alignCamera', 'Align camera to view', 'View', ['Mod+Alt+Numpad0'], [...BUILD, '!camera-view'], { blender: ['Mod+Alt+Numpad0'] }),

  act('undo', 'Undo', 'Edit', ['Mod+KeyZ'], BUILD),
  act('redo', 'Redo', 'Edit', ['Mod+Shift+KeyZ', 'Mod+KeyY'], BUILD),
  act('copy', 'Copy', 'Edit', ['Mod+KeyC'], SEL),
  act('paste', 'Paste', 'Edit', ['Mod+KeyV'], BUILD),
  act('duplicate', 'Duplicate', 'Edit', ['Mod+KeyD'], [...SEL, '!pose'], { blender: ['Shift+KeyD'] }),
  act('delete', 'Delete', 'Edit', ['Delete', 'Backspace'], [...SEL, '!pose', '!timeline-selection']),
  act('group', 'Group', 'Edit', ['Mod+KeyG'], [...SEL, '!pose']),
  act('ungroup', 'Ungroup', 'Edit', ['Mod+Shift+KeyG'], [...SEL, '!pose']),

  act('save', 'Save scene', 'File', ['Mod+KeyS'], ['not-busy'], { allowWhileTyping: true }),
  act('saveCopy', 'Save a copy', 'File', ['Mod+Shift+KeyS'], ['not-busy'], { allowWhileTyping: true }),

  act('timelineToggle', 'Show or hide the timeline', 'Timeline', ['Shift+KeyT'], BUILD),
  act('keyframe', 'Key the transform', 'Timeline', ['KeyI'], [...SEL, 'timeline-open']),
  act('timelineDelete', 'Delete the picked key or clip', 'Timeline', ['Delete', 'Backspace'], [...BUILD, 'timeline-selection']),
  act('timelineStart', 'Go to the start', 'Timeline', ['Home'], ['playback-context', 'not-busy']),
  act('timelineEnd', 'Go to the end', 'Timeline', ['End'], ['playback-context', 'not-busy']),
  act('stepBack', 'Previous frame', 'Timeline', ['ArrowLeft'], [...BUILD, 'timeline-open']),
  act('stepForward', 'Next frame', 'Timeline', ['ArrowRight'], [...BUILD, 'timeline-open']),
  act('nudgeBack', 'Nudge the picked key or clip back one frame', 'Timeline', ['Alt+ArrowLeft'], [...BUILD, 'timeline-selection'], { blender: ['Alt+ArrowLeft'] }),
  act('nudgeForward', 'Nudge the picked key or clip forward one frame', 'Timeline', ['Alt+ArrowRight'], [...BUILD, 'timeline-selection'], { blender: ['Alt+ArrowRight'] }),
  act('nudgeBackTen', 'Nudge the picked key or clip back ten frames', 'Timeline', ['Alt+Shift+ArrowLeft'], [...BUILD, 'timeline-selection'], { blender: ['Alt+Shift+ArrowLeft'] }),
  act('nudgeForwardTen', 'Nudge the picked key or clip forward ten frames', 'Timeline', ['Alt+Shift+ArrowRight'], [...BUILD, 'timeline-selection'], { blender: ['Alt+Shift+ArrowRight'] }),
];

const BY_ID = new Map(SCENE_ACTIONS.map((a) => [a.id, a]));

export const sceneAction = (id: string): SceneAction | undefined => BY_ID.get(id);

export const HELD_CAMERA_ACTIONS: readonly string[] = SCENE_ACTIONS.filter((a) => a.held).map((a) => a.id);

export function sceneBindings(action: SceneAction, preset: 'standard' | 'blender'): readonly string[] {
  return preset === 'blender' && action.blender && action.blender.length ? action.blender : action.keys;
}

export function sceneConflicts(preset: 'standard' | 'blender'): Array<[string, string, string]> {
  const out: Array<[string, string, string]> = [];
  for (let i = 0; i < SCENE_ACTIONS.length; i++) {
    for (let j = i + 1; j < SCENE_ACTIONS.length; j++) {
      const a = SCENE_ACTIONS[i];
      const b = SCENE_ACTIONS[j];
      const shared = sceneBindings(a, preset).filter((k) => sceneBindings(b, preset).includes(k));
      if (shared.length && !exclusive(a.gate, b.gate)) out.push([a.id, b.id, shared[0]]);
    }
  }
  return out;
}

export interface ShortcutRegistry {
  define(def: ShortcutDef | readonly ShortcutDef[]): void;
  has(action: string): boolean;
}

export function defineSceneShortcuts(registry: ShortcutRegistry): string[] {
  const fresh: ShortcutDef[] = [];
  for (const a of SCENE_ACTIONS) {
    if (registry.has(a.id)) continue;
    fresh.push({
      action: a.id,
      surface: 'scene',
      keys: [...a.keys],
      blender: a.blender ? [...a.blender] : undefined,
      group: a.group,
      allowWhileTyping: a.allowWhileTyping === true,
    });
  }
  if (fresh.length) registry.define(fresh);
  return fresh.map((d) => d.action);
}
