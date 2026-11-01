import { getMedia, mediaThumbUrl, type Media, type MediaKind } from '../../../io/api';
import { el, q, setAttr, setClass, setDisabled, setHidden, setText } from '../../dom';
import { icon } from '../../icons';
import { onLanguage, relabel, t } from '../../i18n';
import { importMediaFiles } from '../../importer';
import { openLibraryPicker } from '../../library/library-modal';
import { PickPop } from '../../prompt/pick-pop';
import { toast } from '../../toasts';
import { fileMatches } from '../tool-shell';

export const MAX_SOURCE_SEC = 15;
const MP4 = /\.(mp4|m4v)$/i;

export interface SlotSpec {
  name: 'source' | 'reference';
  kind: MediaKind;
  label: string;
  hint: string;
  glyph: string;
}

function probeSeconds(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    const done = (n: number | null): void => {
      v.removeAttribute('src');
      v.load();
      URL.revokeObjectURL(url);
      resolve(n);
    };
    const timer = window.setTimeout(() => done(null), 8000);
    v.onloadedmetadata = () => {
      window.clearTimeout(timer);
      done(Number.isFinite(v.duration) ? v.duration : null);
    };
    v.onerror = () => {
      window.clearTimeout(timer);
      done(null);
    };
    v.src = url;
  });
}

export function secondsLabel(sec: number | null): string {
  if (sec === null || !Number.isFinite(sec)) return '';
  const s = Math.max(0, Math.round(sec * 10) / 10);
  return `${s.toFixed(s < 10 ? 1 : 0)} s`;
}

export class MediaSlot {
  readonly el: HTMLElement;
  onChange: () => void = () => undefined;

  private readonly add: HTMLButtonElement;
  private readonly fill: HTMLElement;
  private readonly img: HTMLImageElement;
  private readonly meta: HTMLElement;
  private readonly clearBtn: HTMLButtonElement;
  private readonly spin: HTMLElement;
  private readonly file: HTMLInputElement;
  private readonly pop: PickPop;
  private media: Media | null = null;
  private uploading = false;
  private seq = 0;
  private up = 0;

  constructor(private readonly spec: SlotSpec) {
    const label = spec.label;
    this.el = el(
      `<div class="fc-vfx-slot" data-slot="${spec.name}">` +
        `<button class="fc-vfx-slot-add" type="button" aria-haspopup="dialog" aria-expanded="false">${icon(spec.glyph, 18)}` +
        `<span class="fc-vfx-slot-lab" data-en="${label}">${label}</span><span class="fc-vfx-slot-hint" data-en="${spec.hint}">${spec.hint}</span></button>` +
        `<div class="fc-vfx-slot-fill" hidden><img class="fc-vfx-slot-img" alt="" decoding="async" draggable="false">` +
        `<span class="fc-vfx-slot-tag" data-en="${label}">${label}</span><span class="fc-vfx-slot-meta"></span>` +
        `<button class="fc-vfx-slot-x" type="button" data-en-title="Clear" aria-label="Clear">${icon('close', 12)}</button></div>` +
        `<span class="fc-vfx-slot-spin" hidden>${icon('loading', 18)}</span>` +
        `<input class="fc-vfx-slot-file" type="file" tabindex="-1" aria-hidden="true" hidden accept="${spec.kind === 'video' ? 'video/mp4,.mp4,.m4v' : 'image/*'}"></div>`,
    );
    this.add = q(this.el, '.fc-vfx-slot-add');
    this.fill = q(this.el, '.fc-vfx-slot-fill');
    this.img = q(this.el, '.fc-vfx-slot-img');
    this.meta = q(this.el, '.fc-vfx-slot-meta');
    this.clearBtn = q(this.el, '.fc-vfx-slot-x');
    this.spin = q(this.el, '.fc-vfx-slot-spin');
    this.file = q(this.el, '.fc-vfx-slot-file');
    this.pop = new PickPop({ anchor: this.add, label: spec.kind === 'video' ? 'Source video' : 'Reference image', className: 'fc-tool-menu-pop', prefer: 'up' });
    const kindWord = spec.kind === 'video' ? 'video' : 'image';
    this.pop.el.innerHTML =
      `<div class="fc-tool-menu"><button type="button" data-act="upload">${icon('upload', 14)}<span data-en="Upload ${kindWord}">Upload ${kindWord}</span></button>` +
      `<button type="button" data-act="library">${icon('library', 14)}<span data-en="Choose from library">Choose from library</span></button></div>`;
    this.pop.el.addEventListener('click', (e) => {
      const act = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-act]')?.dataset.act : undefined;
      if (!act) return;
      this.pop.close(true);
      if (act === 'upload') this.file.click();
      else void this.fromLibrary();
    });
    this.add.addEventListener('click', () => {
      if (!this.uploading) this.pop.toggle(() => this.pop.el.querySelector<HTMLElement>('button'));
    });
    this.clearBtn.addEventListener('click', () => this.clear());
    this.file.addEventListener('change', () => {
      const files = Array.from(this.file.files ?? []);
      this.file.value = '';
      if (files.length) void this.fromFiles(files);
    });
    this.wireDrop();
    relabel(this.el);
    setAttr(this.clearBtn, 'aria-label', t('Clear'));
    onLanguage(() => {
      relabel(this.el);
      setAttr(this.clearBtn, 'aria-label', t('Clear'));
      this.paintMeta();
    });
  }

  get value(): Media | null {
    return this.media;
  }

  get busy(): boolean {
    return this.uploading;
  }

  async setById(id: string): Promise<boolean> {
    const seq = ++this.seq;
    try {
      const m = await getMedia(id);
      if (seq !== this.seq) return false;
      return this.accept(m, false);
    } catch {
      return false;
    }
  }

  setMedia(m: Media): boolean {
    this.seq++;
    return this.accept(m, true);
  }

  clear(): void {
    this.seq++;
    if (!this.media) return;
    this.media = null;
    this.paint();
    this.onChange();
  }

  private paintMeta(): void {
    if (!this.media) return;
    setText(this.meta, this.spec.kind === 'video' ? secondsLabel(this.media.durationSec) : '');
  }

  private paint(): void {
    const m = this.media;
    setHidden(this.fill, !m);
    setHidden(this.add, m !== null);
    setClass(this.el, 'is-filled', m !== null);
    setClass(this.el, 'is-busy', this.uploading);
    setHidden(this.spin, !this.uploading);
    if (m) {
      const src = mediaThumbUrl(m.id, 192);
      if (this.img.getAttribute('src') !== src) this.img.src = src;
      setAttr(this.img, 'alt', m.name);
      this.paintMeta();
    } else {
      this.img.removeAttribute('src');
    }
    setDisabled(this.add, this.uploading);
  }

  private accept(m: Media, tell: boolean): boolean {
    if (m.kind !== this.spec.kind) {
      if (tell) toast(t(this.spec.kind === 'video' ? 'That is not a video.' : 'That is not an image.'), 'error', { key: 'vfx-kind' });
      return false;
    }
    if (this.spec.kind === 'video') {
      const okType = m.mime === 'video/mp4' || MP4.test(m.name);
      if (!okType) {
        if (tell) toast(t('The source video must be an MP4 file.'), 'error', { key: 'vfx-mp4' });
        return false;
      }
      if (m.durationSec !== null && m.durationSec > MAX_SOURCE_SEC + 0.05) {
        if (tell) toast(t('The source video is {n} s long. The limit is {max} s.').replace('{n}', String(Math.round(m.durationSec * 10) / 10)).replace('{max}', String(MAX_SOURCE_SEC)), 'error', { key: 'vfx-long' });
        return false;
      }
    }
    this.media = m;
    this.paint();
    this.onChange();
    return true;
  }

  private async fromLibrary(): Promise<void> {
    const picked = await openLibraryPicker({ kinds: [this.spec.kind], max: 1, title: t('Choose from library') });
    const hit = picked.find((m) => m.kind === this.spec.kind);
    if (hit) this.setMedia(hit);
  }

  private async fromFiles(files: File[]): Promise<void> {
    const file = files.find((f) => fileMatches(f, [this.spec.kind]));
    if (!file) {
      toast(t(this.spec.kind === 'video' ? 'That is not a video.' : 'That is not an image.'), 'error', { key: 'vfx-kind' });
      return;
    }
    if (this.spec.kind === 'video') {
      if (!(file.type === 'video/mp4' || MP4.test(file.name))) {
        toast(t('The source video must be an MP4 file.'), 'error', { key: 'vfx-mp4' });
        return;
      }
      const sec = await probeSeconds(file);
      if (sec !== null && sec > MAX_SOURCE_SEC + 0.05) {
        toast(t('The source video is {n} s long. The limit is {max} s.').replace('{n}', String(Math.round(sec * 10) / 10)).replace('{max}', String(MAX_SOURCE_SEC)), 'error', { key: 'vfx-long' });
        return;
      }
    }
    const seq = ++this.seq;
    const mine = ++this.up;
    this.uploading = true;
    this.paint();
    this.onChange();
    try {
      const items = await importMediaFiles([file]);
      if (seq !== this.seq) return;
      const hit = items.find((m) => m.kind === this.spec.kind);
      if (hit) this.accept(hit, true);
    } finally {
      if (mine === this.up) {
        this.uploading = false;
        this.paint();
        this.onChange();
      }
    }
  }

  private wireDrop(): void {
    const has = (e: DragEvent): boolean => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    this.el.addEventListener('dragover', (e) => {
      if (!has(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setClass(this.el, 'is-over', true);
    });
    this.el.addEventListener('dragleave', () => setClass(this.el, 'is-over', false));
    this.el.addEventListener('drop', (e) => {
      if (!has(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setClass(this.el, 'is-over', false);
      if (!this.uploading) void this.fromFiles(Array.from(e.dataTransfer?.files ?? []));
    });
  }
}
