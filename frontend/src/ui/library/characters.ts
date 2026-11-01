import { characters, mentionLabel, statusOf } from '../../engine/characters';
import { ApiError, mediaThumbUrl, type Media } from '../../io/api';
import { characterAvatarUrl, type Character } from '../../io/api-characters';
import { confirmAction, Dialog } from '../dialogs';
import { delayedIndicator, el, patchList, q, setAttr, setClass, setDisabled, setHidden, setHtml, setText, swapMedia } from '../dom';
import { icon } from '../icons';
import { onLanguage, t, tn } from '../i18n';
import { toast } from '../toasts';
import { openLibraryPicker } from './library-modal';
import '../../styles/characters.css';

export type { Character } from '../../io/api-characters';
export interface CharactersOptions { pick?: boolean; max?: number }

const NAME_MAX = 40;
const DESC_MAX = 400;

type View = 'list' | 'form';

const imageOf = (c: Character, status: string): string => (status === 'ready' ? characterAvatarUrl(c.id, c.updatedAt) : mediaThumbUrl(c.imageId, 256));

class CharactersDialog extends Dialog {
  private readonly listView: HTMLElement;
  private readonly formView: HTMLElement;
  private readonly topText: HTMLElement;
  private readonly grid: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly emptyMain: HTMLElement;
  private readonly emptySub: HTMLElement;
  private readonly emptyBtn: HTMLButtonElement;
  private readonly shotFrame: HTMLElement;
  private readonly shot: HTMLImageElement;
  private readonly chooseBtn: HTMLButtonElement;
  private readonly nameIn: HTMLInputElement;
  private readonly descIn: HTMLTextAreaElement;
  private readonly hint: HTMLElement;
  private readonly newBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly useBtn: HTMLButtonElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly saveBtn: HTMLButtonElement;
  private readonly offs: Array<() => void> = [];
  private pick = false;
  private max = Infinity;
  private picked = new Set<string>();
  private view: View = 'list';
  private editing: Character | null = null;
  private image: Media | null = null;
  private busy = false;
  private slow = false;
  private waitOff: (() => void) | null = null;
  private resolve: ((list: Character[]) => void) | null = null;

  constructor() {
    super('Characters', 680);
    this.listView = el(
      `<div class="fc-ch"><div class="fc-ch-top"><span class="fc-ch-top-text"></span></div>` +
        `<div class="fc-ch-grid" role="listbox" aria-label="${t('Characters')}">` +
        `<div class="fc-ch-empty" hidden><span class="fc-ch-empty-main"></span><span class="fc-ch-empty-sub"></span><button class="cv-btn fc-ch-empty-btn" type="button" hidden></button></div></div></div>`,
    );
    this.formView = el(
      `<div class="fc-ch fc-ch-form" hidden><div class="fc-ch-shot"><div class="fc-ch-frame"><img alt="" draggable="false" hidden>${icon('image', 28)}</div>` +
        `<button class="fc-ch-pick" type="button" data-en="Choose image">${t('Choose image')}</button></div>` +
        `<div class="fc-ch-fields"><label class="fc-ch-label"><span data-en="Name">${t('Name')}</span><input class="cv-input fc-ch-name-in" type="text" maxlength="${NAME_MAX}" spellcheck="false" autocomplete="off"></label>` +
        `<label class="fc-ch-label"><span data-en="Description (optional)">${t('Description (optional)')}</span><textarea class="cv-input fc-ch-desc-in" maxlength="${DESC_MAX}" rows="4"></textarea></label>` +
        `<div class="fc-ch-hint" aria-live="polite"></div></div></div>`,
    );
    this.body.append(this.listView, this.formView);
    this.topText = q(this.listView, '.fc-ch-top-text');
    this.grid = q(this.listView, '.fc-ch-grid');
    this.empty = q(this.listView, '.fc-ch-empty');
    this.emptyMain = q(this.listView, '.fc-ch-empty-main');
    this.emptySub = q(this.listView, '.fc-ch-empty-sub');
    this.emptyBtn = q<HTMLButtonElement>(this.listView, '.fc-ch-empty-btn');
    this.shotFrame = q(this.formView, '.fc-ch-frame');
    this.shot = q<HTMLImageElement>(this.formView, '.fc-ch-frame img');
    this.chooseBtn = q<HTMLButtonElement>(this.formView, '.fc-ch-pick');
    this.nameIn = q<HTMLInputElement>(this.formView, '.fc-ch-name-in');
    this.descIn = q<HTMLTextAreaElement>(this.formView, '.fc-ch-desc-in');
    this.hint = q(this.formView, '.fc-ch-hint');

    this.newBtn = this.button('New character', 'ghost', () => this.openForm(null));
    this.newBtn.classList.add('cv-btn-apart');
    this.backBtn = this.button('Back', 'ghost', () => this.show('list'));
    this.closeBtn = this.button('Close', 'ghost', () => this.finish([]));
    this.useBtn = this.button('Use selected', 'primary', () => this.confirmPick());
    this.saveBtn = this.button('Create', 'primary', () => void this.submit());
    for (const b of [this.useBtn, this.saveBtn, this.closeBtn]) delete b.dataset.en;

    this.grid.addEventListener('click', (e) => this.onGrid(e));
    this.grid.addEventListener('keydown', (e) => {
      const card = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-ch-card') : null;
      if (!card || e.target !== card || (e.key !== 'Enter' && e.key !== ' ')) return;
      e.preventDefault();
      const c = characters.get(card.dataset.key ?? '');
      if (c) this.activate(c);
    });
    this.emptyBtn.addEventListener('click', () => {
      if (this.emptyBtn.dataset.act === 'retry') void characters.refresh();
      else this.openForm(null);
    });
    this.chooseBtn.addEventListener('click', () => void this.choose());
    this.nameIn.addEventListener('input', () => this.checkName());
    this.nameIn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) {
        e.preventDefault();
        void this.submit();
      }
    });
    this.frame.addEventListener(
      'keydown',
      (e) => {
        if (e.key !== 'Escape' || this.view !== 'form') return;
        e.preventDefault();
        e.stopPropagation();
        this.show('list');
      },
      true,
    );
    this.onClose = () => this.finish([]);
    onLanguage(() => {
      if (!this.isOpen) return;
      this.paintAll();
    });
  }

  ask(opts: { pick?: boolean; max?: number }): Promise<Character[]> {
    if (this.isOpen) return Promise.resolve([]);
    this.pick = opts.pick === true;
    this.max = typeof opts.max === 'number' && opts.max >= 1 ? Math.floor(opts.max) : Infinity;
    this.picked = new Set();
    this.editing = null;
    this.image = null;
    this.slow = false;
    this.show('list');
    this.paintAll();
    this.offs.push(characters.on('change', () => this.paintAll()));
    if (!characters.ready) {
      this.waitOff = delayedIndicator(
        () => {
          this.slow = true;
          this.paintList();
        },
        () => {
          this.slow = false;
          this.paintList();
        },
        300,
        250,
      );
    }
    void characters.load().then(() => {
      this.waitOff?.();
      this.waitOff = null;
      this.paintAll();
    });
    if (characters.ready) void characters.refresh();
    this.open(this.pick ? this.grid.querySelector<HTMLElement>('.fc-ch-card') : null);
    return new Promise<Character[]>((resolve) => {
      this.resolve = resolve;
    });
  }

  private finish(list: Character[]): void {
    const done = this.resolve;
    this.resolve = null;
    for (const off of this.offs.splice(0)) off();
    this.waitOff?.();
    this.waitOff = null;
    if (this.isOpen) this.close();
    done?.(list);
  }

  private confirmPick(): void {
    const list = Array.from(this.picked)
      .map((id) => characters.get(id))
      .filter((c): c is Character => !!c && statusOf(c) === 'ready');
    if (list.length) this.finish(list);
  }

  private show(view: View): void {
    this.view = view;
    setHidden(this.listView, view !== 'list');
    setHidden(this.formView, view !== 'form');
    this.paintFoot();
    if (view === 'list') {
      this.paintList();
      if (this.isOpen) this.frame.focus({ preventScroll: true });
    }
  }

  private paintAll(): void {
    this.paintTop();
    this.paintList();
    this.paintFoot();
  }

  private paintTop(): void {
    let text = '';
    if (this.pick) {
      text = Number.isFinite(this.max)
        ? tn(this.max, 'Select up to {n} character to mention.', 'Select up to {n} characters to mention.')
        : t('Select characters to mention in your prompt.');
    } else {
      const n = characters.list().length;
      text = n ? tn(n, '{n} character', '{n} characters') : '';
    }
    setText(this.topText, text);
  }

  private paintFoot(): void {
    const list = this.view === 'list';
    setHidden(this.newBtn, !list);
    setHidden(this.closeBtn, !list);
    setHidden(this.useBtn, !(list && this.pick));
    setHidden(this.backBtn, list);
    setHidden(this.saveBtn, list);
    setText(this.closeBtn, t(this.pick ? 'Cancel' : 'Close'));
    const n = this.picked.size;
    setText(this.useBtn, n ? `${t('Use selected')} (${n})` : t('Use selected'));
    setDisabled(this.useBtn, n === 0);
    setText(this.saveBtn, t(this.editing ? 'Save' : 'Create'));
    setText(this.backBtn, t('Back'));
    setText(this.newBtn, t('New character'));
  }

  private paintList(): void {
    const all = characters.list();
    const now = Date.now();
    patchList(this.grid, all, {
      key: (c) => c.id,
      create: (c) => this.makeCard(c, now),
      update: (node, c) => this.paintCard(node, c, now),
    });
    let main = '';
    let sub = '';
    let act = '';
    if (!characters.ready) {
      main = this.slow ? t('Loading characters') : '';
    } else if (all.length === 0 && characters.failed) {
      main = t('The characters could not be loaded.');
      act = 'retry';
    } else if (all.length === 0) {
      main = t('No characters yet.');
      sub = t('A character is a saved name and image that you can mention in a prompt.');
      act = 'new';
    }
    setHidden(this.empty, main === '');
    setText(this.emptyMain, main);
    setText(this.emptySub, sub);
    setHidden(this.emptyBtn, act === '');
    if (act) {
      this.emptyBtn.dataset.act = act;
      setText(this.emptyBtn, t(act === 'retry' ? 'Try again' : 'New character'));
    }
  }

  private makeCard(c: Character, now: number): HTMLElement {
    const node = el(
      `<div class="fc-ch-card" tabindex="0"><div class="fc-ch-pic"><img alt="" draggable="false">` +
        `<span class="fc-ch-tick">${icon('check', 12)}</span>` +
        `<span class="fc-ch-state" hidden><span class="fc-ch-state-ico"></span><span class="fc-ch-state-text"></span></span>` +
        `<span class="fc-ch-acts"><button class="cv-icon-btn" type="button" data-do="edit">${icon('pencil', 14)}</button>` +
        `<button class="cv-icon-btn" type="button" data-do="delete">${icon('trash', 14)}</button></span></div>` +
        `<div class="fc-ch-meta"><span class="fc-ch-name"></span><span class="fc-ch-desc"></span></div></div>`,
    );
    const img = q<HTMLImageElement>(node, 'img');
    const src = imageOf(c, statusOf(c, now));
    img.dataset.want = src;
    img.src = src;
    img.addEventListener('error', () => {
      const fallback = img.dataset.fallback ?? '';
      if (fallback && img.getAttribute('src') !== fallback) {
        img.dataset.want = fallback;
        img.src = fallback;
      }
    });
    this.paintCard(node, c, now);
    return node;
  }

  private paintCard(node: HTMLElement, c: Character, now: number): void {
    const status = statusOf(c, now);
    const ready = status === 'ready';
    const off = this.pick && !ready;
    const on = this.picked.has(c.id);
    setClass(node, 'is-wait', status === 'processing');
    setClass(node, 'is-bad', status === 'failed');
    setClass(node, 'is-off', off);
    setClass(node, 'is-picked', on);
    setAttr(node, 'role', this.pick ? 'option' : 'button');
    setAttr(node, 'aria-selected', this.pick ? String(on) : null);
    setAttr(node, 'aria-disabled', off ? 'true' : null);
    setAttr(node, 'aria-label', c.name);
    const name = q(node, '.fc-ch-name');
    setText(name, c.name);
    setAttr(name, 'title', c.name);
    setText(q(node, '.fc-ch-desc'), c.description);
    const state = q(node, '.fc-ch-state');
    setHidden(state, ready);
    if (!ready) {
      setHtml(q(state, '.fc-ch-state-ico'), icon(status === 'failed' ? 'warning' : 'loading', 12), status);
      setText(q(state, '.fc-ch-state-text'), t(status === 'failed' ? 'Failed' : 'Creating'));
    }
    const img = q<HTMLImageElement>(node, 'img');
    img.dataset.fallback = mediaThumbUrl(c.imageId, 256);
    const src = imageOf(c, status);
    if (img.dataset.want !== src) {
      img.dataset.want = src;
      swapMedia(img, src).catch(() => {
        const fallback = img.dataset.fallback ?? '';
        if (fallback && fallback !== src) swapMedia(img, fallback).catch(() => undefined);
      });
    }
    for (const b of Array.from(node.querySelectorAll<HTMLElement>('[data-do]'))) {
      const label = t(b.dataset.do === 'edit' ? 'Edit' : 'Delete');
      setAttr(b, 'title', label);
      setAttr(b, 'aria-label', label);
    }
  }

  private onGrid(e: MouseEvent): void {
    const target = e.target instanceof Element ? e.target : null;
    const card = target?.closest<HTMLElement>('.fc-ch-card');
    const c = card ? characters.get(card.dataset.key ?? '') : undefined;
    if (!target || !c) return;
    const act = target.closest<HTMLElement>('[data-do]')?.dataset.do;
    if (act === 'edit') this.openForm(c);
    else if (act === 'delete') void this.remove(c);
    else this.activate(c);
  }

  private activate(c: Character): void {
    if (!this.pick) {
      this.openForm(c);
      return;
    }
    if (statusOf(c) !== 'ready') return;
    if (this.picked.has(c.id)) this.picked.delete(c.id);
    else if (this.max === 1) {
      this.picked.clear();
      this.picked.add(c.id);
    } else if (this.picked.size >= this.max) {
      toast(tn(this.max, 'You can pick up to {n} character here.', 'You can pick up to {n} characters here.'), 'info', { key: 'characters-max' });
      return;
    } else this.picked.add(c.id);
    this.paintList();
    this.paintFoot();
  }

  private openForm(c: Character | null): void {
    this.editing = c;
    this.image = null;
    this.nameIn.value = c?.name ?? '';
    this.descIn.value = c?.description ?? '';
    this.paintShot(c ? mediaThumbUrl(c.imageId, 512) : '');
    setHidden(this.chooseBtn, !!c);
    this.warn('', false);
    this.show('form');
    this.checkName();
    this.nameIn.focus();
    this.nameIn.select();
  }

  private paintShot(src: string): void {
    setClass(this.shotFrame, 'has-image', !!src);
    setHidden(this.shot, !src);
    if (src) {
      if (this.shot.getAttribute('src') !== src) this.shot.setAttribute('src', src);
    } else if (this.shot.hasAttribute('src')) this.shot.removeAttribute('src');
  }

  private async choose(): Promise<void> {
    const list = await openLibraryPicker({ kinds: ['image'], max: 1, title: 'Choose a character image' });
    const m = list[0];
    if (!m) return;
    this.image = m;
    this.paintShot(mediaThumbUrl(m.id, 512));
    this.warn('', false);
  }

  private warn(text: string, bad = true): void {
    setText(this.hint, text);
    setClass(this.hint, 'is-bad', bad && text !== '');
  }

  private checkName(): void {
    const raw = this.nameIn.value.trim();
    const label = mentionLabel(raw);
    const mine = this.editing?.id ?? '';
    const clash = label !== '' && characters.list().some((c) => c.id !== mine && mentionLabel(c.name).toLowerCase() === label.toLowerCase());
    if (clash) this.warn(t('Another character has this name. Only the newest one can be mentioned.'), false);
    else if (label !== raw) this.warn(t('The at sign is left out when this name is mentioned.'), false);
    else this.warn('', false);
  }

  private async submit(): Promise<void> {
    if (this.busy) return;
    const name = this.nameIn.value.trim();
    const description = this.descIn.value.trim();
    if (!name) {
      this.warn(t('Enter a name for this character.'));
      this.nameIn.focus();
      return;
    }
    const editing = this.editing;
    if (!editing && !this.image) {
      this.warn(t('Choose an image for this character.'));
      return;
    }
    this.busy = true;
    setDisabled(this.saveBtn, true);
    try {
      if (editing) {
        const patch: { name?: string; description?: string } = {};
        if (name !== editing.name) patch.name = name;
        if (description !== editing.description) patch.description = description;
        if (patch.name !== undefined || patch.description !== undefined) await characters.update(editing.id, patch);
      } else if (this.image) {
        await characters.create({ name, description, mediaId: this.image.id });
      }
      this.show('list');
    } catch (err) {
      this.warn(err instanceof ApiError && err.message ? err.message : t('The character could not be saved.'));
    } finally {
      this.busy = false;
      setDisabled(this.saveBtn, false);
    }
  }

  private async remove(c: Character): Promise<void> {
    const text = t('Delete "{name}"? Prompts that mention it will no longer attach its image.').replace('{name}', c.name);
    if (!(await confirmAction('Delete character', text, 'Delete', true))) return;
    try {
      await characters.remove(c.id);
      this.picked.delete(c.id);
      this.paintAll();
    } catch (err) {
      toast(err instanceof ApiError && err.message ? err.message : t('The character could not be deleted.'), 'error', { key: 'characters-delete' });
    }
  }
}

let dialog: CharactersDialog | null = null;

export function openCharacters(opts: CharactersOptions = {}): Promise<Character[]> {
  if (!document.getElementById('overlay-root')) return Promise.resolve([]);
  dialog ??= new CharactersDialog();
  return dialog.ask(opts);
}
