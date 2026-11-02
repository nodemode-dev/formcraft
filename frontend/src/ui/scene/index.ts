import '../../styles/scene.css';
import { defineSceneShortcuts } from '../../engine/scene/actions';
import { shortcuts } from '../../engine/shortcuts';
import { studios } from '../../engine/studios';
import { delayedIndicator, el, q, setClass, setHidden, setText } from '../dom';
import { t } from '../i18n';
import { icon } from '../icons';
import { mountMediaDrawer } from '../panels/media-drawer';
import { registerProjectOpener } from '../projects/session';
import { toast } from '../toasts';
import { announceScene, bindScene, sceneApi, sceneUnsaved } from './bridge';
import { SLOT_NAMES, type SceneContext, type SceneShell, type SlotName, type Slots } from './context';

type State = 'idle' | 'loading' | 'ready' | 'failed';

const slot = (name: SlotName): string => `<div class="fc-sc-slot" data-slot="${name}"></div>`;

function skeleton(): string {
  return (
    '<div class="fc-sc" data-state="idle">' +
    `<div class="fc-sc-stage">${slot('frame')}${slot('overlay')}</div>` +
    `<div class="fc-sc-top">${slot('top-left')}${slot('top-centre')}${slot('top-right')}</div>` +
    `${slot('left')}${slot('bottom')}${slot('bottom-right')}${slot('modal')}` +
    '<div class="fc-sc-boot" hidden role="status" aria-live="polite">' +
    `<span class="fc-sc-boot-icon" data-k="wait">${icon('loading', 20)}</span>` +
    `<span class="fc-sc-boot-icon" data-k="fail" hidden>${icon('warning', 20)}</span>` +
    `<p class="fc-sc-boot-note">${t('Loading the Scene studio')}</p>` +
    `<button type="button" class="fc-sc-retry" data-en="Try again" hidden>${t('Try again')}</button>` +
    '</div></div>'
  );
}

function collect(host: HTMLElement, root: HTMLElement): SceneShell {
  const slots = {} as Record<SlotName, HTMLElement>;
  for (const name of SLOT_NAMES) slots[name] = q(root, `[data-slot="${name}"]`);
  return { host, root, stage: q(root, '.fc-sc-stage'), top: q(root, '.fc-sc-top'), slots: slots as Slots };
}

function failure(err: unknown): string {
  const text = err instanceof Error ? err.message : '';
  return /webgl/i.test(text) ? t('This device cannot show 3D scenes.') : t('The Scene studio could not be loaded.');
}

export function mountScene(host: HTMLElement): void {
  if (host.querySelector('.fc-sc')) return;
  defineSceneShortcuts(shortcuts);
  const root = el<HTMLElement>(skeleton());
  host.replaceChildren(root);
  mountMediaDrawer(root, 'scene');
  const shell = collect(host, root);

  const boot = q(root, '.fc-sc-boot');
  const note = q(root, '.fc-sc-boot-note');
  const wait = q(root, '.fc-sc-boot-icon[data-k="wait"]');
  const fail = q(root, '.fc-sc-boot-icon[data-k="fail"]');
  const retry = q<HTMLButtonElement>(root, '.fc-sc-retry');

  let state: State = 'idle';
  let revealed = false;
  let reason = '';
  let pending: Promise<SceneContext> | null = null;
  let opening = 0;
  let openShown = false;
  let openRun = 0;
  let openDone: (() => void) | null = null;

  const paint = (): void => {
    const failed = state === 'failed';
    const loading = state === 'loading';
    const opened = openShown && !failed;
    setHidden(boot, !(failed || (loading && revealed) || opened));
    setClass(boot, 'is-opening', opened && !loading);
    setHidden(wait, failed);
    setHidden(fail, !failed);
    setHidden(retry, !failed);
    setText(note, failed ? reason : t(loading ? 'Loading the Scene studio' : 'Opening the scene'));
  };

  const openBegin = (): void => {
    opening++;
    if (opening !== 1) return;
    const run = ++openRun;
    openDone = delayedIndicator(
      () => {
        if (run !== openRun) return;
        openShown = true;
        paint();
      },
      () => {
        if (run !== openRun) return;
        openShown = false;
        paint();
      },
      openShown ? 0 : 300,
    );
  };

  const openEnd = (): void => {
    opening = Math.max(0, opening - 1);
    if (opening !== 0 || !openDone) return;
    const stop = openDone;
    const run = openRun;
    openDone = null;
    stop();
    window.setTimeout(() => {
      if (opening !== 0 || run !== openRun) return;
      openShown = false;
      paint();
    }, 300);
  };

  const set = (next: State): void => {
    state = next;
    root.dataset.state = next;
  };

  const load = (immediate = false): Promise<SceneContext> => {
    if (pending) return pending;
    set('loading');
    revealed = immediate;
    const settle = (): void => {
      revealed = false;
      paint();
    };
    const done = immediate ? settle : delayedIndicator(() => {
      revealed = true;
      paint();
    }, settle);
    paint();
    pending = import('./studio')
      .then((m) => m.startStudio(shell))
      .then(
        (ctx) => {
          set('ready');
          done();
          paint();
          announceScene(ctx);
          return ctx;
        },
        (err: unknown) => {
          console.error('[scene] load', err);
          pending = null;
          reason = failure(err);
          set('failed');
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
  bindScene(() => load(state === 'failed'));
  root.addEventListener('fc-sc-opening', (e) => {
    if ((e as CustomEvent<boolean>).detail) openBegin();
    else openEnd();
  });
  registerProjectOpener('scene', async (project) => {
    const covered = !sceneUnsaved();
    if (covered) openBegin();
    try {
      const ctx = await sceneApi();
      const { openSceneProject } = await import('./chrome/files');
      await openSceneProject(ctx, project);
    } catch (err) {
      console.error('[scene] open project', err);
      toast(t('The scene could not be opened.'), 'error', { key: 'scene-open-project' });
    } finally {
      if (covered) openEnd();
    }
  });
  studios.on('active', (id) => {
    if (studios.rootOf(id) === 'scene') begin();
  });
  if (studios.activeRoot === 'scene') begin();
}
