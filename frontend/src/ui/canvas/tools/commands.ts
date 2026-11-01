import { canvasActionOpen, canvasFacts, CANVAS_ACTIONS, type CanvasAction } from '../../../engine/canvas/actions';
import { commands, type Command } from '../../../engine/commands';
import type { CanvasContext } from '../context';

export function registerCanvasCommands(ctx: CanvasContext): () => void {
  const { store, tools, stage } = ctx;
  const facts = () =>
    canvasFacts(store, { editor: store.base !== null, maskModel: ctx.maskCapable(), tool: tools.tool, edit3dOpen: ctx.edit3dOpen(), busy: ctx.busy() });
  const open = (a: CanvasAction) => (): boolean => canvasActionOpen(a, facts());
  const editor = (): boolean => store.base !== null && !ctx.busy();
  const run: Record<string, () => void> = {
    'canvas.toolSelect': () => void tools.setTool('select'),
    'canvas.toolShape': () => tools.pressShape(),
    'canvas.toolBrush': () => void tools.setTool('brush'),
    'canvas.toolMask': () => void tools.setTool('mask'),
    'canvas.toolEraser': () => void tools.setTool('eraser'),
    'canvas.sizeUp': () => void tools.step(1),
    'canvas.sizeDown': () => void tools.step(-1),
    'canvas.delete': () => void store.delete(),
    'canvas.copy': () => void store.copy(),
    'canvas.paste': () => void store.paste(),
    'canvas.undo': () => void store.undo(),
    'canvas.redo': () => void store.redo(),
    'canvas.commit3d': () => ctx.commit3d?.(),
  };
  const list: Command[] = CANVAS_ACTIONS.map((a) => {
    const base: Command = { id: a.id, label: a.label, group: a.group, enabled: open(a), run: run[a.id] ?? (() => undefined) };
    if (a.tool) base.checked = () => tools.tool === a.tool;
    return base;
  });
  const firstImage = (): string | null => store.selectedNodes().find((n) => n.kind === 'image')?.id ?? null;
  const locked = (): boolean => store.selectedNodes().some((n) => n.locked);
  const picked = (): boolean => editor() && store.hasSelection;
  list.push(
    {
      id: 'canvas.removeBackground',
      label: 'Remove background',
      group: 'Edit',
      enabled: () => picked() && !!ctx.removeBackground && firstImage() !== null,
      run: () => {
        const id = firstImage();
        if (id) void ctx.removeBackground?.(id);
      },
    },
    {
      id: 'canvas.lock',
      label: () => (locked() ? 'Unlock' : 'Lock'),
      group: 'Edit',
      enabled: picked,
      run: () => void (locked() ? store.unlock() : store.lock()),
    },
    { id: 'canvas.toFront', label: 'Bring to front', group: 'Edit', enabled: picked, run: () => void store.toFront() },
    { id: 'canvas.moveUp', label: 'Bring forward', group: 'Edit', enabled: picked, run: () => void store.moveUp() },
    { id: 'canvas.moveDown', label: 'Send backward', group: 'Edit', enabled: picked, run: () => void store.moveDown() },
    { id: 'canvas.toBack', label: 'Send to back', group: 'Edit', enabled: picked, run: () => void store.toBack() },
    { id: 'canvas.duplicate', label: 'Duplicate', group: 'Edit', enabled: picked, run: () => void store.duplicate() },
    { id: 'canvas.fit', label: 'Fit canvas to screen', group: 'View', enabled: () => store.base !== null, run: () => stage.fit() },
  );
  const off = commands.register(list);
  const refresh = (): void => commands.refresh();
  const subs = [store.on('selection', refresh), store.on('history', refresh), tools.on('change', refresh)];
  return () => {
    off();
    for (const s of subs) s();
  };
}
