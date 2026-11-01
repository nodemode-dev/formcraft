import '../../styles/upload.css';
import { ApiError, mediaThumbUrl, request, type Media, type MediaKind } from '../../io/api';
import { Dialog } from '../dialogs';
import { el, escapeHtml, patchList, q, setAttr, setClass, setDisabled, setHidden, setHtml, setText } from '../dom';
import { t, tn } from '../i18n';
import { icon } from '../icons';
import { coverKey, ensureCover } from '../viewers/cover';

const MAX_BYTES = 50 * 1024 * 1024;
const PARALLEL = 3;
const DEFAULT_KINDS: MediaKind[] = ['image', 'video', 'audio', 'model', 'splat'];

const EXT: Partial<Record<MediaKind, string[]>> = {
  image: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tif', 'tiff', 'avif', 'heic'],
  video: ['mp4', 'mov', 'webm', 'mkv', 'avi', 'mpg', 'mpeg', 'm4v', 'ogv', '3gp'],
  audio: ['mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'aiff', 'aif', 'amr'],
  model: ['glb', 'gltf', 'obj', 'stl', 'usdz', 'fbx', 'ply', 'dae'],
  splat: ['spz', 'splat', 'ksplat', 'ply'],
};
const MIME_PREFIX: Partial<Record<MediaKind, string>> = { image: 'image/', video: 'video/', audio: 'audio/' };
const KIND_ICON: Record<string, string> = { image: 'image', video: 'video', audio: 'audio', model: 'cube', splat: 'globe', other: 'newFile' };
const KIND_PLURAL: Record<string, string> = { image: 'Images', video: 'Videos', audio: 'Audio', model: '3D models', splat: '3D worlds', other: 'Files' };
const KIND_SINGLE: Record<string, string> = { image: 'an image', video: 'a video', audio: 'an audio file', model: 'a 3D model', splat: 'a 3D world', other: 'a file of another kind' };

type State = 'waiting' | 'uploading' | 'done' | 'failed';

interface Row {
  id: number;
  file: File;
  kind: string;
  state: State;
  reason: string;
  retry: boolean;
  media: Media | null;
  preview: string | null;
  abort: AbortController | null;
  cover: 'idle' | 'making' | 'ready';
}

const extOf = (name: string): string => {
  const at = name.lastIndexOf('.');
  return at > 0 ? name.slice(at + 1).toLowerCase() : '';
};

function guessKind(file: File): string {
  const ext = extOf(file.name);
  for (const k of ['image', 'video', 'audio', 'model', 'splat'] as MediaKind[]) {
    if (EXT[k]?.includes(ext)) return k;
  }
  for (const k of ['image', 'video', 'audio'] as MediaKind[]) {
    const prefix = MIME_PREFIX[k];
    if (prefix && file.type.startsWith(prefix)) return k;
  }
  return 'other';
}

function allowed(file: File, kinds: MediaKind[]): boolean {
  const ext = extOf(file.name);
  return kinds.some((k) => !!EXT[k]?.includes(ext) || (!!MIME_PREFIX[k] && file.type.startsWith(MIME_PREFIX[k] as string)));
}

function acceptList(kinds: MediaKind[]): string {
  const parts: string[] = [];
  for (const k of kinds) {
    const prefix = MIME_PREFIX[k];
    if (prefix) parts.push(`${prefix}*`);
    for (const ext of EXT[k] ?? []) parts.push(`.${ext}`);
  }
  return Array.from(new Set(parts)).join(',');
}

function sizeText(n: number): string {
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

const word = (english: string): string => escapeHtml(t(english));

class UploadDialog extends Dialog {
  private readonly zone: HTMLButtonElement;
  private readonly zoneHint: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly list: HTMLElement;
  private readonly summary: HTMLElement;
  private readonly retryAll: HTMLButtonElement;
  private readonly done: HTMLButtonElement;
  private rows: Row[] = [];
  private kinds: MediaKind[] = DEFAULT_KINDS;
  private nextId = 1;
  private active = 0;
  private depth = 0;
  private pending: Promise<Media[]> | null = null;
  private settle: ((items: Media[]) => void) | null = null;

  constructor() {
    super('Upload files', 520);
    this.zone = el<HTMLButtonElement>(
      `<button class="fc-up-zone" type="button">${icon('upload', 28)}<span class="fc-up-zone-title" data-en="Upload a file or drop it here">${word('Upload a file or drop it here')}</span><span class="fc-up-zone-hint"></span></button>`,
    );
    this.zoneHint = q(this.zone, '.fc-up-zone-hint');
    this.input = el<HTMLInputElement>('<input type="file" multiple hidden tabindex="-1" aria-hidden="true">');
    this.list = el('<ul class="fc-up-list" hidden></ul>');
    this.summary = el('<p class="cv-note fc-up-summary" aria-live="polite"></p>');
    this.body.append(this.zone, this.list, this.summary, this.input);
    this.retryAll = this.button('Retry failed', 'ghost', () => this.retryFailed());
    this.retryAll.classList.add('cv-btn-apart');
    this.retryAll.hidden = true;
    this.done = this.button('Done', 'primary', () => this.close());
    this.onClose = () => this.finish();
    this.wire();
  }

  begin(kinds: MediaKind[]): Promise<Media[]> {
    if (this.isOpen && this.pending) return this.pending;
    this.kinds = kinds.length ? kinds : DEFAULT_KINDS;
    this.rows = [];
    this.active = 0;
    this.input.accept = acceptList(this.kinds);
    const names = this.kinds.map((k) => t(KIND_PLURAL[k] ?? 'Files'));
    setText(this.zoneHint, `${names.join(', ')} · ${t('up to 50 MB each')}`);
    this.render();
    this.pending = new Promise<Media[]>((resolve) => {
      this.settle = resolve;
    });
    this.open(this.zone);
    return this.pending;
  }

  private wire(): void {
    this.zone.addEventListener('click', () => this.input.click());
    this.input.addEventListener('change', () => {
      const files = Array.from(this.input.files ?? []);
      this.input.value = '';
      this.add(files);
    });
    const hasFiles = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const over = (on: boolean): void => setClass(this.zone, 'is-over', on);
    this.scrim.addEventListener('dragenter', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      this.depth++;
      over(true);
    });
    this.scrim.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    });
    this.scrim.addEventListener('dragleave', (e) => {
      if (!hasFiles(e)) return;
      e.stopPropagation();
      this.depth = Math.max(0, this.depth - 1);
      if (this.depth === 0) over(false);
    });
    this.scrim.addEventListener('drop', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.stopPropagation();
      this.depth = 0;
      over(false);
      this.add(Array.from(e.dataTransfer?.files ?? []));
    });
    this.list.addEventListener('click', (e) => {
      const target = e.target instanceof Element ? e.target : null;
      const item = target?.closest<HTMLElement>('.fc-up-row');
      const row = this.rows.find((r) => String(r.id) === item?.dataset.key);
      if (!target || !row) return;
      if (target.closest('.fc-up-retry')) this.retryOne(row);
      else if (target.closest('.fc-up-remove')) this.remove(row);
    });
  }

  private add(files: File[]): void {
    for (const file of files) {
      const row: Row = { id: this.nextId++, file, kind: guessKind(file), state: 'waiting', reason: '', retry: false, media: null, preview: null, abort: null, cover: 'idle' };
      if (file.size > MAX_BYTES) {
        this.fail(row, t('Larger than 50 MB. Choose a smaller file.'), false);
      } else if (file.size === 0) {
        this.fail(row, t('That file is empty.'), false);
      } else if (!allowed(file, this.kinds)) {
        this.fail(row, t('This kind of file is not accepted here.'), false);
      } else if (row.kind === 'image') {
        try {
          row.preview = URL.createObjectURL(file);
        } catch {
          row.preview = null;
        }
      }
      this.rows.push(row);
    }
    this.render();
    this.pump();
  }

  private fail(row: Row, reason: string, retry: boolean): void {
    row.state = 'failed';
    row.reason = reason;
    row.retry = retry;
  }

  private pump(): void {
    for (const row of this.rows) {
      if (this.active >= PARALLEL) return;
      if (row.state === 'waiting') this.start(row);
    }
  }

  private start(row: Row): void {
    row.state = 'uploading';
    row.abort = new AbortController();
    const signal = row.abort.signal;
    this.active++;
    const form = new FormData();
    form.append('file', row.file, row.file.name);
    request<{ items: Media[] }>('POST', '/media/import', form, { signal })
      .then((res) => {
        const item = res.items[0];
        if (!item) {
          this.fail(row, t('The file could not be added.'), true);
        } else if (!this.kinds.includes(item.kind)) {
          const known = item.kind !== 'other' && KIND_SINGLE[item.kind];
          this.fail(row, known ? t('This is {what}, which is not accepted here.').replace('{what}', t(known)) : t('This kind of file is not accepted here.'), false);
        } else {
          row.state = 'done';
          row.media = item;
          if (item.kind === 'model' || item.kind === 'splat') this.cover(row, item);
        }
      })
      .catch((err: unknown) => {
        if (signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) return;
        if (err instanceof ApiError) {
          const transient = err.status === 0 || err.status >= 500 || err.status === 408 || err.status === 429;
          this.fail(row, err.message, transient);
        } else {
          this.fail(row, t('The file could not be added.'), true);
        }
      })
      .finally(() => {
        row.abort = null;
        this.active = Math.max(0, this.active - 1);
        if (this.rows.includes(row)) this.render();
        this.pump();
      });
    this.render();
  }

  private cover(row: Row, item: Media): void {
    row.cover = 'making';
    void ensureCover(item, { source: row.file }).then(() => {
      const key = coverKey(item);
      row.cover = key ? 'ready' : 'idle';
      if (key) row.preview = `${mediaThumbUrl(item.id, 96)}&c=${encodeURIComponent(key)}`;
      if (this.rows.includes(row)) this.render();
    });
  }

  private retryOne(row: Row): void {
    if (row.state !== 'failed' || !row.retry) return;
    row.state = 'waiting';
    row.reason = '';
    this.render();
    this.pump();
  }

  private retryFailed(): void {
    for (const row of this.rows) {
      if (row.state === 'failed' && row.retry) {
        row.state = 'waiting';
        row.reason = '';
      }
    }
    this.render();
    this.pump();
  }

  private remove(row: Row): void {
    row.abort?.abort();
    this.release(row);
    this.rows = this.rows.filter((r) => r !== row);
    this.render();
    this.pump();
  }

  private release(row: Row): void {
    if (row.preview) {
      URL.revokeObjectURL(row.preview);
      row.preview = null;
    }
  }

  private finish(): void {
    const items: Media[] = [];
    const seen = new Set<string>();
    for (const row of this.rows) {
      row.abort?.abort();
      this.release(row);
      if (row.state === 'done' && row.media && !seen.has(row.media.id)) {
        seen.add(row.media.id);
        items.push(row.media);
      }
    }
    this.rows = [];
    this.active = 0;
    this.render();
    const settle = this.settle;
    this.settle = null;
    this.pending = null;
    settle?.(items);
  }

  private render(): void {
    patchList(this.list, this.rows, {
      key: (r) => String(r.id),
      create: (r) => {
        const node = this.makeRow(r);
        this.paintRow(node, r);
        return node;
      },
      update: (node, r) => this.paintRow(node, r),
    });
    setHidden(this.list, this.rows.length === 0);
    setClass(this.zone, 'is-compact', this.rows.length > 0);
    const busy = this.rows.some((r) => r.state === 'waiting' || r.state === 'uploading');
    setDisabled(this.done, busy);
    setHidden(this.retryAll, !this.rows.some((r) => r.state === 'failed' && r.retry));
    const added = this.rows.filter((r) => r.state === 'done').length;
    const failed = this.rows.filter((r) => r.state === 'failed').length;
    let text = '';
    if (this.rows.length) {
      const bits = [tn(added, '{n} file added', '{n} files added')];
      if (failed) bits.push(tn(failed, '{n} failed', '{n} failed'));
      const left = this.rows.length - added - failed;
      if (left) bits.push(tn(left, '{n} in progress', '{n} in progress'));
      text = `${bits.join(' · ')}.`;
    }
    setText(this.summary, text);
  }

  private makeRow(r: Row): HTMLElement {
    const node = el(
      `<li class="fc-up-row"><span class="fc-up-thumb"><img alt="" hidden><span class="fc-up-glyph">${icon(KIND_ICON[r.kind] ?? 'newFile', 18)}</span></span>` +
        `<span class="fc-up-meta"><span class="fc-up-name"></span><span class="fc-up-sub"></span></span>` +
        `<span class="fc-up-state"></span>` +
        `<button class="cv-btn fc-up-retry" type="button" hidden><span data-en="Retry">${word('Retry')}</span></button>` +
        `<button class="cv-icon-btn fc-up-remove" type="button" data-en-title="Remove" title="${word('Remove')}" aria-label="${word('Remove')}">${icon('close', 14)}</button></li>`,
    );
    setText(q(node, '.fc-up-name'), r.file.name);
    setAttr(q(node, '.fc-up-name'), 'title', r.file.name);
    const img = q<HTMLImageElement>(node, 'img');
    const glyph = q(node, '.fc-up-glyph');
    img.addEventListener('error', () => {
      img.hidden = true;
      glyph.hidden = false;
    });
    this.paintThumb(node, r);
    return node;
  }

  private paintThumb(node: HTMLElement, r: Row): void {
    if (!r.preview) return;
    const img = q<HTMLImageElement>(node, 'img');
    if (img.getAttribute('src') === r.preview) return;
    img.src = r.preview;
    img.hidden = false;
    q(node, '.fc-up-glyph').hidden = true;
  }

  private paintRow(node: HTMLElement, r: Row): void {
    setAttr(node, 'data-state', r.state);
    const sub = q(node, '.fc-up-sub');
    const plain = r.cover === 'making' ? `${sizeText(r.file.size)} · ${t('Making cover...')}` : sizeText(r.file.size);
    setText(sub, r.state === 'failed' ? r.reason : plain);
    setAttr(sub, 'title', r.state === 'failed' ? r.reason : null);
    this.paintThumb(node, r);
    const label = r.state === 'waiting' ? t('Waiting') : r.state === 'uploading' ? t('Uploading...') : r.state === 'done' ? t('Added') : t('Failed');
    const glyph = r.state === 'uploading' ? icon('loading', 14) : r.state === 'done' ? icon('check', 14) : r.state === 'failed' ? icon('warning', 14) : '';
    setHtml(q(node, '.fc-up-state'), `${glyph}<span>${escapeHtml(label)}</span>`, `${r.state}:${label}`);
    setHidden(q(node, '.fc-up-retry'), !(r.state === 'failed' && r.retry));
    setHidden(q(node, '.fc-up-remove'), r.state === 'done');
  }
}

let dialog: UploadDialog | null = null;

export function openUploadDialog(opts: { kinds?: MediaKind[] } = {}): Promise<Media[]> {
  if (!document.getElementById('overlay-root')) return Promise.resolve([]);
  dialog ??= new UploadDialog();
  return dialog.begin(opts.kinds ?? DEFAULT_KINDS);
}
