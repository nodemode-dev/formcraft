import { q, setHidden } from '../dom';
import type { EditShell } from './skeleton';

const MIN_WIDTH = 1024;

export function mountIntro(shell: EditShell): { ready(): void } {
  const { root } = shell;
  const gate = q(root, '.fc-ed-gate');
  let waived = false;

  const narrow = (): boolean => root.clientWidth > 0 && root.clientWidth < MIN_WIDTH;

  const paint = (): void => {
    setHidden(gate, waived || !narrow());
  };

  q(gate, '[data-act="gate-continue"]').addEventListener('click', () => {
    waived = true;
    paint();
  });

  new ResizeObserver(paint).observe(root);
  return {
    ready(): void {
      paint();
    },
  };
}
