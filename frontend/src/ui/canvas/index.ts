import '../../styles/canvas.css';
import '../../styles/canvas-tools.css';
import { defineCanvasShortcuts } from '../../engine/canvas/actions';
import { shortcuts } from '../../engine/shortcuts';
import { studios } from '../../engine/studios';
import { delayedIndicator, el, q, setHidden, setText } from '../dom';
import { icon } from '../icons';
import { t } from '../i18n';
import { mountMediaDrawer } from '../panels/media-drawer';
import { registerProjectOpener } from '../projects/session';
import { toast } from '../toasts';
import { announceCanvas, bindCanvas, canvasApi } from './base/bridge';
import { SLOT_NAMES, type CanvasContext, type SlotName, type Slots } from './context';

type State = 'idle' | 'loading' | 'ready' | 'failed';

const slot = (name: SlotName): string => `<div class="fc-cv-slot" data-slot="${name}"></div>`;

function skeleton(): string {
  return (
    '<div class="fc-cv" data-empty="true">' +
    '<div class="fc-cv-stage">' +
    '<div class="fc-cv-zoom" role="group">' +
    `<button class="fc-cv-zbtn" type="button" data-z="out" aria-label="${t('Zoom out')}" title="${t('Zoom out')}">${icon('minus', 14)}</button>` +
    `<button class="fc-cv-zval" type="button" data-z="reset" aria-label="${t('Actual size')}" title="${t('Actual size')}">100%</button>` +
    `<button class="fc-cv-zbtn" type="button" data-z="in" aria-label="${t('Zoom in')}" title="${t('Zoom in')}">${icon('plus', 14)}</button>` +
    `<button class="fc-cv-zbtn" type="button" data-z="fit" aria-label="${t('Fit canvas to screen')}" title="${t('Fit canvas to screen')}">${icon('fit', 14)}</button>` +
    '</div>' +
    `${slot('overlay')}</div>` +
    `${slot('left')}${slot('right')}${slot('top')}${slot('bottom')}${slot('modal')}` +
    '<div class="fc-cv-boot" hidden role="status" aria-live="polite">' +
    `<span class="fc-cv-boot-icon" data-k="wait">${icon('loading', 20)}</span>` +
    `<span class="fc-cv-boot-icon" data-k="fail" hidden>${icon('warning', 20)}</span>` +
    `<p class="fc-cv-boot-note">${t('Loading the Canvas studio')}</p>` +
    `<button type="button" class="fc-cv-retry" data-en="Try again" hidden>${t('Try again')}</button>` +
    '</div></div>'
  );
}

function collect(root: HTMLElement): Slots {
  const slots = {} as Record<SlotName, HTMLElement>;
  for (const name of SLOT_NAMES) slots[name] = q(root, `[data-slot="${name}"]`);
  return slots;
}

export function mountCanvas(host: HTMLElement): void {
  if (host.querySelector('.fc-cv')) return;
  defineCanvasShortcuts(shortcuts);
  const root = el<HTMLElement>(skeleton());
  host.replaceChildren(root);
  mountMediaDrawer(root, 'canvas');
  const shell = { host, root, slots: collect(root) };

  const boot = q(root, '.fc-cv-boot');
  const note = q(root, '.fc-cv-boot-note');
  const wait = q(root, '.fc-cv-boot-icon[data-k="wait"]');
  const fail = q(root, '.fc-cv-boot-icon[data-k="fail"]');
  const retry = q<HTMLButtonElement>(root, '.fc-cv-retry');

  let state: State = 'idle';
  let revealed = false;
  let pending: Promise<CanvasContext> | null = null;

  const paint = (): void => {
    const failed = state === 'failed';
    setHidden(boot, !(failed || (state === 'loading' && revealed)));
    setHidden(wait, failed);
    setHidden(fail, !failed);
    setHidden(retry, !failed);
    setText(note, t(failed ? 'The Canvas studio could not be loaded.' : 'Loading the Canvas studio'));
  };

  const load = (immediate = false): Promise<CanvasContext> => {
    if (pending) return pending;
    state = 'loading';
    revealed = immediate;
    const settle = (): void => {
      revealed = false;
      paint();
    };
    const done = immediate
      ? settle
      : delayedIndicator(() => {
          revealed = true;
          paint();
        }, settle);
    paint();
    pending = import('./studio')
      .then((m) => m.startStudio(shell))
      .then(
        (ctx) => {
          state = 'ready';
          done();
          paint();
          announceCanvas(ctx);
          return ctx;
        },
        (err: unknown) => {
          console.error('[canvas] load', err);
          pending = null;
          state = 'failed';
          done();
          paint();
          throw err;
        },
      );
    return pending;
  };

  const begin = (): void => {
    if (state === 'idle' || state === 'failed') void load(state === 'failed').catch(() => undefined);
  };

  retry.addEventListener('click', begin);
  bindCanvas(() => load(state === 'failed'));
  registerProjectOpener('canvas', async (project) => {
    try {
      await canvasApi();
      const { openCanvasProject } = await import('./files/files');
      await openCanvasProject(await canvasApi(), project);
    } catch (err) {
      console.error('[canvas] open project', err);
      toast(t('The canvas could not be opened.'), 'error', { key: 'canvas-open-project' });
    }
  });
  studios.on('active', (id) => {
    if (studios.rootOf(id) === 'canvas') begin();
  });
  if (studios.activeRoot === 'canvas') begin();
}
