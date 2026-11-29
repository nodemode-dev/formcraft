import { BOARD_ACTIONS, actionOpen, boardAction, defineBoardShortcuts, type GateFacts } from '../../../engine/board/actions';
import type { BoardStore } from '../../../engine/board/store';
import { commands, type Command } from '../../../engine/commands';
import { shortcuts } from '../../../engine/shortcuts';
import { pickLibrary, pickUpload } from './add';
import { exportBoard } from './export';
import type { CanvasView } from './view';

export const CMD = {
  select: 'board.canvasSelect',
  lasso: 'board.canvasLasso',
  text: 'board.canvasText',
  selectAll: 'board.canvasSelectAll',
  clear: 'board.canvasClear',
  remove: 'board.canvasDelete',
  group: 'board.canvasGroup',
  ungroup: 'board.canvasUngroup',
  fit: 'board.canvasFit',
  reset: 'board.canvasReset',
  undo: 'board.canvasUndo',
  redo: 'board.canvasRedo',
  upload: 'board.canvasUpload',
  library: 'board.canvasLibrary',
  fitGrid: 'board.canvasFitGrid',
  pack: 'board.canvasPack',
  autoGroup: 'board.canvasAutoGroup',
  snapping: 'board.canvasSnapping',
  exportBoard: 'board.canvasExport',
  exportBoard2x: 'board.canvasExport2x',
  exportSelection: 'board.canvasExportSelection',
  alignLeft: 'board.canvasAlignLeft',
  alignCentre: 'board.canvasAlignCentre',
  alignRight: 'board.canvasAlignRight',
  alignTop: 'board.canvasAlignTop',
  alignMiddle: 'board.canvasAlignMiddle',
  alignBottom: 'board.canvasAlignBottom',
  distributeH: 'board.canvasDistributeH',
  distributeV: 'board.canvasDistributeV',
  lock: 'board.canvasLock',
  unlockAll: 'board.canvasUnlockAll',
  connect: 'board.canvasConnect',
  duplicate: 'board.canvasDuplicate',
} as const;

interface Active { view: CanvasView; host: HTMLElement; store: BoardStore }

let active: Active | null = null;
let registered = false;

export function setActive(a: Active | null): void {
  active = a;
  commands.refresh();
}

export function isLive(a: Active | null = active): boolean {
  return !!a && a.view.alive && a.host.isConnected && a.host.getClientRects().length > 0;
}

function facts(a: Active): GateFacts {
  const s = a.store;
  return { view: s.view, hasSelection: s.selection.size > 0, viewer: false, hasNodeSelection: s.nodeSelection.size > 0, canUndo: s.canUndo, canRedo: s.canRedo };
}

const RUN: Record<string, (v: CanvasView) => void> = {
  [CMD.select]: (v) => v.setTool('select'),
  [CMD.lasso]: (v) => v.setTool('lasso'),
  [CMD.text]: (v) => v.setTool('text'),
  [CMD.selectAll]: (v) => v.selectAll(),
  [CMD.clear]: (v) => v.clearSelection(),
  [CMD.remove]: (v) => v.deleteSelection(),
  [CMD.group]: (v) => v.group(),
  [CMD.ungroup]: (v) => v.ungroup(),
  [CMD.fit]: (v) => v.fit(),
  [CMD.reset]: (v) => v.resetView(),
  [CMD.undo]: (v) => v.undo(),
  [CMD.redo]: (v) => v.redo(),
  [CMD.upload]: (v) => pickUpload(v),
  [CMD.library]: (v) => void pickLibrary(v),
  [CMD.fitGrid]: (v) => v.fitToGrid(),
  [CMD.pack]: (v) => v.pack(),
  [CMD.autoGroup]: (v) => v.autoGroup(),
  [CMD.snapping]: (v) => v.toggleSnapping(),
  [CMD.exportBoard]: (v) => void exportBoard(v, 1, false),
  [CMD.exportBoard2x]: (v) => void exportBoard(v, 2, false),
  [CMD.exportSelection]: (v) => void exportBoard(v, 2, true),
  [CMD.alignLeft]: (v) => v.align('left'),
  [CMD.alignCentre]: (v) => v.align('centre'),
  [CMD.alignRight]: (v) => v.align('right'),
  [CMD.alignTop]: (v) => v.align('top'),
  [CMD.alignMiddle]: (v) => v.align('middle'),
  [CMD.alignBottom]: (v) => v.align('bottom'),
  [CMD.distributeH]: (v) => v.distribute('h'),
  [CMD.distributeV]: (v) => v.distribute('v'),
  [CMD.lock]: (v) => v.toggleLock(),
  [CMD.unlockAll]: (v) => v.unlockAll(),
  [CMD.connect]: (v) => v.connect(),
  [CMD.duplicate]: (v) => v.duplicate(),
};

const ALIGNS: readonly string[] = [CMD.alignLeft, CMD.alignCentre, CMD.alignRight, CMD.alignTop, CMD.alignMiddle, CMD.alignBottom];

const EXTRA: Record<string, { label: string; checked?: (v: CanvasView) => boolean; ready?: (v: CanvasView) => boolean }> = {
  [CMD.upload]: { label: 'Upload pictures or videos' },
  [CMD.library]: { label: 'Pick from the library' },
  [CMD.fitGrid]: { label: 'Snap items to the grid', ready: (v) => v.nodes().length > 0 },
  [CMD.pack]: { label: 'Pack as a collage', ready: (v) => v.layoutReady() },
  [CMD.autoGroup]: { label: 'Group nearby items', ready: (v) => v.layoutReady() },
  [CMD.snapping]: { label: 'Snapping', checked: (v) => v.port.snapping() },
  [CMD.exportBoard]: { label: 'Export the board as a picture', ready: (v) => v.nodes().length > 0 },
  [CMD.exportBoard2x]: { label: 'Export the board at double size', ready: (v) => v.nodes().length > 0 },
};

const READY: Record<string, (v: CanvasView) => boolean> = {
  [CMD.group]: (v) => v.canGroup(),
  [CMD.ungroup]: (v) => v.canUngroup(),
  ...Object.fromEntries(ALIGNS.map((id) => [id, (v: CanvasView) => v.topSelection().length >= 2])),
  [CMD.distributeH]: (v) => v.topSelection().length >= 3,
  [CMD.distributeV]: (v) => v.topSelection().length >= 3,
  [CMD.connect]: (v) => v.topSelection().length >= 2,
  [CMD.lock]: (v) => v.topSelection().length > 0,
  [CMD.duplicate]: (v) => v.topSelection().length > 0,
  [CMD.unlockAll]: (v) => v.hasLocked(),
};

export function registerCanvasCommands(): void {
  if (registered) return;
  registered = true;
  defineBoardShortcuts(shortcuts);
  const list: Command[] = [];
  for (const id of Object.keys(RUN)) {
    if (commands.get(id)) continue;
    const def = boardAction(id);
    const extra = EXTRA[id];
    list.push({
      id,
      label: def?.label ?? extra?.label ?? id,
      group: 'Board canvas',
      enabled: () => {
        if (!active || !isLive(active)) return false;
        if (def && !actionOpen(def, facts(active))) return false;
        if (extra?.ready && !extra.ready(active.view)) return false;
        if (READY[id] && !READY[id](active.view)) return false;
        return true;
      },
      checked: extra?.checked ? () => !!active && extra.checked!(active.view) : undefined,
      run: () => {
        if (active) RUN[id](active.view);
      },
    });
  }
  if (list.length) commands.register(list);
}

export const canvasActionIds = (): string[] => BOARD_ACTIONS.filter((a) => a.id.startsWith('board.canvas')).map((a) => a.id);
