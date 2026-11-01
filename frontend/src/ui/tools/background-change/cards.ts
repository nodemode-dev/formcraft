import { mediaFileUrl, mediaThumbUrl } from '../../../io/api';
import { el, patchList, q, setAttr, setClass, setHidden, setText, setTitle } from '../../dom';
import { icon } from '../../icons';
import { onLanguage, relabel, t } from '../../i18n';
import { toast } from '../../toasts';
import type { VfxEntry } from './store';

export interface CardActions {
  retry(entry: VfxEntry): void;
  dismiss(entry: VfxEntry): void;
}

const STATUS_TEXT: Record<VfxEntry['status'], string> = { pending: 'Working', complete: 'Done', failed: 'Failed' };

function when(ms: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(ms));
  } catch {
    return '';
  }
}

function thumb(label: string, cls: string): string {
  return `<figure class="fc-vfx-in ${cls}"><div class="fc-vfx-in-box"><img alt="" decoding="async" draggable="false"></div><figcaption data-en="${label}">${label}</figcaption></figure>`;
}

async function copy(text: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    toast(t('Prompt copied.'), 'success', { key: 'vfx-copy' });
  } catch {
    toast(t('The prompt could not be copied.'), 'error', { key: 'vfx-copy' });
  }
}

function setImg(img: HTMLImageElement, src: string | null): void {
  if (!src) {
    if (img.hasAttribute('src')) img.removeAttribute('src');
    return;
  }
  if (img.getAttribute('src') !== src) {
    img.parentElement?.classList.remove('is-broken');
    img.src = src;
  }
}

export class CardList {
  readonly el: HTMLElement;
  private readonly list: HTMLElement;

  constructor(private readonly actions: CardActions) {
    this.el = el(`<div class="fc-vfx-cards"><div class="fc-vfx-grid" role="list"></div></div>`);
    this.list = q(this.el, '.fc-vfx-grid');
    onLanguage(() => relabel(this.list));
  }

  set(entries: readonly VfxEntry[]): void {
    patchList(this.list, entries, {
      key: (e) => e.id,
      create: (e) => this.make(e),
      update: (node, e) => this.paint(node, e),
    });
  }

  private make(e: VfxEntry): HTMLElement {
    const node = el(
      `<article class="fc-vfx-card" role="listitem">` +
        `<div class="fc-vfx-card-out"><div class="fc-vfx-out-fill"></div>` +
        `<div class="fc-vfx-out-state"><span class="fc-vfx-out-spin">${icon('loading', 22)}</span><span class="fc-vfx-out-text"></span></div></div>` +
        `<div class="fc-vfx-card-ins">${thumb('Source', 'is-source')}${thumb('Mask', 'is-mask')}${thumb('Reference', 'is-ref')}</div>` +
        `<div class="fc-vfx-card-head"><span class="fc-vfx-chip"></span><span class="fc-vfx-card-model"></span><span class="fc-vfx-card-when"></span></div>` +
        `<div class="fc-vfx-card-prompt"><p class="fc-vfx-prompt-text"></p>` +
        `<button class="fc-vfx-ib" type="button" data-act="copy" data-en-title="Copy the prompt">${icon('copy', 14)}</button></div>` +
        `<div class="fc-vfx-card-acts"><button class="cv-btn fc-vfx-act" type="button" data-act="try">${icon('refresh', 14)}<span data-en="Try this">Try this</span></button>` +
        `<button class="cv-btn fc-vfx-act" type="button" data-act="dismiss">${icon('close', 14)}<span data-en="Dismiss">Dismiss</span></button></div></article>`,
    );
    relabel(node);
    q(node, '[data-act="copy"]').addEventListener('click', () => {
      const entry = node.dataset.key ? this.entryOf(node) : null;
      if (entry?.prompt) void copy(entry.prompt);
    });
    q(node, '[data-act="try"]').addEventListener('click', () => {
      const entry = this.entryOf(node);
      if (entry) this.actions.retry(entry);
    });
    q(node, '[data-act="dismiss"]').addEventListener('click', () => {
      const entry = this.entryOf(node);
      if (entry) this.actions.dismiss(entry);
    });
    for (const img of Array.from(node.querySelectorAll<HTMLImageElement>('.fc-vfx-in img'))) {
      img.addEventListener('error', () => img.parentElement?.classList.add('is-broken'));
    }
    this.known.set(node, e);
    this.paint(node, e);
    return node;
  }

  private readonly known = new WeakMap<HTMLElement, VfxEntry>();

  private entryOf(node: HTMLElement): VfxEntry | null {
    return this.known.get(node) ?? null;
  }

  private paint(node: HTMLElement, e: VfxEntry): void {
    this.known.set(node, e);
    node.dataset.status = e.status;
    const chip = q(node, '.fc-vfx-chip');
    chip.dataset.status = e.status;
    setText(chip, t(STATUS_TEXT[e.status]));
    setText(q(node, '.fc-vfx-card-model'), e.resolution ? `${e.modelLabel} · ${e.resolution}` : e.modelLabel);
    setText(q(node, '.fc-vfx-card-when'), when(e.createdAt));
    const promptText = q(node, '.fc-vfx-prompt-text');
    setText(promptText, e.prompt || t('No prompt'));
    setClass(promptText, 'is-empty', !e.prompt);
    setHidden(q(node, '[data-act="copy"]'), !e.prompt);
    setImg(q<HTMLImageElement>(node, '.is-source img'), mediaThumbUrl(e.sourceId, 160));
    setImg(q<HTMLImageElement>(node, '.is-ref img'), mediaThumbUrl(e.referenceId, 160));
    const maskFig = q(node, '.is-mask');
    setHidden(maskFig, !e.maskId);
    setImg(q<HTMLImageElement>(node, '.is-mask img'), e.maskId ? mediaThumbUrl(e.maskId, 160) : null);

    const fill = q(node, '.fc-vfx-out-fill');
    const state = q(node, '.fc-vfx-out-state');
    const text = q(node, '.fc-vfx-out-text');
    const spin = q(node, '.fc-vfx-out-spin');
    setHidden(spin, e.status !== 'pending');
    if (e.status === 'complete' && e.resultId) {
      let video = fill.querySelector<HTMLVideoElement>('video');
      const src = mediaFileUrl(e.resultId);
      if (!video) {
        video = el<HTMLVideoElement>(`<video class="fc-vfx-video" controls loop muted playsinline preload="metadata"></video>`);
        video.addEventListener('error', () => {
          setHidden(state, false);
          setText(text, t('The result is no longer in the library.'));
        });
        fill.append(video);
      }
      if (video.getAttribute('src') !== src) {
        video.poster = mediaThumbUrl(e.resultId, 480);
        video.src = src;
      }
      setHidden(state, true);
    } else {
      fill.querySelector('video')?.remove();
      setHidden(state, false);
      setText(text, e.status === 'failed' ? e.error || t('The run did not finish.') : t('Rendering your video. This can take a few minutes.'));
    }
    setAttr(q(node, '[data-act="dismiss"]'), 'aria-label', t('Dismiss'));
    setTitle(q(node, '[data-act="try"]'), t('Put these inputs back in the prompt box'));
  }
}
