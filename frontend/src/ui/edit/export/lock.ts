import { q, setClass, setHidden, setStyleVar, setText } from '../../dom';
import { t } from '../../i18n';
import type { EditShell } from '../skeleton';
import type { Progress } from './types';

export interface ExportLock {
  readonly on: boolean;
  set(on: boolean): void;
  progress(p: Progress): void;
}

export function mountLock(shell: EditShell, cancel: () => void): ExportLock {
  const { root, head, body } = shell;
  const lock = q(root, '.fc-ed-lock');
  const fill = q(lock, '.fc-ed-bar-fill');
  const note = q(lock, '.fc-ed-lock-note');
  const button = q<HTMLButtonElement>(lock, '[data-act="cancel-export"]');
  let on = false;

  button.addEventListener('click', cancel);
  lock.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    cancel();
  });

  return {
    get on(): boolean {
      return on;
    },
    set(next: boolean): void {
      if (on === next) return;
      on = next;
      head.inert = next;
      body.inert = next;
      setClass(root, 'is-exporting', next);
      setHidden(lock, !next);
      if (next) {
        setStyleVar(fill, 'transform', 'scaleX(0)');
        setText(note, t('Preparing'));
        button.focus({ preventScroll: true });
      }
    },
    progress(p: Progress): void {
      setStyleVar(fill, 'transform', `scaleX(${Math.max(0, Math.min(1, p.percent / 100))})`);
      setText(note, `${Math.floor(p.percent)}%  ${p.note}`.trim());
    },
  };
}
