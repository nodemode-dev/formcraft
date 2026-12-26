import { commands } from '../engine/commands';
import { studios } from '../engine/studios';
import { bridge } from './android';
import { el, setAttr, setClass, setText, setTitle } from './dom';
import { onLanguage, t } from './i18n';
import { filePathOf, onSaveState, revealFile, saveStateOf, type SaveState } from './projects/disk';
import { activeProjectId } from './projects/file-commands';

const WORDS: Record<SaveState, string> = { saved: 'Saved', edited: 'Edited', saving: 'Saving' };

export class SaveLabel {
  readonly el: HTMLButtonElement;
  private dirty = false;
  private path: string | null = null;
  private run = 0;

  constructor() {
    this.el = el<HTMLButtonElement>('<button class="cv-tb-save" type="button"></button>');
    this.el.addEventListener('click', () => {
      if (bridge()) void commands.run('save');
      else if (this.path) void revealFile(this.path);
      else void commands.run('revealProject');
    });
    onSaveState(() => this.refresh());
    onLanguage(() => this.refresh());
    studios.on('active', () => queueMicrotask(() => this.refresh()));
    this.refresh();
  }

  setDirty(dirty: boolean): void {
    if (this.dirty === dirty) return;
    this.dirty = dirty;
    this.refresh();
  }

  refresh(): void {
    const run = ++this.run;
    void activeProjectId().then((id) => {
      if (run !== this.run) return;
      this.paint(id);
    });
  }

  private paint(id: string | null): void {
    const state = id ? saveStateOf(id, this.dirty) : 'edited';
    this.path = filePathOf(id);
    this.el.style.visibility = id ? '' : 'hidden';
    setText(this.el, t(WORDS[state]));
    setClass(this.el, 'is-saved', state === 'saved');
    setClass(this.el, 'is-saving', state === 'saving');
    setAttr(this.el, 'data-state', state);
    setTitle(this.el, this.path ?? t('Not saved to a file yet'));
    setAttr(this.el, 'aria-label', this.path ? `${t(WORDS[state])}: ${this.path}` : t(WORDS[state]));
  }
}
