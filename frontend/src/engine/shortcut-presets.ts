export type PresetId = 'standard' | 'blender' | 'maya';

export interface PresetInfo {
  id: PresetId;
  label: string;
  note: string;
}

export const PRESETS: ReadonlyArray<PresetInfo> = [
  { id: 'standard', label: 'FormCraft', note: 'The default keys: W A S D fly, T R G for the tools.' },
  {
    id: 'blender',
    label: 'Blender-like',
    note: 'G grabs with X, Y, Z axis lock, R rotates, S scales, Shift+A adds, X deletes, Z opens the display menu, Tab switches mode, N and T show panels, numpad sets the view.',
  },
  {
    id: 'maya',
    label: 'Maya/Unity-like',
    note: 'W moves, E rotates, R scales, F frames the selection, Alt-drag orbits, the camera flies on the numpad.',
  },
];

const FLY: Record<string, string[]> = {
  'scene.camForward': ['Numpad8', 'Digit8'],
  'scene.camBack': ['Numpad2', 'Digit2'],
  'scene.camLeft': ['Numpad4', 'Digit4'],
  'scene.camRight': ['Numpad6', 'Digit6'],
  'scene.camUp': ['Numpad9', 'Digit9'],
  'scene.camDown': ['Digit3'],
};

export const PRESET_KEYS: Readonly<Record<Exclude<PresetId, 'standard'>, Readonly<Record<string, readonly string[]>>>> = {
  blender: {
    'scene.grab': ['KeyG'],
    'scene.gizmoMove': ['Shift+KeyG'],
    'scene.gizmoRotate': ['KeyR'],
    'scene.gizmoScale': ['KeyS'],
    'scene.delete': ['KeyX', 'Delete', 'Backspace'],
    'scene.toggleSpace': ['Backslash'],
    'scene.presets': ['Shift+KeyA'],
    'scene.displayMenu': ['KeyZ'],
    'scene.displayWireToggle': ['Shift+KeyZ'],
    'scene.mode': ['Tab'],
    'scene.outliner': ['KeyN'],
    'scene.timelineToggle': ['KeyT'],
    'scene.toggleSnapping': ['Shift+Tab'],
    'scene.focus': ['NumpadDecimal', 'KeyF'],
  },
  maya: {
    ...FLY,
    'scene.gizmoMove': ['KeyW'],
    'scene.gizmoRotate': ['KeyE'],
    'scene.gizmoScale': ['KeyR'],
    'scene.focus': ['KeyF'],
    'scene.frameAll': ['KeyA'],
  },
};

export function presetKeys(preset: PresetId, action: string): readonly string[] | undefined {
  if (preset === 'standard') return undefined;
  return PRESET_KEYS[preset][action];
}
