import { Dialog } from '../../dialogs';
import { el, setText } from '../../dom';
import { t } from '../../i18n';

export type Unsaved = 'save' | 'discard' | 'cancel';
export type UnsavedReason = 'new' | 'open' | 'close' | 'edit';

const TAIL: Record<UnsavedReason, string> = {
  new: 'Save them before starting a new canvas?',
  open: 'Save them before opening another canvas?',
  close: 'Save them before closing formcraft?',
  edit: 'Save them before starting from this picture?',
};

class UnsavedDialog extends Dialog {
  private readonly note = el('<p class="cv-note cv-dialog-note"></p>');
  private resolve: ((v: Unsaved) => void) | null = null;

  constructor() {
    super('Unsaved changes', 420);
    this.body.appendChild(this.note);
    this.button('Discard changes', 'danger', () => this.finish('discard')).classList.add('cv-btn-apart');
    this.button('Cancel', 'ghost', () => this.finish('cancel'));
    this.button('Save', 'primary', () => this.finish('save'));
    this.onClose = () => this.finish('cancel');
  }

  ask(name: string, reason: UnsavedReason): Promise<Unsaved> {
    setText(this.note, `${t('"{name}" has changes that were not saved.').replace('{name}', () => name)} ${t(TAIL[reason])}`);
    this.open(this.foot.querySelector<HTMLElement>('.cv-btn-primary'));
    return new Promise<Unsaved>((resolve) => {
      this.resolve = resolve;
    });
  }

  private finish(v: Unsaved): void {
    const done = this.resolve;
    this.resolve = null;
    if (this.isOpen) this.close();
    done?.(v);
  }
}

let dialog: UnsavedDialog | null = null;

export function askUnsaved(name: string, reason: UnsavedReason): Promise<Unsaved> {
  dialog ??= new UnsavedDialog();
  return dialog.ask(name, reason);
}
