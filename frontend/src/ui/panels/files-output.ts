import '../../styles/prefs-output.css';
import { ApiError, getSettings, previewFileName, putSettings, type Settings } from '../../io/api';
import { textRow, toggleRow } from '../controls';
import { el, pendingClass, q, setDisabled, setText, setTitle } from '../dom';
import { onLanguage, t } from '../i18n';
import { icon } from '../icons';
import { pickOutputFolder, revealPath } from '../output-files';
import { inDesktop } from '../prefs';

const TOKENS: ReadonlyArray<readonly [string, string]> = [
  ['{date}', 'Date'],
  ['{time}', 'Time'],
  ['{model}', 'Model'],
  ['{prompt}', 'First words of the prompt'],
  ['{kind}', 'Kind of file'],
  ['{project}', 'Project name'],
  ['{seed}', 'Seed'],
  ['{n}', 'Number in a batch'],
];
const NOTE_OUTPUT = 'Finished files are saved here. A file that already exists is never replaced: a number is added instead.';
const NOTE_TEMPLATE = 'The file type is added for you. Leave this empty for the standard name. A number is added when a batch makes several files.';
const BROWSER_PICK = 'Folder picking works in the desktop app. Type the path instead.';
const BROWSER_OPEN = 'Opening a folder works in the desktop app.';
const PREVIEW_DELAY_MS = 250;

function button(english: string, kind: string, withIcon?: string): HTMLButtonElement {
  const b = el<HTMLButtonElement>(`<button class="cv-btn${kind ? ` cv-btn-${kind}` : ''}" type="button">${withIcon ? icon(withIcon, 14) : ''}<span class="fc-lbl"></span></button>`);
  const label = q(b, '.fc-lbl');
  label.dataset.en = english;
  setText(label, t(english));
  return b;
}

function note(english: string, extra = ''): HTMLElement {
  const p = el(`<p class="cv-note${extra ? ` ${extra}` : ''}"></p>`);
  p.dataset.en = english;
  setText(p, t(english));
  return p;
}

export class FilesOutputPanel {
  readonly output: HTMLElement;
  readonly template: HTMLElement;

  private readonly folder = textRow('Output folder', (v) => void this.setFolder(v), { placeholder: 'Full path of a folder', maxLength: 1024 });
  private readonly change = button('Change...', 'ghost', 'folderOpen');
  private readonly open = button('Open', 'ghost');
  private readonly useDefault = button('Use default', 'ghost');
  private readonly ask = toggleRow('Ask where to save each time', (v) => void this.save({ askLocation: v }, v ? 'You will be asked where each file goes.' : 'Files go to the output folder without asking.'));
  private readonly auto = toggleRow('Save every finished result automatically', (v) => void this.save({ autoDownload: v }, v ? 'Finished results will be saved to the output folder.' : 'Results stay in the library until you save them.'));
  private readonly outputNote = el('<p class="cv-note fc-out-path" role="status"></p>');

  private readonly pattern = textRow('File name template', (v) => this.edited(v), { placeholder: 'Standard: model and date', maxLength: 200, live: true });
  private readonly reset = button('Use standard name', 'ghost');
  private readonly chips = el('<div class="fc-out-chips" role="group"></div>');
  private readonly preview = el('<p class="cv-note fc-out-preview" role="status"></p>');
  private readonly problem = el('<p class="cv-note is-error fc-out-error" role="status"></p>');

  private settings: Settings | null = null;
  private loadError = '';
  private said = '';
  private busy = false;
  private seq = 0;
  private timer = 0;
  private previewSeq = 0;
  private valid = true;

  constructor() {
    const bar = el('<div class="cv-prefs-bar"></div>');
    bar.append(this.change, this.open, this.useDefault);
    this.output = el('<div class="cv-panel-section fc-output"></div>');
    this.output.append(this.folder.el, bar, this.ask.el, this.auto.el, note(NOTE_OUTPUT), this.outputNote);

    for (const [token, label] of TOKENS) {
      const chip = button(token, 'ghost');
      chip.title = t(label);
      chip.dataset.enTitle = label;
      chip.dataset.token = token;
      this.chips.append(chip);
    }
    const patternBar = el('<div class="cv-prefs-bar"></div>');
    patternBar.append(this.reset);
    this.template = el('<div class="cv-panel-section fc-template"></div>');
    this.template.append(this.pattern.el, this.chips, patternBar, this.preview, this.problem, note(NOTE_TEMPLATE));

    this.change.addEventListener('click', () => void this.pick());
    this.open.addEventListener('click', () => void revealPath(this.settings?.downloadDir ?? ''));
    this.useDefault.addEventListener('click', () => void this.save({ downloadDir: '' }, 'Using the default output folder.'));
    this.reset.addEventListener('click', () => {
      this.pattern.input.value = '';
      this.edited('');
    });
    this.chips.addEventListener('click', (e) => {
      const token = (e.target as HTMLElement).closest<HTMLElement>('[data-token]')?.dataset.token;
      if (!token) return;
      const input = this.pattern.input;
      const at = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? at;
      input.value = `${input.value.slice(0, at)}${token}${input.value.slice(end)}`.slice(0, 200);
      input.focus();
      input.setSelectionRange(at + token.length, at + token.length);
      this.edited(input.value);
    });
    this.folder.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.folder.input.blur();
    });
    this.paint(true);
    onLanguage(() => this.paint(true));
  }

  async refresh(): Promise<void> {
    const mine = ++this.seq;
    window.clearTimeout(this.timer);
    this.said = '';
    try {
      const s = await getSettings();
      if (mine !== this.seq) return;
      this.settings = s;
      this.loadError = '';
    } catch (err) {
      if (mine !== this.seq) return;
      this.settings = null;
      this.loadError = err instanceof ApiError ? err.message : 'The engine did not answer.';
    }
    this.paint(true);
    void this.showPreview(this.currentScheme());
  }

  private currentScheme(): string {
    const text = this.pattern.input.value.trim();
    return text || 'default';
  }

  private async save(patch: Partial<Settings>, ok: string): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.sync();
    const done = pendingClass(this.output);
    let saved = false;
    try {
      this.settings = await putSettings(patch);
      this.seq++;
      this.said = ok;
      saved = true;
    } catch (err) {
      this.said = err instanceof ApiError ? err.message : 'The change could not be saved.';
    } finally {
      this.busy = false;
      done();
      this.paint(true);
    }
    return saved;
  }

  private async setFolder(raw: string): Promise<void> {
    if (!this.settings) return;
    const path = raw.trim();
    if (!path) {
      await this.save({ downloadDir: '' }, 'Using the default output folder.');
      return;
    }
    if (path !== this.settings.downloadDir) await this.save({ downloadDir: path }, 'Output folder saved.');
  }

  private async pick(): Promise<void> {
    if (!inDesktop()) return;
    try {
      const picked = await pickOutputFolder(t('Choose the output folder'));
      if (picked) await this.setFolder(picked);
    } catch (err) {
      this.said = err instanceof Error ? err.message : typeof err === 'string' ? err : 'The folder could not be chosen.';
      this.paint();
    }
  }

  private edited(value: string): void {
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.showPreview(value.trim() || 'default', true), PREVIEW_DELAY_MS);
  }

  private async showPreview(scheme: string, persist = false): Promise<void> {
    const mine = ++this.previewSeq;
    try {
      const made = await previewFileName(scheme, 'png');
      if (mine !== this.previewSeq) return;
      this.valid = made.ok;
      setText(this.preview, made.ok ? t('Example: {name}').replace('{name}', made.name) : '');
      setText(this.problem, made.ok ? '' : made.message);
      if (made.ok && persist && this.settings && this.settings.namingScheme !== scheme) {
        this.settings = await putSettings({ namingScheme: scheme });
      }
    } catch (err) {
      if (mine !== this.previewSeq) return;
      this.valid = false;
      setText(this.preview, '');
      setText(this.problem, err instanceof ApiError ? err.message : t('The engine did not answer.'));
    }
  }

  private sync(): void {
    const ready = !!this.settings && !this.busy;
    const desktop = inDesktop();
    setDisabled(this.folder.input, !ready);
    setDisabled(this.useDefault, !ready);
    setDisabled(this.change, !ready || !desktop);
    setDisabled(this.open, !this.settings || !desktop);
    setDisabled(this.pattern.input, !this.settings);
    setDisabled(this.reset, !this.settings);
    setDisabled(q<HTMLInputElement>(this.ask.el, 'input'), !ready);
    setDisabled(q<HTMLInputElement>(this.auto.el, 'input'), !ready);
    for (const chip of Array.from(this.chips.querySelectorAll<HTMLButtonElement>('button'))) setDisabled(chip, !this.settings);
    setTitle(this.change, desktop ? '' : t(BROWSER_PICK));
    setTitle(this.open, desktop ? '' : t(BROWSER_OPEN));
  }

  private paint(force = false): void {
    const s = this.settings;
    const typing = (n: HTMLInputElement): boolean => document.activeElement === n && !force;
    const folder = s?.downloadDir ?? '';
    if (this.folder.input.value !== folder && !typing(this.folder.input)) this.folder.input.value = folder;
    this.ask.set(!!s?.askLocation);
    this.auto.set(!!s?.autoDownload);
    const stored = s && s.namingScheme !== 'default' ? s.namingScheme : '';
    if (!typing(this.pattern.input) && this.pattern.input.value !== stored && this.valid) this.pattern.input.value = stored;
    this.sync();
    const base = s ? (inDesktop() ? '' : t(BROWSER_PICK)) : this.loadError ? `${this.loadError} ${t('Output settings are unavailable.')}` : '';
    setText(this.outputNote, this.said ? t(this.said) : base);
  }
}
