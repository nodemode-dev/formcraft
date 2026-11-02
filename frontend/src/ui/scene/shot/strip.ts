import { jobs as jobStore } from '../../../engine/jobs';
import { queueForEdit } from '../../../engine/edit-handoff';
import { makeVideo, recreate } from '../../../engine/handoff';
import { studios } from '../../../engine/studios';
import { getJob, mediaThumbUrl, type GenerateRequest, type Media } from '../../../io/api';
import { confirmAndDelete } from '../../delete-media';
import { el, patchList, q, setAttr, setClass, setHidden, setStyleVar, setText, setTitle } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import { openLightbox, type LightboxAction } from '../../lightbox/lightbox';
import { saveMedia } from '../../save-media';
import { toast } from '../../toasts';
import type { SceneContext } from '../context';
import { AnimatePop } from './animate';
import type { Shot, ShotStore } from './store';

const CARD =
  `<article class="fc-shot-card" role="listitem">` +
  `<button class="fc-shot-thumb" type="button" data-act="open"><img alt="" draggable="false" hidden>` +
  `<span class="fc-shot-ph">${icon('image', 18)}</span>` +
  `<span class="fc-shot-wait" hidden>${icon('loading', 18)}</span><span class="fc-shot-bad" hidden>${icon('warning', 18)}</span>` +
  `<span class="fc-shot-kind" hidden>${icon('video', 12)}</span></button>` +
  `<div class="fc-shot-acts">` +
  `<button class="cv-icon-btn" type="button" data-act="open" data-en-title="Open" title="${t('Open')}" aria-label="${t('Open')}">${icon('external', 14)}</button>` +
  `<button class="cv-icon-btn" type="button" data-act="ref" data-en-title="Use as reference" title="${t('Use as reference')}" aria-label="${t('Use as reference')}">${icon('layers', 14)}</button>` +
  `<button class="cv-icon-btn" type="button" data-act="animate" data-en-title="Animate" title="${t('Animate')}" aria-label="${t('Animate')}" aria-haspopup="dialog" aria-expanded="false">${icon('video', 14)}</button>` +
  `<button class="cv-icon-btn" type="button" data-act="edit" data-en-title="Add to edit" title="${t('Add to edit')}" aria-label="${t('Add to edit')}">${icon('edit', 14)}</button>` +
  `<button class="cv-icon-btn" type="button" data-act="dismiss" data-en-title="Dismiss" title="${t('Dismiss')}" aria-label="${t('Dismiss')}">${icon('close', 14)}</button></div>` +
  `<span class="fc-shot-cap"></span></article>`;

const ratio = (aspect: string): string => aspect.replace(':', ' / ');

export interface StripHooks {
  useReference(media: Media): void;
}

export class ShotFloat {
  readonly el: HTMLElement;

  private readonly note: HTMLElement;
  private readonly noteText: HTMLElement;
  private readonly chips: HTMLElement;
  private readonly cards: HTMLElement;
  private readonly pops = new Map<string, AnimatePop>();
  private used: Media[] = [];
  private noteLine = '';
  private onDrop: (id: string) => void = () => undefined;

  constructor(private readonly ctx: SceneContext, private readonly store: ShotStore, private readonly hooks: StripHooks) {
    this.el = el(
      `<div class="fc-shot-float" hidden><div class="fc-shot-note" hidden><span class="fc-shot-note-t"></span><span class="fc-shot-chips"></span></div>` +
        `<div class="fc-shot-cards" role="list" aria-label="${t('Shot results')}" data-en-aria="Shot results"></div></div>`,
    );
    this.note = q(this.el, '.fc-shot-note');
    this.noteText = q(this.el, '.fc-shot-note-t');
    this.chips = q(this.el, '.fc-shot-chips');
    this.cards = q(this.el, '.fc-shot-cards');
    this.cards.addEventListener('click', (e) => this.onClick(e));
    this.chips.addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-drop]') : null;
      if (b?.dataset.drop) this.onDrop(b.dataset.drop);
    });
    store.events.on('change', () => this.paint());
    onLanguage(() => {
      relabel(this.el);
      this.paint();
    });
    this.paint();
  }

  onDropReference(fn: (id: string) => void): void {
    this.onDrop = fn;
  }

  setNote(text: string): void {
    if (text === this.noteLine) return;
    this.noteLine = text;
    this.paintNote();
  }

  setUsed(list: readonly Media[]): void {
    this.used = list.slice();
    this.paintNote();
  }

  private paintNote(): void {
    setText(this.noteText, this.noteLine);
    patchList(this.chips, this.used, {
      key: (m) => m.id,
      create: (m) => {
        const chip = el<HTMLElement>(
          `<span class="fc-shot-chip"><img alt="" draggable="false" src="${mediaThumbUrl(m.id, 64)}">` +
            `<button class="fc-shot-chip-x" type="button" data-drop="${m.id}" title="${t('Remove reference')}" aria-label="${t('Remove reference')}">${icon('close', 10)}</button></span>`,
        );
        return chip;
      },
      update: () => undefined,
    });
    setHidden(this.note, !this.noteLine && this.used.length === 0);
    this.reveal();
  }

  private reveal(): void {
    setHidden(this.el, this.ctx.editor.mode === 'record' || (this.note.hidden && this.store.list().length === 0));
  }

  refresh(): void {
    this.reveal();
  }

  private paint(): void {
    const list = this.store.list();
    const live = new Set(list.map((s) => s.id));
    for (const [id, pop] of this.pops)
      if (!live.has(id)) {
        pop.dispose();
        this.pops.delete(id);
      }
    patchList(this.cards, list, {
      key: (s) => s.id,
      create: (s) => {
        const card = el<HTMLElement>(CARD);
        this.fill(card, s);
        return card;
      },
      update: (card, s) => this.fill(card, s),
    });
    this.reveal();
  }

  private fill(card: HTMLElement, s: Shot): void {
    const thumb = q<HTMLButtonElement>(card, '.fc-shot-thumb');
    const img = q<HTMLImageElement>(card, 'img');
    const done = s.state === 'done' && !!s.media;
    setAttr(card, 'data-state', s.state);
    setAttr(card, 'data-kind', s.kind);
    setStyleVar(card, '--fc-shot-ar', ratio(s.ratio));
    setHidden(q(card, '.fc-shot-wait'), s.state !== 'running');
    setHidden(q(card, '.fc-shot-bad'), s.state !== 'failed');
    setHidden(q(card, '.fc-shot-kind'), !(s.kind === 'video' && done));
    setClass(thumb, 'is-static', !done);
    setAttr(thumb, 'tabindex', done ? null : '-1');
    const src = done && s.media ? mediaThumbUrl(s.media.id, 320) : '';
    if (src && img.getAttribute('src') !== src) {
      img.src = src;
      setHidden(img, false);
      setHidden(q(card, '.fc-shot-ph'), true);
    }
    const act = (name: string): HTMLButtonElement => q<HTMLButtonElement>(card, `.fc-shot-acts [data-act="${name}"]`);
    act('open').style.visibility = done ? 'visible' : 'hidden';
    act('ref').style.visibility = done && s.kind === 'image' ? 'visible' : 'hidden';
    act('animate').style.visibility = done && s.kind === 'image' ? 'visible' : 'hidden';
    act('edit').style.visibility = done ? 'visible' : 'hidden';
    const cap = q(card, '.fc-shot-cap');
    const model = s.modelId;
    let text = '';
    if (s.state === 'running') text = s.queued ? t('Queued') : t('Running');
    else if (s.state === 'failed' && s.failure) text = s.failure.title;
    else text = s.kind === 'video' ? t('Clip') : t('Still');
    setText(cap, text);
    setTitle(cap, s.state === 'failed' && s.failure ? `${s.failure.title}. ${s.failure.text}` : s.prompt || model);
    setAttr(card, 'aria-label', `${text}${s.prompt ? `: ${s.prompt}` : ''}`);
  }

  private onClick(e: MouseEvent): void {
    const btn = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-act]') : null;
    const card = btn?.closest<HTMLElement>('.fc-shot-card');
    const key = card?.dataset.key;
    if (!btn || !card || !key) return;
    const shot = this.store.get(key);
    if (!shot) return;
    const act = btn.dataset.act;
    if (act === 'dismiss') this.store.dismiss(shot.id);
    else if (act === 'open' && shot.media && shot.state === 'done') this.open(shot.media);
    else if (act === 'ref' && shot.media && shot.state === 'done') this.hooks.useReference(shot.media);
    else if (act === 'animate' && shot.media && shot.state === 'done') this.animate(shot, btn);
    else if (act === 'edit' && shot.media && shot.state === 'done') {
      queueForEdit([shot.media.id]);
      studios.activate('edit');
    }
  }

  private animate(shot: Shot, anchor: HTMLElement): void {
    let pop = this.pops.get(shot.id);
    if (!pop) {
      pop = new AnimatePop(this.ctx, this.store, anchor, () => this.store.get(shot.id));
      this.pops.set(shot.id, pop);
    }
    pop.toggle();
  }

  private open(media: Media): void {
    const actions: LightboxAction[] = media.kind === 'image' ? ['recreate', 'make-video', 'download', 'delete'] : ['download', 'delete'];
    openLightbox([media], 0, {
      actions,
      onAction: (action, item) => {
        if (action === 'recreate') void this.again(item);
        else if (action === 'make-video') makeVideo(item.id);
        else if (action === 'download') void saveMedia([item.id]);
        else if (action === 'delete') void confirmAndDelete([item.id]).then((gone) => this.store.forget(gone));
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
