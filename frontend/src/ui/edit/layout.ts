import { setAttr, setStyleVar } from '../dom';
import type { EditShell } from './skeleton';

const KEY = 'formcraft.edit.layout';
const SIDE_MIN = 15;
const SIDE_MAX = 40;
const PREVIEW_MIN = 30;
const MAIN_MIN = 30;
const MAIN_MAX = 85;
const STEP = 1;
const STEP_BIG = 5;

interface Layout {
  a: number;
  c: number;
  main: number;
}

const DEFAULTS: Layout = { a: 25, c: 25, main: 50 };

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

function fit(raw: Partial<Layout>, edit: 'a' | 'c' | 'main' | null): Layout {
  let a = clamp(Number.isFinite(raw.a) ? (raw.a as number) : DEFAULTS.a, SIDE_MIN, SIDE_MAX);
  let c = clamp(Number.isFinite(raw.c) ? (raw.c as number) : DEFAULTS.c, SIDE_MIN, SIDE_MAX);
  const room = 100 - PREVIEW_MIN;
  if (a + c > room) {
    if (edit === 'c') a = Math.max(SIDE_MIN, room - c);
    else c = Math.max(SIDE_MIN, room - a);
  }
  const main = clamp(Number.isFinite(raw.main) ? (raw.main as number) : DEFAULTS.main, MAIN_MIN, MAIN_MAX);
  return { a: Math.round(a * 10) / 10, c: Math.round(c * 10) / 10, main: Math.round(main * 10) / 10 };
}

function read(): Layout {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Layout> | null;
    return fit(raw && typeof raw === 'object' ? raw : {}, null);
  } catch {
    return { ...DEFAULTS };
  }
}

function write(layout: Layout): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(layout));
  } catch {
    return;
  }
}

export function mountLayout(shell: EditShell): { reset(): void } {
  const { root, main, body } = shell;
  let layout = read();

  const seps = {
    a: root.querySelector<HTMLElement>('[data-sep="a"]'),
    c: root.querySelector<HTMLElement>('[data-sep="c"]'),
    main: root.querySelector<HTMLElement>('[data-sep="main"]'),
  };

  const paint = (): void => {
    setStyleVar(root, '--ed-a', String(layout.a));
    setStyleVar(root, '--ed-c', String(layout.c));
    setStyleVar(root, '--ed-main', String(layout.main));
    if (seps.a) setAttr(seps.a, 'aria-valuenow', String(Math.round(layout.a)));
    if (seps.c) setAttr(seps.c, 'aria-valuenow', String(Math.round(layout.c)));
    if (seps.main) setAttr(seps.main, 'aria-valuenow', String(Math.round(layout.main)));
  };

  const apply = (edit: 'a' | 'c' | 'main', value: number): void => {
    layout = fit({ ...layout, [edit]: value }, edit);
    paint();
  };

  const valueAt = (edit: 'a' | 'c' | 'main', e: PointerEvent): number => {
    if (edit === 'main') {
      const box = body.getBoundingClientRect();
      return ((e.clientY - box.top) / Math.max(1, box.height)) * 100;
    }
    const box = main.getBoundingClientRect();
    const x = (e.clientX - box.left) / Math.max(1, box.width);
    return (edit === 'a' ? x : 1 - x) * 100;
  };

  for (const edit of ['a', 'c', 'main'] as const) {
    const sep = seps[edit];
    if (!sep) continue;
    sep.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      sep.setPointerCapture(e.pointerId);
      sep.classList.add('is-drag');
      root.classList.add('is-sizing');
    });
    sep.addEventListener('pointermove', (e) => {
      if (!sep.hasPointerCapture(e.pointerId)) return;
      apply(edit, valueAt(edit, e));
    });
    const end = (e: PointerEvent): void => {
      if (!sep.hasPointerCapture(e.pointerId)) return;
      sep.releasePointerCapture(e.pointerId);
      sep.classList.remove('is-drag');
      root.classList.remove('is-sizing');
      write(layout);
    };
    sep.addEventListener('pointerup', end);
    sep.addEventListener('pointercancel', end);
    sep.addEventListener('dblclick', () => {
      apply(edit, DEFAULTS[edit]);
      write(layout);
    });
    sep.addEventListener('keydown', (e) => {
      const grow = edit === 'main' ? 'ArrowDown' : edit === 'a' ? 'ArrowRight' : 'ArrowLeft';
      const shrink = edit === 'main' ? 'ArrowUp' : edit === 'a' ? 'ArrowLeft' : 'ArrowRight';
      if (e.key !== grow && e.key !== shrink) return;
      e.preventDefault();
      const step = e.shiftKey ? STEP_BIG : STEP;
      apply(edit, layout[edit] + (e.key === grow ? step : -step));
      write(layout);
    });
  }

  paint();
  return {
    reset(): void {
      layout = { ...DEFAULTS };
      paint();
      write(layout);
    },
  };
}
