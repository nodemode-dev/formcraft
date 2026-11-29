import { PopupMenu } from '../../menu';
import type { CanvasContext } from '../context';

const LOCKED = ['canvas.lock'];
const FULL = [
  'canvas.removeBackground',
  'canvas.lock',
  '-',
  'canvas.toFront',
  'canvas.moveUp',
  'canvas.moveDown',
  'canvas.toBack',
  '-',
  'canvas.duplicate',
  'canvas.delete',
  '-',
  'canvas.group',
  'canvas.ungroup',
  'canvas.mergeDown',
  'canvas.flipH',
  'canvas.flipV',
  '-',
  'canvas.exportSelection',
  'canvas.copySelection',
];

export const EXPORT_ITEMS = [
  'canvas.exportPng',
  'canvas.exportJpeg',
  'canvas.exportWebp',
  '-',
  'canvas.exportPngHalf',
  'canvas.exportPng2x',
  'canvas.exportSelection',
  '-',
  'canvas.copyImage',
  'canvas.copySelection',
];

export function createContextMenu(ctx: CanvasContext): (x: number, y: number) => void {
  let menu: PopupMenu | null = null;
  return (x, y) => {
    if (!ctx.store.hasSelection) return;
    if (!menu) {
      const made = new PopupMenu(null, true);
      made.panel.classList.add('fc-cv-menu');
      made.panel.addEventListener('keydown', (e) => {
        const entries = made.items();
        const at = entries.indexOf(document.activeElement as HTMLButtonElement);
        const go = (i: number): void => entries[(i + entries.length) % entries.length]?.focus();
        if (e.key === 'ArrowDown') go(at + 1);
        else if (e.key === 'ArrowUp') go(at < 0 ? -1 : at - 1);
        else if (e.key === 'Escape') made.close();
        else return;
        e.preventDefault();
        e.stopPropagation();
      });
      menu = made;
    }
    const m = menu;
    const locked = ctx.store.selectedNodes().some((n) => n.locked);
    m.onClose = () => ctx.stage.view.focus({ preventScroll: true });
    m.setItems(locked ? LOCKED : FULL);
    m.openAt(x, y);
    m.panel.focus();
  };
}
