import { ApiError, request, type Job } from '../io/api';
import type { EditFormat, EditQuality } from '../io/api-edit';
import { checkRow, selectRow } from './controls';
import { Dialog } from './dialogs';
import { el, setDisabled, setHidden, setText } from './dom';
import { t } from './i18n';
import { inDesktop, invokeHost } from './prefs';
import { toast } from './toasts';

export interface BinariesStatus {
  available: boolean;
  source: 'bundled' | 'shared' | 'system' | 'sibling' | 'none';
  version: string | null;
  ffmpeg: string | null;
  ffprobe: string | null;
  verified: boolean | null;
  licenceTexts: boolean;
  release: string;
  downloading: boolean;
  lastError: string | null;
  fetching?: boolean;
  encoders?: { available: boolean; mp4: boolean; webm: boolean; h264: string | null } | null;
}

export interface EncoderState {
  installed: boolean;
  running: boolean;
  version: string | null;
  page: string;
  presets: Array<{ id: string; label: string }>;
}

export interface EncoderSent {
  sent: boolean;
  how: 'queue' | 'opened' | 'missing';
  page?: string;
}

export interface RenderSpec {
  type: 'sequence' | 'concat';
  preset?: string;
  format?: EditFormat;
  quality?: EditQuality;
  fps?: number | { num: number; den: number };
  width?: number;
  height?: number;
  framesDir?: string;
  mediaIds?: string[];
  paths?: string[];
  audioMediaId?: string;
  audioPath?: string;
  name?: string;
  timeoutSec?: number;
}

export interface RenderingPrefs {
  format: EditFormat;
  quality: EditQuality;
  offerEncoder: boolean;
}

const KEY = 'formcraft.rendering';
const QUALITIES: readonly EditQuality[] = ['low', 'medium', 'high', 'veryhigh'];
const DEFAULTS: RenderingPrefs = { format: 'mp4', quality: 'high', offerEncoder: true };

export const getBinaries = (): Promise<BinariesStatus> => request('GET', '/render/binaries');
export const checkBinaries = (fetch = false): Promise<BinariesStatus> => request('POST', '/render/binaries/check', { fetch });
export const getEncoder = (): Promise<EncoderState> => request('GET', '/render/formencoder');
export const startRender = (spec: RenderSpec): Promise<Job> => request('POST', '/render', spec);
export const cancelRender = (jobId: string): Promise<Job> => request('POST', `/render/${encodeURIComponent(jobId)}/cancel`, {});
const postToEncoder = (mediaId: string, preset: string | null, start: boolean): Promise<EncoderSent> => request('POST', '/render/formencoder/send', { mediaId, preset, start });

export function readRenderingPrefs(): RenderingPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<RenderingPrefs> | null;
    if (!raw || typeof raw !== 'object') return { ...DEFAULTS };
    return {
      format: raw.format === 'webm' ? 'webm' : 'mp4',
      quality: QUALITIES.includes(raw.quality as EditQuality) ? (raw.quality as EditQuality) : 'high',
      offerEncoder: raw.offerEncoder !== false,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function writeRenderingPrefs(patch: Partial<RenderingPrefs>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readRenderingPrefs(), ...patch }));
  } catch {
    return;
  }
}

function openPage(url: string): void {
  if (inDesktop()) {
    void invokeHost<void>('open_url', { url }).catch(() => undefined);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

function why(err: unknown, fallback: string): string {
  return err instanceof ApiError && err.message ? err.message : t(fallback);
}

let picker: PresetPicker | null = null;

class PresetPicker extends Dialog {
  private readonly select = el<HTMLSelectElement>('<select class="cv-input"></select>');
  private readonly start = el<HTMLInputElement>('<input type="checkbox">');
  private readonly note = el('<p class="cv-note" role="status"></p>');
  private readonly sendBtn: HTMLButtonElement;
  private mediaId = '';

  constructor() {
    super('Send to FormEncoder', 420);
    this.field('Preset', this.select);
    const row = el('<label class="cv-field cv-check"><span></span></label>');
    const label = row.querySelector('span') as HTMLElement;
    label.dataset.en = 'Start encoding at once';
    setText(label, t('Start encoding at once'));
    row.append(this.start);
    this.body.append(row, this.note);
    this.button('Cancel', 'ghost', () => this.close());
    this.sendBtn = this.button('Send', 'primary', () => void this.send());
  }

  show(mediaId: string, state: EncoderState): void {
    this.mediaId = mediaId;
    if (!this.select.options.length) {
      for (const p of state.presets) {
        const o = document.createElement('option');
        o.value = p.id;
        o.textContent = p.label;
        this.select.append(o);
      }
    }
    setText(this.note, state.running ? t('FormEncoder is open. The file joins its queue with this preset.') : t('FormEncoder is not open. It opens with the file in its queue; choose the preset there.'));
    setDisabled(this.select, !state.running);
    setDisabled(this.start, !state.running);
    setDisabled(this.sendBtn, false);
    this.open(this.select);
  }

  private async send(): Promise<void> {
    setDisabled(this.sendBtn, true);
    try {
      const done = await postToEncoder(this.mediaId, this.select.disabled ? null : this.select.value, this.start.checked);
      this.close();
      if (done.how === 'missing') notInstalled(done.page ?? '');
      else toast(done.how === 'queue' ? t('Sent to FormEncoder.') : t('Opening FormEncoder with the file.'), 'success', { key: 'formencoder-send' });
    } catch (err) {
      setDisabled(this.sendBtn, false);
      toast(why(err, 'The file could not be sent to FormEncoder.'), 'error', { key: 'formencoder-send' });
    }
  }
}

function notInstalled(page: string): void {
  toast(t('FormEncoder is not installed.'), 'info', {
    key: 'formencoder-missing',
    actions: page ? [{ label: t('Get FormEncoder'), run: () => openPage(page) }] : [],
  });
}

export function encoderOffered(): boolean {
  return readRenderingPrefs().offerEncoder;
}

export async function sendToFormEncoder(mediaId: string): Promise<void> {
  let state: EncoderState;
  try {
    state = await getEncoder();
  } catch (err) {
    toast(why(err, 'FormEncoder could not be looked for.'), 'error', { key: 'formencoder-send' });
    return;
  }
  if (!state.installed && !state.running) {
    notInstalled(state.page);
    return;
  }
  picker ??= new PresetPicker();
  picker.show(mediaId, state);
}

const SOURCE_TEXT: Record<BinariesStatus['source'], string> = {
  bundled: 'Bundled with formcraft',
  shared: 'Form family download (formai-binaries)',
  sibling: 'Shared from another Form app',
  system: 'Installed on this computer',
  none: 'None found',
};

export function buildRenderingPrefs(): { binaries: HTMLElement[]; defaults: HTMLElement[]; encoder: HTMLElement[] } {
  const prefs = readRenderingPrefs();
  const facts: HTMLElement[] = [];
  const rows = new Map<string, HTMLElement>();
  for (const [id, label] of [
    ['source', 'ffmpeg in use'],
    ['version', 'Version'],
    ['path', 'Program'],
    ['check', 'Checked against the family record'],
  ] as const) {
    const row = el('<div class="cv-field"><span></span><span class="fc-prefs-value">-</span></div>');
    const name = row.firstElementChild as HTMLElement;
    name.dataset.en = label;
    setText(name, t(label));
    rows.set(id, row.lastElementChild as HTMLElement);
    facts.push(row);
  }
  const status = el('<p class="cv-note" role="status"></p>');
  const check = el<HTMLButtonElement>('<button class="cv-btn" type="button"></button>');
  check.dataset.en = 'Check binaries';
  setText(check, t('Check binaries'));
  const fetch = el<HTMLButtonElement>('<button class="cv-btn cv-btn-ghost" type="button" hidden></button>');
  fetch.dataset.en = 'Download ffmpeg';
  setText(fetch, t('Download ffmpeg'));
  const buttons = el('<div class="cv-prefs-bar"></div>');
  buttons.append(check, fetch);

  const paint = (s: BinariesStatus): void => {
    setText(rows.get('source') as HTMLElement, t(SOURCE_TEXT[s.source] ?? s.source));
    setText(rows.get('version') as HTMLElement, s.version ?? '-');
    setText(rows.get('path') as HTMLElement, s.ffmpeg ?? '-');
    setText(rows.get('check') as HTMLElement, s.verified === true ? t('Matches') : s.verified === false ? t('Differs (replaced by hand)') : t('Not recorded'));
    const enc = s.encoders;
    let note = s.downloading || s.fetching ? t('Downloading ffmpeg {release} from formai-binaries...').replace('{release}', s.release) : '';
    if (!note && !s.available) note = s.lastError ?? t('No ffmpeg was found. Download the Form family build, or install ffmpeg and check again.');
    if (!note && enc) note = enc.mp4 || enc.webm ? t('Can render {list}.').replace('{list}', [enc.mp4 ? `MP4 (${enc.h264 ?? 'H.264'})` : '', enc.webm ? 'WebM (VP9)' : ''].filter(Boolean).join(', ')) : t('This ffmpeg cannot encode MP4 or WebM here.');
    setText(status, note);
    setHidden(fetch, s.available || s.downloading === true);
  };
  const run = async (download: boolean): Promise<void> => {
    setDisabled(check, true);
    setDisabled(fetch, true);
    setText(status, t('Checking...'));
    try {
      paint(await checkBinaries(download));
    } catch (err) {
      setText(status, why(err, 'The binaries could not be checked.'));
    } finally {
      setDisabled(check, false);
      setDisabled(fetch, false);
    }
  };
  check.addEventListener('click', () => void run(false));
  fetch.addEventListener('click', () => void run(true));
  void getBinaries().then(paint, () => setText(status, t('The engine did not answer.')));

  const format = selectRow('Default format', [['mp4', 'MP4 (H.264 and AAC)'], ['webm', 'WebM (VP9 and Opus)']], (v) => writeRenderingPrefs({ format: v === 'webm' ? 'webm' : 'mp4' }));
  const quality = selectRow('Default quality', [['low', 'Low'], ['medium', 'Medium'], ['high', 'High'], ['veryhigh', 'Very high']], (v) => writeRenderingPrefs({ quality: v as EditQuality }));
  format.set(prefs.format);
  quality.set(prefs.quality);

  const offer = checkRow('Offer Send to FormEncoder', (v) => writeRenderingPrefs({ offerEncoder: v }));
  offer.set(prefs.offerEncoder);
  const found = el('<p class="cv-note" role="status"></p>');
  void getEncoder().then(
    (s) => setText(found, s.running ? t('FormEncoder {v} is open.').replace('{v}', s.version ?? '') : s.installed ? t('FormEncoder is installed but not open.') : t('FormEncoder is not installed.')),
    () => setText(found, ''),
  );

  return { binaries: [...facts, buttons, status], defaults: [format.el, quality.el], encoder: [offer.el, found] };
}
