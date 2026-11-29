import type { ShortcutDef } from '../shortcuts';
import type { BoardView } from './types';

export type BoardGate = 'grid' | 'canvas' | 'selection' | 'viewer' | 'node-selection' | 'can-undo' | 'can-redo';

export type GateTerm = BoardGate | `!${BoardGate}`;

export type BoardGroup = 'Selection' | 'Rating' | 'Edit' | 'View' | 'Tools' | 'Arrange';

export interface BoardAction {
  id: string;
  label: string;
  group: BoardGroup;
  keys: readonly string[];
  blender?: readonly string[];
  gate: readonly GateTerm[];
  allowWhileTyping?: boolean;
}

export interface GateFacts {
  view: BoardView;
  hasSelection: boolean;
  viewer: boolean;
  hasNodeSelection: boolean;
  canUndo: boolean;
  canRedo: boolean;
}

function holds(gate: BoardGate, f: GateFacts): boolean {
  switch (gate) {
    case 'grid':
      return f.view === 'grid';
    case 'canvas':
      return f.view === 'canvas';
    case 'selection':
      return f.hasSelection;
    case 'viewer':
      return f.viewer;
    case 'node-selection':
      return f.hasNodeSelection;
    case 'can-undo':
      return f.canUndo;
    case 'can-redo':
      return f.canRedo;
  }
}

export function gateOpen(term: GateTerm, facts: GateFacts): boolean {
  return term.startsWith('!') ? !holds(term.slice(1) as BoardGate, facts) : holds(term as BoardGate, facts);
}

export function actionOpen(action: BoardAction | string, facts: GateFacts): boolean {
  const def = typeof action === 'string' ? boardAction(action) : action;
  return !!def && def.gate.every((t) => gateOpen(t, facts));
}

const GRID: readonly GateTerm[] = ['grid', '!viewer'];
const SEL: readonly GateTerm[] = ['grid', '!viewer', 'selection'];
const CANVAS: readonly GateTerm[] = ['canvas', '!viewer'];

const act = (
  id: string, label: string, group: BoardGroup, keys: readonly string[], gate: readonly GateTerm[],
  extra: { blender?: readonly string[]; allowWhileTyping?: boolean } = {},
): BoardAction => ({ id: `board.${id}`, label, group, keys, gate, ...extra });

const digits = (n: number): string[] => [`Digit${n}`, `Numpad${n}`];

export const BOARD_ACTIONS: readonly BoardAction[] = [
  act('escape', 'Close the viewer or clear the selection', 'Selection', ['Escape'], ['grid']),
  act('delete', 'Delete the selected cards', 'Edit', ['Delete', 'Backspace'], SEL),
  act('rate0', 'Clear the rating', 'Rating', digits(0), SEL),
  act('rate1', 'Rate 1', 'Rating', digits(1), SEL),
  act('rate2', 'Rate 2', 'Rating', digits(2), SEL),
  act('rate3', 'Rate 3', 'Rating', digits(3), SEL),
  act('rate4', 'Rate 4', 'Rating', digits(4), SEL),
  act('rate5', 'Rate 5', 'Rating', digits(5), SEL),
  act('pick', 'Pick (rate 5)', 'Rating', ['KeyP'], SEL),
  act('selectAll', 'Select every visible card', 'Selection', ['Mod+KeyA'], GRID),
  act('viewerPrev', 'Previous card in the viewer', 'View', ['ArrowLeft'], ['viewer']),
  act('viewerNext', 'Next card in the viewer', 'View', ['ArrowRight', 'Space'], ['viewer']),
  act('present', 'Present the board', 'View', ['Shift+KeyP'], ['!viewer']),
  act('viewGrid', 'Show the grid', 'View', [], ['!viewer']),
  act('viewCanvas', 'Show the canvas', 'View', [], ['!viewer']),
  act('addNote', 'Add a note', 'Edit', ['Shift+KeyN'], GRID),
  act('newSection', 'New section', 'Edit', [], GRID),
  act('useReference', 'Use the selected images as references', 'Edit', ['Shift+KeyR'], SEL),
  act('undo', 'Undo', 'Edit', ['Mod+KeyZ'], [...GRID, 'can-undo']),
  act('redo', 'Redo', 'Edit', ['Mod+Shift+KeyZ', 'Mod+KeyY'], [...GRID, 'can-redo']),
  act('makePrompt', 'Make a prompt from the board', 'Edit', [], ['!viewer']),
  act('canvasExport', 'Export the board as a picture', 'Edit', ['Mod+Shift+KeyE'], CANVAS),
  act('canvasExport2x', 'Export the board at double size', 'Edit', [], CANVAS),
  act('canvasExportSelection', 'Export the selection as a picture', 'Edit', [], [...CANVAS, 'node-selection']),
  act('canvasSelect', 'Select tool', 'Tools', ['KeyV'], CANVAS),
  act('canvasLasso', 'Lasso tool', 'Tools', ['KeyL'], CANVAS),
  act('canvasText', 'Text tool', 'Tools', ['KeyT'], CANVAS),
  act('canvasSelectAll', 'Select all', 'Selection', ['Mod+KeyA'], CANVAS, { blender: ['KeyA'] }),
  act('canvasClear', 'Clear the selection', 'Selection', ['Escape'], CANVAS),
  act('canvasDelete', 'Delete', 'Edit', ['Delete', 'Backspace'], [...CANVAS, 'node-selection'], { blender: ['KeyX', 'Delete'] }),
  act('canvasGroup', 'Group', 'Arrange', ['Mod+KeyG'], [...CANVAS, 'node-selection']),
  act('canvasUngroup', 'Ungroup', 'Arrange', ['Mod+Shift+KeyG'], [...CANVAS, 'node-selection']),
  act('canvasFit', 'Zoom to fit', 'View', ['Shift+Digit1'], CANVAS, { blender: ['Home'] }),
  act('canvasReset', 'Reset zoom and pan', 'View', ['Mod+Digit0'], CANVAS),
  act('canvasUndo', 'Undo', 'Edit', ['Mod+KeyZ'], [...CANVAS, 'can-undo']),
  act('canvasRedo', 'Redo', 'Edit', ['Mod+Shift+KeyZ', 'Mod+KeyY'], [...CANVAS, 'can-redo']),
  act('canvasAlignLeft', 'Align left edges', 'Arrange', ['Alt+KeyA'], [...CANVAS, 'node-selection']),
  act('canvasAlignCentre', 'Align centres', 'Arrange', ['Alt+KeyH'], [...CANVAS, 'node-selection']),
  act('canvasAlignRight', 'Align right edges', 'Arrange', ['Alt+KeyD'], [...CANVAS, 'node-selection']),
  act('canvasAlignTop', 'Align top edges', 'Arrange', ['Alt+KeyW'], [...CANVAS, 'node-selection']),
  act('canvasAlignMiddle', 'Align middles', 'Arrange', ['Alt+KeyV'], [...CANVAS, 'node-selection']),
  act('canvasAlignBottom', 'Align bottom edges', 'Arrange', ['Alt+KeyS'], [...CANVAS, 'node-selection']),
  act('canvasDistributeH', 'Distribute horizontally', 'Arrange', ['Alt+Shift+KeyH'], [...CANVAS, 'node-selection']),
  act('canvasDistributeV', 'Distribute vertically', 'Arrange', ['Alt+Shift+KeyV'], [...CANVAS, 'node-selection']),
  act('canvasLock', 'Lock or unlock the selection', 'Arrange', ['Mod+KeyL'], [...CANVAS, 'node-selection']),
  act('canvasUnlockAll', 'Unlock everything', 'Arrange', [], CANVAS),
  act('canvasConnect', 'Connect with an arrow', 'Arrange', ['Shift+KeyC'], [...CANVAS, 'node-selection']),
  act('canvasDuplicate', 'Duplicate', 'Edit', ['Mod+KeyD'], [...CANVAS, 'node-selection'], { blender: ['Shift+KeyD'] }),
  act('extractPalette', 'Extract palette', 'Edit', [], ['!viewer']),
  act('sendCanvas', 'Send to Canvas', 'Edit', [], ['!viewer']),
  act('sendScene', 'Send to Scene', 'Edit', [], ['!viewer']),
  act('sendEdit', 'Send to Edit', 'Edit', [], ['!viewer']),
  act('exportMedia', 'Export all media to a folder', 'Edit', [], ['!viewer']),
];

const BY_ID = new Map(BOARD_ACTIONS.map((a) => [a.id, a]));

export const boardAction = (id: string): BoardAction | undefined => BY_ID.get(id);

export interface ShortcutRegistry {
  define(def: ShortcutDef | readonly ShortcutDef[]): void;
  has(action: string): boolean;
}

export function defineBoardShortcuts(registry: ShortcutRegistry): string[] {
  const fresh: ShortcutDef[] = [];
  for (const a of BOARD_ACTIONS) {
    if (registry.has(a.id)) continue;
    fresh.push({
      action: a.id,
      surface: 'board',
      keys: [...a.keys],
      blender: a.blender ? [...a.blender] : undefined,
      group: a.group,
      allowWhileTyping: a.allowWhileTyping === true,
    });
  }
  if (fresh.length) registry.define(fresh);
  return fresh.map((d) => d.action);
}
