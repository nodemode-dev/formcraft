import { ApiError, capabilities, getSettings, putSettings, type Capabilities, type Settings } from '../../io/api';
import { checkRow, selectRow, textRow } from '../controls';
import { el, pendingClass, q, setDisabled, setHidden, setText, setTitle } from '../dom';
import { onLanguage, t } from '../i18n';
import { icon } from '../icons';
import { inDesktop, invokeHost } from '../prefs';
import { exampleName } from '../save-media';

type Area = 'downloads' | 'naming' | 'data';

const PATTERN_START = '{model}_{date}_{HH}{mm}{SS}';
const BROWSER_PICK = 'Folder picking works in the desktop app. Type the path instead.';
const BROWSER_SHOW = 'Showing a folder works in the desktop app.';
const TOKENS = 'Tokens: {model}, {name}, {date}, {YYYY}, {YY}, {MM}, {DD}, {HH}, {mm}, {SS}, {batch_index}. The extension is added for you, and a number is added when a run makes several files.';
const DOWNLOADS_NOTE = 'Downloads are saved here under the file name pattern below. A file that already exists is never overwritten.';

function button(english: string, kind: string, withIcon?: string): HTMLButtonElement {
  const b = el<HTMLButtonElement>(`<button class="cv-btn${kind ? ` cv-btn-${kind}` : ''}" type="button">${withIcon ? icon(withIcon, 14) : ''}<span class="fc-lbl"></span></button>`);
  const label = q(b, '.fc-lbl');
  label.dataset.en = english;
  setText(label, t(english));
  return b;
}

export class LibraryFilesPanel {
  readonly downloads: HTMLElement;
  readonly naming: HTMLElement;
  readonly data: HTMLElement;

  private readonly folder = textRow('Download folder', (v) => void this.setFolder(v), { placeholder: 'Full path of a folder', maxLength: 1024 });
  private readonly choose = button('Choose...', 'ghost', 'folderOpen');
  private readonly useDefault = button('Use default', 'ghost');
  private readonly showFolder = button('Show', 'ghost');
  private readonly auto = checkRow('Save every result to the download folder automatically', (v) => void this.save('downloads', { autoDownload: v }, v ? 'Results will be saved to the download folder.' : 'Results stay in the library until you download them.'));
  private readonly ask = checkRow('Ask where to save each file', (v) => void this.save('downloads', { askLocation: v }, v ? 'You will be asked where each file goes.' : 'Files go to the download folder without asking.'));
  private readonly previewBox = el('<div class="fc-save-preview"><p class="cv-note fc-sp-folder"></p><p class="cv-note fc-sp-name"></p></div>');
  private readonly previewFolder = q(this.previewBox, '.fc-sp-folder');
  private readonly previewName = q(this.previewBox, '.fc-sp-name');
  private readonly downloadsNote = el('<p class="cv-note fc-files-note" role="status"></p>');

  private readonly mode = selectRow('File names', [['default', 'Standard: model and date'], ['custom', 'Custom pattern']], (v) => void this.modeChange(v));
  private readonly pattern = textRow('Pattern', () => undefined, { placeholder: PATTERN_START, maxLength: 200 });
  private readonly savePattern = button('Save pattern', 'ghost');
  private readonly patternBar = el('<div class="cv-prefs-bar fc-pattern" hidden></div>');
  private readonly namingNote = el('<p class="cv-note fc-files-note" role="status"></p>');

  private readonly dataPath = textRow('Data folder', () => undefined);
  private readonly showData = button('Show', 'ghost');
  private readonly dataNote = el('<p class="cv-note fc-files-note" role="status"></p>');

  private settings: Settings | null = null;
  private caps: Capabilities | null = null;
  private loadError = '';
  private draft = false;
  private busy = false;
  private seq = 0;
  private readonly said: Record<Area, string> = { downloads: '', naming: '', data: '' };

  constructor() {
    this.dataPath.input.readOnly = true;

    const folderBar = el('<div class="cv-prefs-bar"></div>');
    folderBar.append(this.choose, this.useDefault, this.showFolder);
    this.downloads = el('<div class="cv-panel-section fc-downloads"></div>');
    this.downloads.append(this.folder.el, folderBar, this.auto.el, this.ask.el, this.previewBox, this.downloadsNote);

    this.patternBar.append(this.pattern.el, this.savePattern);
    const help = el('<p class="cv-note"></p>');
    help.dataset.en = TOKENS;
    setText(help, t(TOKENS));
    this.naming = el('<div class="cv-panel-section fc-naming"></div>');
    this.naming.append(this.mode.el, this.patternBar, help, this.namingNote);

    const dataBar = el('<div class="cv-prefs-bar"></div>');
    dataBar.append(this.showData);
    this.data = el('<div class="cv-panel-section fc-data"></div>');
    this.data.append(this.dataPath.el, dataBar, this.dataNote);

    this.choose.addEventListener('click', () => void this.pick());
    this.useDefault.addEventListener('click', () => void this.save('downloads', { downloadDir: '' }, 'Using the default download folder.'));
    this.showFolder.addEventListener('click', () => void this.reveal(this.settings?.downloadDir ?? '', 'downloads'));
    this.showData.addEventListener('click', () => void this.reveal(this.caps?.dataDir ?? '', 'data'));
    this.savePattern.addEventListener('click', () => void this.savePatternNow());
    this.pattern.input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      void this.savePatternNow();
    });
    this.folder.input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') this.folder.input.blur();
    });
    this.paint();
    onLanguage(() => this.paint());
  }

  async refresh(): Promise<void> {
    const mine = ++this.seq;
    this.draft = false;
    const [s, c] = await Promise.allSettled([getSettings(), capabilities()]);
    if (mine !== this.seq) return;
    this.settings = s.status === 'fulfilled' ? s.value : null;
    this.caps = c.status === 'fulfilled' ? c.value : null;
    this.said.downloads = '';
    this.said.naming = '';
    this.said.data = '';
    const failure = s.status === 'rejected' ? s.reason : c.status === 'rejected' ? c.reason : null;
    this.loadError = failure ? (failure instanceof ApiError ? failure.message : 'The engine did not answer.') : '';
    this.paint(true);
  }

  private modeSelect(): HTMLSelectElement {
    return q<HTMLSelectElement>(this.mode.el, 'select');
  }

  private say(area: Area, english: string): void {
    this.said[area] = english;
    this.paint();
  }

  private async save(area: Area, patch: Partial<Settings>, ok: string): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.syncDisabled();
    const done = pendingClass(area === 'downloads' ? this.downloads : this.naming);
    let saved = false;
    try {
      this.settings = await putSettings(patch);
      this.seq++;
      this.said[area] = ok;
      saved = true;
    } catch (err) {
      this.said[area] = err instanceof ApiError ? err.message : 'The change could not be saved.';
    } finally {
      this.busy = false;
      done();
      this.paint(true);
    }
    return saved;
  }

  private async setFolder(raw: string): Promise<void> {
    const path = raw.trim();
    if (!this.settings) return;
    if (!path) {
      await this.save('downloads', { downloadDir: '' }, 'Using the default download folder.');
      return;
    }
    if (path === this.settings.downloadDir) return;
    await this.save('downloads', { downloadDir: path }, 'Download folder saved.');
  }

  private async pick(): Promise<void> {
    if (!inDesktop()) return;
    try {
      const picked = await invokeHost<string | null>('pick_folder', { title: t('Choose the download folder') });
      if (picked) await this.setFolder(picked);
    } catch (err) {
      this.say('downloads', err instanceof Error ? err.message : typeof err === 'string' ? err : 'The folder could not be chosen.');
    }
  }

  private async reveal(path: string, area: Area): Promise<void> {
    if (!inDesktop() || !path) return;
    try {
      await invokeHost<void>('reveal_path', { path });
    } catch (err) {
      const text = err instanceof Error ? err.message : typeof err === 'string' ? err : 'The folder could not be shown.';
      this.say(area, text);
    }
  }

  private async modeChange(value: string): Promise<void> {
    if (value === 'default') {
      this.draft = false;
      if (this.settings && this.settings.namingScheme !== 'default') await this.save('naming', { namingScheme: 'default' }, 'File names use the standard pattern.');
      else this.paint(true);
      return;
    }
    this.draft = true;
    if (!this.pattern.input.value.trim()) this.pattern.input.value = PATTERN_START;
    this.paint();
    this.pattern.input.focus();
  }

  private async savePatternNow(): Promise<void> {
    const value = this.pattern.input.value.trim();
    if (!value) {
      this.say('naming', 'The pattern cannot be empty.');
      return;
    }
    if (await this.save('naming', { namingScheme: value }, 'File names will follow this pattern.')) this.draft = false;
  }

  private syncDisabled(): void {
    const ready = !!this.settings && !this.busy;
    setDisabled(this.folder.input, !ready);
    setDisabled(this.useDefault, !ready);
    setDisabled(this.modeSelect(), !ready);
    setDisabled(this.pattern.input, !ready);
    setDisabled(this.savePattern, !ready);
    setDisabled(q<HTMLInputElement>(this.auto.el, 'input'), !ready);
    setDisabled(q<HTMLInputElement>(this.ask.el, 'input'), !ready);
    const desktop = inDesktop();
    setDisabled(this.choose, !ready || !desktop);
    setDisabled(this.showFolder, !this.settings || !desktop);
    setDisabled(this.showData, !this.caps || !desktop);
    setTitle(this.choose, desktop ? '' : t(BROWSER_PICK));
    setTitle(this.showFolder, desktop ? '' : t(BROWSER_SHOW));
    setTitle(this.showData, desktop ? '' : t(BROWSER_SHOW));
  }

  private paint(force = false): void {
    const s = this.settings;
    const typing = (n: HTMLInputElement): boolean => document.activeElement === n && !force;
    const folder = s?.downloadDir ?? '';
    if (this.folder.input.value !== folder && !typing(this.folder.input)) this.folder.input.value = folder;
    this.auto.set(!!s?.autoDownload);
    this.ask.set(!!s?.askLocation);
    this.paintPreview();

    const custom = this.draft || (!!s && s.namingScheme !== 'default');
    const select = this.modeSelect();
    const wanted = custom ? 'custom' : 'default';
    if (select.value !== wanted) select.value = wanted;
    if (s && s.namingScheme !== 'default' && !typing(this.pattern.input) && !this.draft && this.pattern.input.value !== s.namingScheme) this.pattern.input.value = s.namingScheme;
    setHidden(this.patternBar, !custom);

    this.dataPath.set(this.caps?.dataDir ?? '');
    this.syncDisabled();

    const base = s ? (inDesktop() ? DOWNLOADS_NOTE : `${DOWNLOADS_NOTE} ${BROWSER_PICK}`) : this.loadError ? `${this.loadError} Download settings are unavailable.` : '';
    setText(this.downloadsNote, t(this.said.downloads || base));
    setText(this.namingNote, t(this.said.naming || (!s && this.loadError ? `${this.loadError} File naming is unavailable.` : '')));
    setText(this.dataNote, this.dataText());
  }

  private paintPreview(): void {
    const s = this.settings;
    if (!s) {
      setText(this.previewFolder, '');
      setText(this.previewName, '');
      return;
    }
    const sample = exampleName(s.namingScheme, { model: 'sample', name: 'sample', ext: 'png' });
    let where: string;
    if (!s.askLocation) where = t('Folder: {folder}').replace('{folder}', s.downloadDir);
    else if (inDesktop()) where = t('Folder: you choose each time.');
    else where = t('Folder: your browser asks for a single file. Several files at once go to {folder}.').replace('{folder}', s.downloadDir);
    setText(this.previewFolder, where);
    setText(this.previewName, t(s.askLocation ? 'Suggested file name: {name}' : 'Example file name: {name}').replace('{name}', sample));
  }

  private dataText(): string {
    const c = this.caps;
    if (this.said.data) return t(this.said.data);
    if (!c) return this.loadError ? t(`${this.loadError} The data folder is unknown.`) : '';
    const why = c.dataDirSource === 'override' ? 'Set by the FORMCRAFT_DATA_DIR variable when the engine started.' : 'The default place on this system. Set FORMCRAFT_DATA_DIR before starting formcraft to keep it elsewhere.';
    return `${t(why)} ${t("The library, thumbnails, job history, engine settings and logs live here. Window preferences (this page, theme, shortcuts) are kept in the web view's storage on this device.")}`;
  }
}
