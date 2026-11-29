import { canvasActionOpen, canvasFacts, CANVAS_ACTIONS, type CanvasAction } from '../../../engine/canvas/actions';
import { commands, type Command } from '../../../engine/commands';
import type { CanvasContext } from '../context';
import { copyCanvas, exportCanvas } from './export';
import { mergeDown, mergeVisible } from './merge';
import { t } from '../../i18n';

export function registerCanvasCommands(ctx: CanvasContext): () => void {
  const { store, tools, stage } = ctx;
  const facts = () =>
    canvasFacts(store, { editor: store.base !== null, maskModel: ctx.maskCapable(), tool: tools.tool, edit3dOpen: ctx.edit3dOpen(), busy: ctx.busy(), region: ctx.edit?.region.active ?? false });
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
    'canvas.fit': () => stage.fit(),
    'canvas.zoom100': () => stage.setZoom(1),
    'canvas.exportPng': () => void exportCanvas(ctx, 'png'),
    'canvas.copyImage': () => void copyCanvas(ctx),
    'canvas.toolText': () => void tools.setTool('text'),
    'canvas.toolEyedropper': () => void tools.setTool('eyedropper'),
    'canvas.toolCrop': () => void tools.setTool('crop'),
    'canvas.toolMarquee': () => void tools.setTool('marquee'),
    'canvas.toolLasso': () => void tools.setTool('lasso'),
    'canvas.cropApply': () => {
      ctx.edit?.crop.apply();
      tools.setTool('select');
    },
    'canvas.cropCancel': () => void tools.setTool('select'),
    'canvas.regionFill': () => void ctx.edit?.region.fill(tools.brushColour),
    'canvas.regionClear': () => void ctx.edit?.region.erase(),
    'canvas.regionInvert': () => ctx.edit?.region.invert(),
    'canvas.regionMask': () => {
      if (ctx.edit?.region.toMask() && !ctx.maskCapable()) {
        ctx.toast(t('Added to the mask. Pick a model that can inpaint to see and use it.'), 'info', { key: 'canvas-mask-model' });
      }
    },
    'canvas.regionNone': () => ctx.edit?.region.clear(),
    'canvas.group': () => void store.groupNodes(),
    'canvas.ungroup': () => void store.ungroup(),
    'canvas.mergeDown': () => void mergeDown(ctx),
    'canvas.mergeVisible': () => void mergeVisible(ctx),
    'canvas.flipH': () => void store.flip('x'),
    'canvas.flipV': () => void store.flip('y'),
    'canvas.toggleRail': () => tools.setRail(!tools.railOpen),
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
    { id: 'canvas.exportJpeg', label: 'Export as JPEG', group: 'Edit', enabled: editor, run: () => void exportCanvas(ctx, 'jpeg') },
    { id: 'canvas.exportWebp', label: 'Export as WebP', group: 'Edit', enabled: editor, run: () => void exportCanvas(ctx, 'webp') },
    { id: 'canvas.exportPng2x', label: 'Export as PNG at double size', group: 'Edit', enabled: editor, run: () => void exportCanvas(ctx, 'png', { scale: 2 }) },
    { id: 'canvas.exportPngHalf', label: 'Export as PNG at half size', group: 'Edit', enabled: editor, run: () => void exportCanvas(ctx, 'png', { scale: 0.5 }) },
    { id: 'canvas.exportSelection', label: 'Export the selection as PNG', group: 'Edit', enabled: picked, run: () => void exportCanvas(ctx, 'png', { selection: true }) },
    { id: 'canvas.copySelection', label: 'Copy the selection as a picture', group: 'Edit', enabled: picked, run: () => void copyCanvas(ctx, { selection: true }) },
  );
  const off = commands.register(list);
  const refresh = (): void => commands.refresh();
  const subs = [store.on('selection', refresh), store.on('history', refresh), tools.on('change', refresh)];
  queueMicrotask(() => {
    const off2 = ctx.edit?.region.on(refresh);
    if (off2) subs.push(off2);
  });
  return () => {
    off();
    for (const s of subs) s();
  };
}
