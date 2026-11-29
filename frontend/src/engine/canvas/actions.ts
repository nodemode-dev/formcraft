import type { ShortcutDef } from '../shortcuts';
import type { CanvasTool } from './types';

export type CanvasGate = 'editor' | 'selection' | 'can-undo' | 'can-redo' | 'mask-model' | 'sized-tool' | 'edit3d' | 'not-busy' | 'region' | 'crop';
export type CanvasGateTerm = CanvasGate | `!${CanvasGate}`;
export type CanvasGroup = 'Tools' | 'Edit' | 'View';

export interface CanvasAction {
  id: string;
  label: string;
  group: CanvasGroup;
  keys: readonly string[];
  blender?: readonly string[];
  gate: readonly CanvasGateTerm[];
  tool?: CanvasTool;
  allowWhileTyping?: boolean;
}

export interface CanvasGateFacts {
  editor: boolean;
  hasSelection: boolean;
  canUndo: boolean;
  canRedo: boolean;
  maskModel: boolean;
  tool: CanvasTool;
  edit3dOpen: boolean;
  busy: boolean;
  region?: boolean;
}

export interface CanvasGateSource {
  hasSelection: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

export interface CanvasUiFacts {
  editor: boolean;
  maskModel: boolean;
  tool: CanvasTool;
  edit3dOpen: boolean;
  busy: boolean;
  region?: boolean;
}

export function canvasFacts(store: CanvasGateSource, ui: CanvasUiFacts): CanvasGateFacts {
  return { ...ui, hasSelection: store.hasSelection, canUndo: store.canUndo, canRedo: store.canRedo };
}

function holds(gate: CanvasGate, f: CanvasGateFacts): boolean {
  switch (gate) {
    case 'editor':
      return f.editor;
    case 'selection':
      return f.hasSelection;
    case 'can-undo':
      return f.canUndo;
    case 'can-redo':
      return f.canRedo;
    case 'mask-model':
      return f.maskModel;
    case 'sized-tool':
      return f.tool === 'brush' || f.tool === 'eraser' || f.tool === 'mask';
    case 'edit3d':
      return f.edit3dOpen;
    case 'not-busy':
      return !f.busy;
    case 'region':
      return f.region === true;
    case 'crop':
      return f.tool === 'crop';
  }
}

export function canvasGateOpen(term: CanvasGateTerm, facts: CanvasGateFacts): boolean {
  return term.startsWith('!') ? !holds(term.slice(1) as CanvasGate, facts) : holds(term as CanvasGate, facts);
}

const EDIT: readonly CanvasGateTerm[] = ['editor', 'not-busy'];

const act = (
  id: string, label: string, group: CanvasGroup, keys: readonly string[], gate: readonly CanvasGateTerm[],
  extra: { tool?: CanvasTool; allowWhileTyping?: boolean } = {},
): CanvasAction => ({ id: `canvas.${id}`, label, group, keys, blender: keys, gate, ...extra });

export const CANVAS_ACTIONS: readonly CanvasAction[] = [
  act('toolSelect', 'Select tool', 'Tools', ['Digit1'], EDIT, { tool: 'select' }),
  act('toolShape', 'Shape tool (repeat to cycle)', 'Tools', ['Digit2'], EDIT, { tool: 'shape' }),
  act('toolBrush', 'Brush tool', 'Tools', ['Digit3'], EDIT, { tool: 'brush' }),
  act('toolMask', 'Mask tool', 'Tools', ['Digit4'], [...EDIT, 'mask-model'], { tool: 'mask' }),
  act('toolEraser', 'Eraser tool', 'Tools', ['Digit5'], EDIT, { tool: 'eraser' }),
  act('sizeUp', 'Size up', 'Tools', ['Mod+Equal', 'Mod+NumpadAdd'], [...EDIT, 'sized-tool']),
  act('sizeDown', 'Size down', 'Tools', ['Mod+Minus', 'Mod+NumpadSubtract'], [...EDIT, 'sized-tool']),
  act('delete', 'Delete selection', 'Edit', ['Delete', 'Backspace'], [...EDIT, 'selection']),
  act('copy', 'Copy', 'Edit', ['Mod+KeyC'], [...EDIT, 'selection']),
  act('paste', 'Paste', 'Edit', ['Mod+KeyV'], EDIT),
  act('undo', 'Undo', 'Edit', ['Mod+KeyZ'], [...EDIT, 'can-undo']),
  act('redo', 'Redo', 'Edit', ['Mod+Shift+KeyZ', 'Mod+KeyY'], [...EDIT, 'can-redo']),
  act('commit3d', 'Commit Edit 3D', 'View', ['Escape'], ['editor', 'edit3d'], { allowWhileTyping: true }),
  act('fit', 'Fit canvas to screen', 'View', ['Mod+Digit0', 'Mod+Numpad0'], ['editor']),
  act('zoom100', 'Zoom to 100 percent', 'View', ['Mod+Digit1', 'Mod+Numpad1'], ['editor']),
  act('exportPng', 'Export as PNG', 'Edit', ['Mod+Shift+KeyE'], EDIT),
  act('copyImage', 'Copy canvas image', 'Edit', ['Mod+Shift+KeyC'], EDIT),
  act('toolText', 'Text tool', 'Tools', ['KeyT'], EDIT, { tool: 'text' }),
  act('toolEyedropper', 'Eyedropper', 'Tools', ['KeyI'], EDIT, { tool: 'eyedropper' }),
  act('toolCrop', 'Crop and canvas size', 'Tools', ['KeyC'], EDIT, { tool: 'crop' }),
  act('toolMarquee', 'Rectangle selection', 'Tools', ['KeyM'], EDIT, { tool: 'marquee' }),
  act('toolLasso', 'Lasso selection', 'Tools', ['KeyL'], EDIT, { tool: 'lasso' }),
  act('cropApply', 'Apply crop', 'Edit', ['Enter', 'NumpadEnter'], [...EDIT, 'crop', '!edit3d']),
  act('cropCancel', 'Cancel crop', 'Edit', ['Escape'], [...EDIT, 'crop', '!edit3d']),
  act('regionFill', 'Fill the selection', 'Edit', ['Alt+Backspace', 'Alt+Delete'], [...EDIT, 'region']),
  act('regionClear', 'Clear the selection', 'Edit', ['Shift+Backspace', 'Shift+Delete'], [...EDIT, 'region']),
  act('regionInvert', 'Invert the selection', 'Edit', ['Mod+Shift+KeyI'], EDIT),
  act('regionMask', 'Selection to mask', 'Edit', ['KeyQ'], [...EDIT, 'region']),
  act('regionNone', 'Deselect', 'Edit', ['Mod+KeyD'], [...EDIT, 'region']),
  act('group', 'Group', 'Edit', ['Mod+KeyG'], [...EDIT, 'selection']),
  act('ungroup', 'Ungroup', 'Edit', ['Mod+Shift+KeyG'], [...EDIT, 'selection']),
  act('mergeDown', 'Merge down', 'Edit', ['Mod+KeyE'], [...EDIT, 'selection']),
  act('mergeVisible', 'Merge visible', 'Edit', ['Mod+Alt+KeyE'], EDIT),
  act('flipH', 'Flip horizontal', 'Edit', ['Shift+KeyH'], [...EDIT, 'selection']),
  act('flipV', 'Flip vertical', 'Edit', ['Shift+KeyV'], [...EDIT, 'selection']),
  act('toggleRail', 'Show or hide the tool rail', 'View', ['Mod+Backslash'], ['editor']),
];

const BY_ID = new Map(CANVAS_ACTIONS.map((a) => [a.id, a]));

export const canvasAction = (id: string): CanvasAction | undefined => BY_ID.get(id);

export function canvasActionOpen(action: CanvasAction | string, facts: CanvasGateFacts): boolean {
  const def = typeof action === 'string' ? canvasAction(action) : action;
  return !!def && def.gate.every((t) => canvasGateOpen(t, facts));
}

export function canvasExclusive(a: readonly CanvasGateTerm[], b: readonly CanvasGateTerm[]): boolean {
  return a.some((x) => b.some((y) => x === `!${y}` || y === `!${x}`));
}

export function canvasBindings(action: CanvasAction, preset: 'standard' | 'blender'): readonly string[] {
  return preset === 'blender' && action.blender && action.blender.length ? action.blender : action.keys;
}

export interface CanvasShortcutRegistry {
  define(def: ShortcutDef | readonly ShortcutDef[]): void;
  has(action: string): boolean;
}

export function defineCanvasShortcuts(registry: CanvasShortcutRegistry): string[] {
  const fresh: ShortcutDef[] = [];
  for (const a of CANVAS_ACTIONS) {
    if (registry.has(a.id)) continue;
    fresh.push({
      action: a.id,
      surface: 'canvas',
      keys: [...a.keys],
      blender: a.blender ? [...a.blender] : undefined,
      group: a.group,
      allowWhileTyping: a.allowWhileTyping === true,
    });
  }
  if (fresh.length) registry.define(fresh);
  return fresh.map((d) => d.action);
}
