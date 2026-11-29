import { boardAction } from '../../../engine/board/actions';
import { commands, type Command } from '../../../engine/commands';
import { t } from '../../i18n';
import type { BoardContext } from '../context';
import type { Adder } from '../grid/add';
import type { GridView } from '../grid/grid';
import type { Inspector } from '../inspector/inspector';
import type { Present } from '../present/present';
import { makePrompt, useAsReference } from './reference';

export interface CommandParts {
  ctx: BoardContext;
  grid: GridView;
  adder: Adder;
  inspector: Inspector;
  present: Present;
  active(): boolean;
}

export function registerBoardCommands(p: CommandParts): () => void {
  const { ctx, grid, adder, inspector, present } = p;
  const s = ctx.store;
  const viewer = (): boolean => inspector.isOpen || present.isOpen;
  const inGrid = (): boolean => p.active() && s.view === 'grid' && !viewer();
  const make = (id: string, run: () => void, enabled: () => boolean, checked?: () => boolean): Command => {
    const def = boardAction(id);
    const c: Command = { id, label: () => t(def?.label ?? id), group: def?.group ?? 'Board', run, enabled };
    if (checked) c.checked = checked;
    return c;
  };
  const targets = (): string[] => grid.targets();
  const list: Command[] = [
    make(
      'board.escape',
      () => {
        if (present.isOpen) present.close();
        else if (inspector.isOpen) inspector.close();
        else if (grid.editing) grid.cancelEdit();
        else s.clearSelection();
      },
      () => p.active() && s.view === 'grid' && (viewer() || grid.editing || s.selection.size > 0),
    ),
    make('board.delete', () => void s.removeItems(targets()), () => inGrid() && !grid.editing && targets().length > 0),
    make('board.selectAll', () => s.select(s.visible().map((i) => i.id)), () => inGrid() && s.visible().length > 0),
    make('board.pick', () => void s.setRating(targets(), 5), () => inGrid() && targets().length > 0),
    make('board.viewerPrev', () => (present.isOpen ? present.step(-1) : inspector.step(-1)), () => p.active() && viewer()),
    make('board.viewerNext', () => (present.isOpen ? present.step(1) : inspector.step(1)), () => p.active() && viewer()),
    make('board.present', () => present.open(), () => p.active() && !viewer()),
    make('board.viewGrid', () => s.setView('grid'), () => p.active() && !viewer(), () => s.view === 'grid'),
    make('board.viewCanvas', () => s.setView('canvas'), () => p.active() && !viewer(), () => s.view === 'canvas'),
    make('board.addNote', () => adder.addNote(), inGrid),
    make('board.newSection', () => void s.addSection(t('New section')), inGrid),
    make(
      'board.useReference',
      () => useAsReference(targets().map((id) => s.item(id)).filter((x): x is NonNullable<typeof x> => !!x)),
      () => inGrid() && targets().length > 0,
    ),
    make('board.undo', () => void s.undo(), () => inGrid() && !grid.editing && s.canUndo),
    make('board.redo', () => void s.redo(), () => inGrid() && !grid.editing && s.canRedo),
    make('board.makePrompt', () => makePrompt(s), () => p.active() && !viewer()),
  ];
  for (let n = 0; n <= 5; n++) list.push(make(`board.rate${n}`, () => void s.setRating(targets(), n), () => inGrid() && targets().length > 0));
  return commands.register(list);
}
