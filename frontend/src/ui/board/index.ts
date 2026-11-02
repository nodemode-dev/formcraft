import '../../styles/board.css';
import '../../styles/board-grid.css';
import { defineBoardShortcuts } from '../../engine/board/actions';
import { shortcuts } from '../../engine/shortcuts';
import { studios } from '../../engine/studios';
import type { Media } from '../../io/api';
import { delayedIndicator, el, q, setHidden, setText } from '../dom';
import { t } from '../i18n';
import { mountMediaDrawer } from '../panels/media-drawer';
import { registerProjectOpener } from '../projects/session';
import { toast } from '../toasts';
import type { BoardContext } from './context';
import './icons';
import type { BoardShell } from './shell/shell';
import { boardSkeleton } from './shell/skeleton';

let shell: BoardShell | null = null;
let pending: Promise<BoardShell> | null = null;
let ensure: ((immediate?: boolean) => Promise<BoardShell>) | null = null;

const shellOf = (): Promise<BoardShell | null> => (shell ? Promise.resolve(shell) : ensure ? ensure().catch(() => null) : Promise.resolve(null));

export function mountBoard(host: HTMLElement): void {
  if (ensure || host.querySelector('.fc-bd')) return;
  defineBoardShortcuts(shortcuts);
  const root = el<HTMLElement>(boardSkeleton());
  host.replaceChildren(root);
  mountMediaDrawer(root, 'board');
  const boot = q(root, '.fc-bd-boot');
  const note = q(root, '.fc-bd-boot-note');
  const wait = q(root, '.fc-bd-boot-icon[data-k="wait"]');
  const fail = q(root, '.fc-bd-boot-icon[data-k="fail"]');
  const retry = q<HTMLButtonElement>(root, '.fc-bd-retry');
  let revealed = false;
  let failed = false;

  const paint = (): void => {
    if (shell) return;
    setHidden(boot, !(failed || revealed));
    setHidden(wait, failed);
    setHidden(fail, !failed);
    setHidden(retry, !failed);
    setText(note, failed ? t('The Board studio could not be loaded.') : t('Opening the board'));
  };

  const load = (immediate = false): Promise<BoardShell> => {
    if (pending) return pending;
    failed = false;
    revealed = immediate;
    const settle = (): void => {
      if (shell) return;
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
    pending = import('./shell/shell')
      .then((m) => {
        const made = new m.BoardShell(host, root, revealed);
        shell = made;
        done();
        return made;
      })
      .catch((err: unknown) => {
        console.error('[board] load', err);
        pending = null;
        failed = true;
        done();
        paint();
        throw err;
      });
    return pending;
  };

  ensure = load;
  const begin = (): void => {
    if (!shell && !pending) void load(failed).catch(() => undefined);
  };
  retry.addEventListener('click', () => {
    if (!shell) begin();
  });
  registerProjectOpener('board', async (project) => {
    try {
      const made = await load();
      await made.openProject(project.id);
    } catch (err) {
      console.error('[board] open project', err);
      toast(t('The board could not be opened.'), 'error', { key: 'board-open-project' });
    }
  });
  studios.on('active', (id) => {
    if (studios.rootOf(id) === 'board') begin();
  });
  if (studios.activeRoot === 'board') begin();
}

export async function dropFilesInBoard(files: File[], x: number, y: number): Promise<boolean> {
  const made = await shellOf();
  return made ? made.dropFiles(files, x, y) : false;
}

export async function dropMediaOnBoard(media: Media[], x: number, y: number): Promise<boolean> {
  const made = await shellOf();
  return made ? made.dropMedia(media, x, y) : false;
}

export const boardLoaded = (): boolean => shell !== null;

export async function boardApi(): Promise<BoardContext | null> {
  const made = await shellOf();
  return made ? made.ctx : null;
}

export async function boardReadyToClose(): Promise<boolean> {
  return shell ? shell.flush() : true;
}

export { registerCanvasDrop } from './bridge';
export type { BoardContext } from './context';
