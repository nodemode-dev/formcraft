import { studios } from '../../engine/studios';
import { q, setHidden, setText } from '../dom';
import { t } from '../i18n';
import type { EditShell } from './skeleton';

const SEEN_KEY = 'formcraft.edit.onboarded';
const MIN_WIDTH = 1024;

const STEPS: readonly (readonly [string, string])[] = [
  ['Bring in your media', 'Add video, pictures and sound from the Media tab, or drop files onto the window. Everything you add also lands in the library.'],
  ['Arrange it on the timeline', 'Drag clips onto tracks, pull their ends to trim, and press S to cut at the playhead. Every change can be undone.'],
  ['Finish and export', 'Press Export to make an MP4 or WebM file. Save it to disk, add it to the library, or do both.'],
];

function seen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, '1');
  } catch {
    return;
  }
}

export function mountIntro(shell: EditShell): { ready(): void } {
  const { root } = shell;
  const gate = q(root, '.fc-ed-gate');
  const board = q(root, '.fc-ed-onboard');
  const title = q(board, '.fc-ed-card-title');
  const text = q(board, '.fc-ed-ob-text');
  const dots = Array.from(board.querySelectorAll<HTMLElement>('.fc-ed-dots span'));
  const back = q<HTMLButtonElement>(board, '[data-act="ob-back"]');
  const next = q<HTMLButtonElement>(board, '[data-act="ob-next"]');
  const skip = q<HTMLButtonElement>(board, '[data-act="ob-skip"]');

  let waived = false;
  let loaded = false;
  let done = seen();
  let step = 0;

  const narrow = (): boolean => root.clientWidth > 0 && root.clientWidth < MIN_WIDTH;
  const active = (): boolean => studios.rootOf(studios.active) === 'edit';

  const paintStep = (): void => {
    const [head, body] = STEPS[step];
    setText(title, t(head));
    setText(text, t(body));
    dots.forEach((d, i) => d.classList.toggle('is-on', i === step));
    setHidden(back, step === 0);
    setText(next, t(step === STEPS.length - 1 ? 'Done' : 'Next'));
    setHidden(skip, step === STEPS.length - 1);
  };

  const paint = (): void => {
    const blocked = !waived && narrow();
    setHidden(gate, !blocked);
    const showBoard = loaded && !done && !blocked && active();
    if (showBoard && board.hidden) {
      step = 0;
      paintStep();
    }
    setHidden(board, !showBoard);
    if (showBoard && !board.contains(document.activeElement)) next.focus({ preventScroll: true });
  };

  const finish = (): void => {
    done = true;
    markSeen();
    paint();
  };

  q(gate, '[data-act="gate-continue"]').addEventListener('click', () => {
    waived = true;
    paint();
  });
  next.addEventListener('click', () => {
    if (step >= STEPS.length - 1) {
      finish();
      return;
    }
    step++;
    paintStep();
  });
  back.addEventListener('click', () => {
    step = Math.max(0, step - 1);
    paintStep();
  });
  skip.addEventListener('click', finish);
  board.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    finish();
  });

  new ResizeObserver(paint).observe(root);
  studios.on('active', paint);
  return {
    ready(): void {
      loaded = true;
      paint();
    },
  };
}
