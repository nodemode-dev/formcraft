import '../../styles/board.css';
import '../../styles/board-grid.css';
import { defineBoardShortcuts } from '../../engine/board/actions';
import { shortcuts } from '../../engine/shortcuts';
import type { Media } from '../../io/api';
import './icons';
import { BoardShell } from './shell/shell';

let shell: BoardShell | null = null;

export function mountBoard(host: HTMLElement): void {
  if (shell || host.querySelector('.fc-bd')) return;
  defineBoardShortcuts(shortcuts);
  shell = new BoardShell(host);
}

export async function dropFilesInBoard(files: File[], x: number, y: number): Promise<boolean> {
  return shell ? shell.dropFiles(files, x, y) : false;
}

export async function dropMediaOnBoard(media: Media[], x: number, y: number): Promise<boolean> {
  return shell ? shell.dropMedia(media, x, y) : false;
}

export async function boardReadyToClose(): Promise<boolean> {
  return shell ? shell.flush() : true;
}

export { registerCanvasDrop } from './bridge';
export type { BoardContext } from './context';
