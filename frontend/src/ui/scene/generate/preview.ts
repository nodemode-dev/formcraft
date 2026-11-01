import { recreate, makeVideo } from '../../../engine/handoff';
import { jobs as jobStore } from '../../../engine/jobs';
import { models } from '../../../engine/models';
import { getJob, mediaThumbUrl, type GenerateRequest, type Media } from '../../../io/api';
import { confirmAndDelete } from '../../delete-media';
import { el, q, setAttr, setClass, setHidden, setStyleVar, setText, setTitle, swapMedia } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import { openLightbox, type LightboxAction } from '../../lightbox/lightbox';
import { saveMedia } from '../../save-media';
import { toast } from '../../toasts';
import type { SceneContext } from '../context';
import { zoomOf } from './dock';
import type { Memory } from './memory';

const SHELL =
  `<div class="fc-gen-prev" role="status" aria-live="polite" data-state="none" hidden>` +
  `<button class="fc-gen-prev-card" type="button">` +
  `<span class="fc-gen-prev-pic"><span class="fc-gen-prev-ico">${icon('image', 20)}</span><img alt="" draggable="false" hidden>` +
  `<span class="fc-gen-prev-wait" hidden><span class="fc-gen-prev-spin">${icon('loading', 20)}</span></span>` +
  `<span class="fc-gen-prev-bad" hidden>${icon('warning', 20)}</span></span>` +
  `<span class="fc-gen-prev-meta"><span class="fc-gen-prev-title"></span><span class="fc-gen-prev-sub"></span></span></button>` +
  `<button class="cv-icon-btn fc-gen-prev-x" type="button" data-en-title="Dismiss" title="${t('Dismiss')}" aria-label="${t('Dismiss')}" hidden>${icon('close', 14)}</button></div>`;

const GAP = 8;

const ratio = (aspect: string): string => aspect.replace(':', ' / ');

export class PreviewBox {
  readonly el: HTMLElement;

  private readonly card: HTMLButtonElement;
  private readonly img: HTMLImageElement;
  private readonly ico: HTMLElement;
  private readonly wait: HTMLElement;
  private readonly bad: HTMLElement;
  private readonly title: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly x: HTMLButtonElement;
  private src = '';
  private aspect = '';
  private seq = 0;
  private lifted = -1;
  private readonly watcher: ResizeObserver | null;

  constructor(private readonly ctx: SceneContext, private readonly memory: Memory) {
    this.el = el(SHELL);
    this.card = q<HTMLButtonElement>(this.el, '.fc-gen-prev-card');
    this.img = q<HTMLImageElement>(this.el, 'img');
    this.ico = q(this.el, '.fc-gen-prev-ico');
    this.wait = q(this.el, '.fc-gen-prev-wait');
    this.bad = q(this.el, '.fc-gen-prev-bad');
    this.title = q(this.el, '.fc-gen-prev-title');
    this.sub = q(this.el, '.fc-gen-prev-sub');
    this.x = q<HTMLButtonElement>(this.el, '.fc-gen-prev-x');

    this.card.addEventListener('click', () => this.open());
    this.x.addEventListener('click', () => memory.dismiss());
    this.img.addEventListener('error', () => {
      this.src = '';
      setHidden(this.img, true);
      setHidden(this.ico, false);
    });
    for (const type of ['pointerdown', 'mousedown', 'dblclick', 'contextmenu', 'wheel'] as const) {
      this.el.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
    }
    memory.events.on('change', () => this.paint());
    ctx.editor.on('mode', () => this.paint());
    ctx.store.on('env', (keys) => {
      if (keys.includes('aspect')) this.paint();
    });
    ctx.store.on('reset', () => this.paint());
    jobStore.on('change', () => {
      if (memory.entry.shown === 'running') this.paint();
    });
    onLanguage(() => {
      relabel(this.el);
      this.paint();
    });
    this.watcher = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.clear()) : null;
    this.watcher?.observe(ctx.slots.bottom);
    this.watcher?.observe(ctx.slots.modal);
    this.paint();
  }

  private clear(): void {
    if (this.el.hidden) return;
    const z = zoomOf();
    const under = this.ctx.slots.bottom.getBoundingClientRect();
    const mine = this.el.getBoundingClientRect();
    const hit = under.height > 0 && under.width > 0 && mine.left < under.right && mine.right > under.left;
    const lift = hit ? Math.ceil(under.height / z + GAP) : 0;
    if (lift === this.lifted) return;
    this.lifted = lift;
    setStyleVar(this.el, '--fc-gen-lift', `${lift}px`);
  }

  private paint(): void {
    const e = this.memory.entry;
    const visible = this.ctx.editor.mode !== 'record' && e.shown !== 'none';
    setHidden(this.el, !visible);
    if (!visible) return;
    const aspect = this.ctx.store.doc.aspect;
    if (aspect !== this.aspect) {
      this.aspect = aspect;
      setStyleVar(this.el, '--fc-gen-ar', ratio(aspect));
    }
    if (this.el.dataset.state !== e.shown) this.el.dataset.state = e.shown;
    const media = e.media;
    const running = e.shown === 'running';
    const failed = e.shown === 'failed';
    setHidden(this.wait, !running);
    setHidden(this.bad, !failed);
    setHidden(this.x, !failed);
    const openable = e.shown === 'media' && !!media;
    setAttr(this.card, 'aria-disabled', openable ? 'false' : 'true');
    setAttr(this.card, 'tabindex', openable ? null : '-1');
    setClass(this.card, 'is-static', !openable);
    if (running) {
      const states = Array.from(e.batch.values()).map((j) => j.status);
      const live = states.includes('running');
      const model = e.last ? models.get(e.last.modelId) : undefined;
      setText(this.title, t('Generating'));
      setText(this.sub, [live ? t('Running') : t('Queued'), model?.label].filter(Boolean).join(' · '));
      setAttr(this.card, 'aria-label', t('Generating'));
    } else if (failed && e.failure) {
      setText(this.title, e.failure.title);
      setText(this.sub, e.failure.text);
      setAttr(this.card, 'aria-label', `${e.failure.title}. ${e.failure.text}`);
    } else if (media) {
      const word = media.kind === 'video' ? t('Latest video') : t('Latest image');
      setText(this.title, word);
      setText(this.sub, media.source === 'generated' && media.prompt ? media.prompt : media.name);
      setAttr(this.card, 'aria-label', `${t('Open')} ${word.toLowerCase()}`);
    }
    setTitle(this.sub, this.sub.textContent ?? '');
    this.picture(media);
    this.clear();
  }

  private picture(media: Media | null): void {
    const src = media ? mediaThumbUrl(media.id, 512) : '';
    if (src === this.src) return;
    this.src = src;
    const seq = ++this.seq;
    if (!src) {
      this.img.removeAttribute('src');
      setHidden(this.img, true);
      setHidden(this.ico, false);
      return;
    }
    swapMedia(this.img, src).then(
      () => {
        if (seq !== this.seq) return;
        setHidden(this.img, false);
        setHidden(this.ico, true);
      },
      () => {
        if (seq !== this.seq) return;
        this.src = '';
        setHidden(this.img, true);
        setHidden(this.ico, false);
      },
    );
  }

  private open(): void {
    const e = this.memory.entry;
    const media = e.media;
    if (!media || e.shown !== 'media') return;
    const actions: LightboxAction[] = media.kind === 'image' ? ['recreate', 'make-video', 'download', 'delete'] : ['download', 'delete'];
    openLightbox([media], 0, {
      actions,
      onAction: (action, item) => {
        if (action === 'recreate') void this.again(item);
        else if (action === 'make-video') makeVideo(item.id);
        else if (action === 'download') void saveMedia([item.id]);
        else if (action === 'delete') void confirmAndDelete([item.id]).then((gone) => this.memory.forget(gone));
      },
    });
  }

  private async again(m: Media): Promise<void> {
    const job = m.jobId ? (jobStore.get(m.jobId) ?? (await getJob(m.jobId).catch(() => null))) : null;
    const raw = job?.payload.request;
    const request = raw && typeof raw === 'object' ? (raw as Partial<GenerateRequest>) : null;
    if (request && request.page === 'image') {
      const done = recreate(request, 'image');
      if (!done.modelFound) toast(t('The model used for this item is no longer offered. Your other choices were restored.'), 'info', { key: 'scene-gen-model-gone' });
      return;
    }
    if (m.prompt) {
      recreate({ page: 'image', prompt: m.prompt }, 'image');
      return;
    }
    toast(t('This item has no saved prompt to recreate it from.'), 'error', { key: 'scene-gen-no-prompt' });
  }
}
