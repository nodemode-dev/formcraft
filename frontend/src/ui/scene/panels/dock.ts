import '../../../styles/scene-dock.css';
import { shortcuts } from '../../../engine/shortcuts';
import { el, setAttr, setClass, setHidden, setStyleVar } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import { rootZoom } from '../../viewers/stage';
import { formFactor } from '../../android';
import type { SceneContext } from '../context';

type Side = 'left' | 'right';

export interface SceneLayout {
  left: number;
  right: number;
  leftOff: boolean;
  rightOff: boolean;
  shotSmall: boolean;
}

const KEY = 'formcraft.layout.scene';
const STEP = 16;
const LIMITS: Record<Side, { min: number; max: number; base: number }> = {
  left: { min: 200, max: 420, base: 260 },
  right: { min: 260, max: 480, base: 300 },
};
const FOLD_TEXT: Record<Side, readonly [string, string]> = {
  left: ['Hide the outliner', 'Show the outliner'],
  right: ['Hide the inspector', 'Show the inspector'],
};
const PHONE = formFactor() === 'phone';
const TIGHT = PHONE || (formFactor() === 'tablet' && window.innerWidth < 900);
const DEFAULTS: SceneLayout = { left: LIMITS.left.base, right: LIMITS.right.base, leftOff: PHONE, rightOff: TIGHT, shotSmall: PHONE };

const clampSide = (side: Side, v: number): number => Math.round(Math.min(LIMITS[side].max, Math.max(LIMITS[side].min, v)));

function load(): SceneLayout {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<SceneLayout> | null;
    if (!raw || typeof raw !== 'object') return { ...DEFAULTS };
    return {
      left: clampSide('left', typeof raw.left === 'number' ? raw.left : DEFAULTS.left),
      right: clampSide('right', typeof raw.right === 'number' ? raw.right : DEFAULTS.right),
      leftOff: raw.leftOff === true,
      rightOff: raw.rightOff === true,
      shotSmall: raw.shotSmall === true,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

const state: SceneLayout = load();
const listeners = new Set<() => void>();

function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    return;
  }
}

export function sceneLayout(): Readonly<SceneLayout> {
  return state;
}

export function patchLayout(next: Partial<SceneLayout>): void {
  Object.assign(state, next);
  save();
  for (const fn of listeners) fn();
}

export function onLayout(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

function grip(side: Side): HTMLElement {
  const label = side === 'left' ? 'Resize the outliner' : 'Resize the inspector';
  return el<HTMLElement>(
    `<div class="fc-sc-grip" data-side="${side}" role="separator" aria-orientation="vertical" tabindex="0" aria-valuemin="${LIMITS[side].min}" aria-valuemax="${LIMITS[side].max}" aria-label="${t(label)}" data-en-aria="${label}">` +
      `<button class="fc-sc-fold" type="button"><span data-k="in">${icon(side === 'left' ? 'chevronLeft' : 'chevronRight', 12)}</span><span data-k="out" hidden>${icon(side === 'left' ? 'chevronRight' : 'chevronLeft', 12)}</span></button>` +
      '</div>',
  );
}

export function mountDock(ctx: SceneContext): void {
  const { editor, slots, commands } = ctx;
  const root = slots.left.parentElement as HTMLElement;
  const grips: Record<Side, HTMLElement> = { left: grip('left'), right: grip('right') };
  const hint = el<HTMLElement>(
    '<p class="fc-sp-panel fc-sc-hint">' +
      `<span data-k="pick" data-en="Select an object to see its settings here.">${t('Select an object to see its settings here.')}</span>` +
      `<span data-k="start" hidden data-en="Add a character, an object or a set to begin.">${t('Add a character, an object or a set to begin.')}</span></p>`,
  );
  const hintPick = hint.querySelector('[data-k="pick"]') as HTMLElement;
  const hintStart = hint.querySelector('[data-k="start"]') as HTMLElement;
  slots['bottom-right'].append(hint);
  const inspector = slots['bottom-right'].querySelector<HTMLElement>('.fc-sp-inspector');

  const strip = el<HTMLElement>('<div class="fc-sc-strip"></div>');
  const media = root.querySelector<HTMLElement>(':scope > .fc-md');
  slots.bottom.before(strip);
  strip.append(slots.bottom);
  if (media) strip.append(media);
  root.append(grips.left, grips.right);

  const collapsed = (side: Side): boolean => (side === 'left' ? !editor.outlinerOpen : state.rightOff);

  const paint = (): void => {
    setStyleVar(root, '--sc-left-w', `${state.left}px`);
    setStyleVar(root, '--sc-right-w', `${state.right}px`);
    setAttr(root, 'data-sc-mode', editor.mode);
    for (const side of ['left', 'right'] as const) {
      const off = collapsed(side);
      const g = grips[side];
      setAttr(root, `data-${side}`, off ? 'off' : 'on');
      setAttr(g, 'aria-valuenow', String(state[side]));
      const fold = g.querySelector('.fc-sc-fold') as HTMLButtonElement;
      setHidden(fold.querySelector('[data-k="in"]') as HTMLElement, off);
      setHidden(fold.querySelector('[data-k="out"]') as HTMLElement, !off);
      const text = t(FOLD_TEXT[side][off ? 1 : 0]);
      setAttr(fold, 'aria-label', text);
      setAttr(fold, 'title', text);
      setAttr(fold, 'aria-expanded', String(!off));
    }
    const picked = !!inspector && !inspector.hidden;
    setHidden(hint, picked || editor.mode !== 'build');
    const blank = !ctx.store.objects.some((o) => o.kind !== 'camera');
    setHidden(hintPick, blank);
    setHidden(hintStart, !blank);
  };

  const fold = (side: Side): void => {
    if (side === 'left') {
      editor.setOutlinerOpen(!editor.outlinerOpen);
      patchLayout({ leftOff: !editor.outlinerOpen });
    } else patchLayout({ rightOff: !state.rightOff });
    if (!PHONE || collapsed(side)) return;
    if (side === 'left') patchLayout({ rightOff: true });
    else if (editor.outlinerOpen) editor.setOutlinerOpen(false);
  };

  const resize = (side: Side, width: number): void => {
    const next = clampSide(side, width);
    if (next === state[side]) return;
    patchLayout(side === 'left' ? { left: next } : { right: next });
  };

  for (const side of ['left', 'right'] as const) {
    const g = grips[side];
    const button = g.querySelector('.fc-sc-fold') as HTMLButtonElement;
    button.addEventListener('click', () => fold(side));
    button.addEventListener('pointerdown', (e) => e.stopPropagation());
    g.addEventListener('dblclick', (e) => {
      if (e.target instanceof Element && e.target.closest('.fc-sc-fold')) return;
      resize(side, LIMITS[side].base);
    });
    g.addEventListener('keydown', (e) => {
      if (e.target !== g || collapsed(side)) return;
      const sign = side === 'left' ? 1 : -1;
      if (e.key === 'ArrowLeft') resize(side, state[side] - STEP * sign);
      else if (e.key === 'ArrowRight') resize(side, state[side] + STEP * sign);
      else return;
      e.preventDefault();
    });
    g.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || collapsed(side)) return;
      e.preventDefault();
      g.setPointerCapture(e.pointerId);
      setClass(g, 'is-dragging', true);
      const move = (ev: PointerEvent): void => {
        const box = root.getBoundingClientRect();
        const z = rootZoom();
        resize(side, side === 'left' ? (ev.clientX - box.left) / z : (box.right - ev.clientX) / z);
      };
      const end = (): void => {
        setClass(g, 'is-dragging', false);
        g.removeEventListener('pointermove', move);
        g.removeEventListener('pointerup', end);
        g.removeEventListener('pointercancel', end);
      };
      g.addEventListener('pointermove', move);
      g.addEventListener('pointerup', end);
      g.addEventListener('pointercancel', end);
    });
  }

  if (state.leftOff === editor.outlinerOpen) editor.setOutlinerOpen(!state.leftOff);
  editor.on('panels', () => {
    if (editor.mode === 'build' && state.leftOff === editor.outlinerOpen) patchLayout({ leftOff: !editor.outlinerOpen });
    else paint();
  });
  editor.on('mode', paint);
  ctx.store.on('added', paint);
  ctx.store.on('removed', paint);
  ctx.store.on('reset', paint);
  onLayout(paint);
  if (inspector) new MutationObserver(paint).observe(inspector, { attributes: true, attributeFilter: ['hidden'] });

  const RESET = 'scene.resetLayout';
  if (!shortcuts.has(RESET)) shortcuts.define({ action: RESET, surface: 'scene', keys: [], group: 'View' });
  if (!commands.get(RESET)) {
    commands.register({
      id: RESET,
      label: () => t('Reset layout'),
      group: 'View',
      run: () => {
        if (editor.outlinerOpen === DEFAULTS.leftOff && editor.mode === 'build') editor.setOutlinerOpen(!DEFAULTS.leftOff);
        patchLayout({ ...DEFAULTS });
      },
    });
  }
  paint();
}
