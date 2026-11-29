import { normaliseHex } from '../../../engine/board/doc';
import { filtering, RATING_STEPS } from '../../../engine/board/search';
import { NOTE_COLOUR, type Density } from '../../../engine/board/types';
import { el, patchList, q, setAttr, setClass, setHidden, setText, setValue } from '../../dom';
import { t, tn } from '../../i18n';
import { icon } from '../../icons';
import type { BoardContext } from '../context';
import type { BoardSession } from '../shell/boards';
import { Popover } from '../shell/popover';
import type { Adder } from './add';

const DENSITIES: ReadonlyArray<{ id: Density; label: string; glyph: string }> = [
  { id: 'compact', label: 'Compact', glyph: 'bdDense' },
  { id: 'cozy', label: 'Cozy', glyph: 'bdMid' },
  { id: 'comfortable', label: 'Comfortable', glyph: 'bdWide' },
];

const btn = (act: string, glyph: string, label: string): string =>
  `<button class="fc-bg-btn" type="button" data-act="${act}" data-en-title="${label}" title="${t(label)}">${icon(glyph, 14)}<span class="fc-bg-btn-label" data-en="${label}">${t(label)}</span></button>`;

export class GridToolbar {
  readonly bar: HTMLElement;
  readonly chips: HTMLElement;
  private readonly title: HTMLButtonElement;
  private readonly titleText: HTMLElement;
  private readonly titleInput: HTMLInputElement;
  private readonly count: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly clear: HTMLButtonElement;
  private readonly rating: HTMLButtonElement;
  private readonly ratingText: HTMLElement;
  private readonly density: HTMLElement;
  private readonly chipHint: HTMLElement;
  private readonly chipList: HTMLElement;
  private readonly colourPop = new Popover({ className: 'fc-bg-colour-pop' });
  private readonly colourPick: HTMLInputElement;
  private readonly colourHex: HTMLInputElement;
  private timer = 0;

  constructor(
    private readonly ctx: BoardContext,
    private readonly session: BoardSession,
    private readonly adder: Adder,
  ) {
    this.bar = el<HTMLElement>(
      `<div class="fc-bg-bar">` +
        `<div class="fc-bg-titlebox"><button class="fc-bg-title" type="button" data-en-title="Rename the board" title="${t('Rename the board')}"><span class="fc-bg-title-text"></span></button>` +
        `<input class="fc-bg-title-input" type="text" maxlength="120" hidden spellcheck="false" autocomplete="off" aria-label="${t('Board name')}">` +
        `<span class="fc-bg-count"></span></div>` +
        `<div class="fc-bg-actions">${btn('upload', 'upload', 'Upload')}${btn('library', 'library', 'From library')}${btn('note', 'bdNote', 'Add note')}` +
        `<button class="fc-bg-btn" type="button" data-act="colour" aria-haspopup="true" aria-expanded="false" data-en-title="Add colour" title="${t('Add colour')}">${icon('bdSwatch', 14)}<span class="fc-bg-btn-label" data-en="Add colour">${t('Add colour')}</span></button>` +
        `${btn('section', 'bdSection', 'New section')}${btn('prompt', 'scWand', 'Make prompt')}` +
        `<button class="fc-bg-btn" type="button" data-act="export-media" data-en-title="Export all media to a folder" title="${t('Export all media to a folder')}" aria-label="${t('Export all media to a folder')}">${icon('download', 14)}</button>` +
        `<button class="fc-bg-btn" type="button" data-act="undo" data-en-title="Undo" title="${t('Undo')}" aria-label="${t('Undo')}" disabled>${icon('undo', 14)}</button>` +
        `<button class="fc-bg-btn" type="button" data-act="redo" data-en-title="Redo" title="${t('Redo')}" aria-label="${t('Redo')}" disabled>${icon('redo', 14)}</button></div>` +
        `<div class="fc-bg-tools"><div class="fc-bg-seg" role="group" aria-label="${t('Card size')}">` +
        DENSITIES.map((d) => `<button class="fc-bg-seg-btn" type="button" data-density="${d.id}" data-en-title="${d.label}" title="${t(d.label)}" aria-label="${t(d.label)}">${icon(d.glyph, 14)}</button>`).join('') +
        `</div><button class="fc-bg-btn fc-bg-rating" type="button" data-act="rating" data-en-title="Filter by rating" title="${t('Filter by rating')}">${icon('star', 14)}<span class="fc-bg-rating-text"></span></button>` +
        `<label class="fc-bg-search">${icon('search', 14)}<input type="text" spellcheck="false" autocomplete="off" placeholder="${t('Search this board')}" data-en-placeholder="Search this board" aria-label="${t('Search this board')}">` +
        `<button class="fc-bg-search-clear" type="button" hidden data-en-title="Clear the search" title="${t('Clear the search')}" aria-label="${t('Clear the search')}">${icon('close', 12)}</button></label></div></div>`,
    );
    this.chips = el<HTMLElement>(
      `<div class="fc-bg-chips" role="group" aria-label="${t('Tags')}"><span class="fc-bg-chips-hint" data-en="Tags you add show up here.">${t('Tags you add show up here.')}</span><div class="fc-bg-chips-list"></div></div>`,
    );
    this.title = q<HTMLButtonElement>(this.bar, '.fc-bg-title');
    this.titleText = q(this.bar, '.fc-bg-title-text');
    this.titleInput = q<HTMLInputElement>(this.bar, '.fc-bg-title-input');
    this.count = q(this.bar, '.fc-bg-count');
    this.search = q<HTMLInputElement>(this.bar, '.fc-bg-search input');
    this.clear = q<HTMLButtonElement>(this.bar, '.fc-bg-search-clear');
    this.rating = q<HTMLButtonElement>(this.bar, '.fc-bg-rating');
    this.ratingText = q(this.bar, '.fc-bg-rating-text');
    this.density = q(this.bar, '.fc-bg-seg');
    this.chipHint = q(this.chips, '.fc-bg-chips-hint');
    this.chipList = q(this.chips, '.fc-bg-chips-list');
    this.colourPop.panel.innerHTML =
      `<input class="fc-bg-colour-pick" type="color" value="${NOTE_COLOUR.toLowerCase()}" aria-label="${t('Colour')}">` +
      `<input class="cv-input fc-bg-pop-hex" type="text" maxlength="7" spellcheck="false" autocomplete="off" value="${NOTE_COLOUR}" aria-label="${t('Hex value')}">` +
      `<button class="fc-bg-btn is-primary" type="button" data-act="add-colour">${t('Add colour')}</button>`;
    this.colourPick = q<HTMLInputElement>(this.colourPop.panel, '.fc-bg-colour-pick');
    this.colourHex = q<HTMLInputElement>(this.colourPop.panel, '.fc-bg-pop-hex');
    this.wire();
    this.sync();
  }

  private wire(): void {
    const s = this.ctx.store;
    this.bar.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-act], [data-density]');
      if (!b) return;
      if (b.dataset.density) {
        s.setDensity(b.dataset.density as Density);
        return;
      }
      switch (b.dataset.act) {
        case 'upload':
          this.adder.chooseFiles();
          break;
        case 'library':
          void this.adder.fromLibrary();
          break;
        case 'note':
          this.adder.addNote();
          break;
        case 'colour':
          if (this.colourPop.isOpen) this.colourPop.close();
          else this.colourPop.open(b, this.colourHex);
          break;
        case 'section': {
          const sec = s.addSection(t('New section'));
          if (s.selection.size) s.moveToSection(s.selection, sec.id);
          break;
        }
        case 'rating':
          s.setFilters({ minRating: (s.filters.minRating + 1) % RATING_STEPS.length });
          break;
        case 'prompt':
          void this.ctx.commands.run('board.makePrompt');
          break;
        case 'export-media':
          void this.ctx.commands.run('board.exportMedia');
          break;
        case 'undo':
          s.undo();
          break;
        case 'redo':
          s.redo();
          break;
      }
    });
    const undoBtn = q<HTMLButtonElement>(this.bar, '[data-act="undo"]');
    const redoBtn = q<HTMLButtonElement>(this.bar, '[data-act="redo"]');
    s.on('history', () => {
      undoBtn.disabled = !s.canUndo;
      redoBtn.disabled = !s.canRedo;
    });
    this.colourPop.panel.addEventListener('click', (e) => {
      if (!(e.target as Element).closest('[data-act="add-colour"]')) return;
      this.adder.addColour(normaliseHex(this.colourHex.value, this.colourPick.value));
      this.colourPop.close();
    });
    this.colourPick.addEventListener('input', () => setValue(this.colourHex, this.colourPick.value.toUpperCase()));
    this.colourHex.addEventListener('input', () => {
      const v = normaliseHex(this.colourHex.value, '');
      if (v) this.colourPick.value = v.toLowerCase();
    });
    this.colourHex.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      q<HTMLButtonElement>(this.colourPop.panel, '[data-act="add-colour"]').click();
    });
    this.search.addEventListener('input', () => {
      setHidden(this.clear, this.search.value === '');
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => s.setFilters({ query: this.search.value }), 120);
    });
    this.search.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.search.value) {
        e.stopPropagation();
        e.preventDefault();
        this.search.value = '';
        this.search.dispatchEvent(new Event('input'));
      }
      if (e.key === 'Enter') this.search.blur();
    });
    this.clear.addEventListener('click', () => {
      this.search.value = '';
      this.search.dispatchEvent(new Event('input'));
      this.search.focus();
    });
    this.chips.addEventListener('click', (e) => {
      const chip = (e.target as Element).closest<HTMLElement>('.fc-bg-chip');
      const tag = chip?.dataset.tag;
      if (!tag) return;
      const next = new Set(s.filters.tags);
      if (next.has(tag)) next.delete(tag);
      else next.add(tag);
      s.setFilters({ tags: next });
    });
    this.title.addEventListener('click', () => this.beginRename());
    let cancelled = false;
    this.titleInput.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        this.titleInput.blur();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancelled = true;
        this.titleInput.blur();
      }
    });
    this.titleInput.addEventListener('blur', () => {
      const keep = !cancelled;
      cancelled = false;
      this.titleInput.hidden = true;
      this.title.hidden = false;
      if (keep) void this.session.rename(this.titleInput.value);
    });
    s.on('items', () => this.sync());
    s.on('filter', () => this.sync());
    s.on('view', () => this.sync());
    s.on('reset', () => {
      this.search.value = '';
      setHidden(this.clear, true);
      this.sync();
    });
    this.session.on(() => this.sync());
  }

  private beginRename(): void {
    this.titleInput.value = this.session.name;
    this.titleInput.hidden = false;
    this.title.hidden = true;
    this.titleInput.focus();
    this.titleInput.select();
  }

  sync(): void {
    const s = this.ctx.store;
    const ready = this.session.state === 'ready';
    if (document.activeElement !== this.titleInput) setText(this.titleText, ready ? this.session.name : '');
    const total = s.items.length;
    const shown = s.visible().length;
    setText(this.count, !ready ? '' : filtering(s.filters) ? t('{n} of {total} items').replace('{n}', String(shown)).replace('{total}', String(total)) : tn(total, '{n} item', '{n} items'));
    for (const b of Array.from(this.density.children) as HTMLElement[]) {
      const on = b.dataset.density === s.density;
      setClass(b, 'is-on', on);
      setAttr(b, 'aria-pressed', on ? 'true' : 'false');
    }
    const min = s.filters.minRating;
    setText(this.ratingText, t(RATING_STEPS[min]));
    setClass(this.rating, 'is-on', min > 0);
    const tags = s.tags;
    setHidden(this.chipHint, tags.length > 0);
    patchList(this.chipList, tags, {
      key: (tag) => tag,
      create: (tag) => {
        const b = el<HTMLButtonElement>(`<button class="fc-bg-chip" type="button" aria-pressed="false"></button>`);
        b.dataset.tag = tag;
        setText(b, tag);
        return b;
      },
      update: () => undefined,
    });
    for (const b of Array.from(this.chipList.children) as HTMLElement[]) {
      const on = s.filters.tags.has(b.dataset.tag ?? '');
      setClass(b, 'is-on', on);
      setAttr(b, 'aria-pressed', on ? 'true' : 'false');
    }
  }

  focusSearch(): void {
    this.search.focus();
  }

  closePopovers(): void {
    this.colourPop.close();
  }
}
