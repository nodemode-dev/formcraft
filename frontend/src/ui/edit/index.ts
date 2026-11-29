import '../../styles/edit.css';
import { defineEditShortcuts } from '../../engine/edit/actions';
import { onEditQueued } from '../../engine/edit-handoff';
import { shortcuts } from '../../engine/shortcuts';
import { studios } from '../../engine/studios';
import { getProject, type Project } from '../../io/api-projects';
import { delayedIndicator, el, q, setClass, setHidden, setText } from '../dom';
import { t } from '../i18n';
import { registerProjectOpener } from '../projects/session';
import { toast } from '../toasts';
import { announceEdit, bindEdit, drainEditHandoff, editApi } from './bridge';
import { registerEditCommands } from './commands';
import { collect, skeleton } from './skeleton';
import type { EditStudio } from './studio';

type State = 'idle' | 'loading' | 'ready' | 'failed';

export function mountEdit(host: HTMLElement): void {
  if (host.querySelector('.fc-edshell')) return;
  defineEditShortcuts(shortcuts);
  const root = el<HTMLElement>(skeleton());
  host.replaceChildren(root);
  const shell = collect(host, root);

  const boot = q(root, '.fc-ed-boot');
  const note = q(root, '.fc-ed-boot-note');
  const wait = q(root, '.fc-ed-boot-icon[data-k="wait"]');
  const fail = q(root, '.fc-ed-boot-icon[data-k="fail"]');
  const retry = q<HTMLButtonElement>(root, '.fc-ed-retry');

  let state: State = 'idle';
  let revealed = false;
  let reason = '';
  let pending: Promise<EditStudio> | null = null;
  let opening = 0;
  let openShown = false;
  let claimed = 0;

  const paint = (): void => {
    const failed = state === 'failed';
    const loading = state === 'loading';
    setHidden(boot, !(failed || (loading && revealed) || openShown));
    setClass(boot, 'is-opening', openShown && !loading && !failed);
    setHidden(wait, failed);
    setHidden(fail, !failed);
    setHidden(retry, !failed);
    setText(note, failed ? reason : t(loading ? 'Loading the Edit studio' : 'Opening the edit'));
  };

  const set = (next: State): void => {
    state = next;
    root.dataset.state = next;
  };

  const load = (project?: Project<unknown>, immediate = false): Promise<EditStudio> => {
    if (pending) return pending;
    set('loading');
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
      .then((m) => m.startStudio(shell, project))
      .then(
        (studio) => {
          set('ready');
          done();
          paint();
          announceEdit(studio);
          if (studios.rootOf(studios.active) === 'edit') void drainEditHandoff();
          return studio;
        },
        (err: unknown) => {
          console.error('[edit] load', err);
          pending = null;
          reason = t('The Edit studio could not be loaded.');
          set('failed');
          done();
          paint();
          throw err;
        },
      );
    return pending;
  };

  const begin = (): void => {
    if (state !== 'idle' && state !== 'failed') return;
    const retrying = state === 'failed';
    queueMicrotask(() => {
      if (claimed > 0 || (state !== 'idle' && state !== 'failed')) return;
      void load(undefined, retrying).catch(() => undefined);
    });
  };

  const openBegin = (): void => {
    opening++;
    if (opening !== 1) return;
    window.setTimeout(() => {
      if (opening === 0) return;
      openShown = true;
      paint();
    }, 300);
  };
  const openEnd = (): void => {
    opening = Math.max(0, opening - 1);
    if (opening !== 0) return;
    openShown = false;
    paint();
  };

  retry.addEventListener('click', () => {
    if (state === 'failed') void load(undefined, true).catch(() => undefined);
  });
  root.addEventListener('fc-ed-opening', (e) => {
    if ((e as CustomEvent<boolean>).detail) openBegin();
    else openEnd();
  });
  bindEdit((project) => load(project, state === 'failed'));
  registerEditCommands();
  registerProjectOpener('edit', async (summary) => {
    claimed++;
    try {
      const project = pending ? null : await getProject<unknown>(summary.id);
      if (project && !pending) {
        await load(project);
      } else {
        const studio = await editApi();
        await studio.files.openId(summary.id);
      }
      studios.activate('edit');
    } catch (err) {
      console.error('[edit] open project', err);
      toast(t('The edit could not be opened.'), 'error', { key: 'edit-open-project' });
    } finally {
      claimed--;
    }
  });
  studios.on('active', (id) => {
    if (studios.rootOf(id) !== 'edit') return;
    begin();
    void drainEditHandoff();
  });
  onEditQueued(() => {
    if (studios.rootOf(studios.active) === 'edit') void drainEditHandoff();
  });
  if (studios.activeRoot === 'edit') begin();
}
