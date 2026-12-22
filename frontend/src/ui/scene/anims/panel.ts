import { listMediaByRole, type MetaMedia } from '../../../io/api-media-meta';
import { el, patchList, pendingClass, q, setClass, setDisabled, setHidden, setText } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import { openUploadDialog } from '../../upload/upload-dialog';
import type { SceneContext } from '../context';
import { kitEntries, uploadEntries, type ClipEntry } from './catalog';
import { clipCardHandlers } from './handlers';
import { MotionLibrary } from './library';

const PAGE = 12;
const MAX_FETCH = 96;

const seconds = (s: number | null): string => (s === null ? '' : `${s < 10 ? s.toFixed(1) : Math.round(s)} s`);

function makeCard(entry: ClipEntry): HTMLElement {
  const node = el(
    `<button type="button" class="fc-an-card" data-origin="${entry.origin}">` +
      `<span class="fc-an-thumb"><span class="fc-an-glyph">${icon('motionClip', 26)}</span></span>` +
      '<span class="fc-an-name"></span><span class="fc-an-meta"></span>' +
      `<span class="fc-an-add">${t('Add to character')}</span></button>`,
  );
  node.dataset.key = entry.key;
  node.title = entry.note;
  paintCard(node, entry);
  return node;
}

function paintCard(node: HTMLElement, entry: ClipEntry): void {
  setText(q(node, '.fc-an-name'), entry.name);
  setText(q(node, '.fc-an-meta'), seconds(entry.seconds));
}

export class AnimationPanel {
  readonly root: HTMLElement;

  private readonly kitGrid: HTMLElement;
  private readonly upGrid: HTMLElement;
  private readonly upBlock: HTMLElement;
  private readonly upNote: HTMLElement;
  private readonly more: HTMLButtonElement;
  private readonly library: MotionLibrary;
  private readonly known = new Map<string, ClipEntry>();
  private items: MetaMedia[] = [];
  private fetched = 0;
  private total = 0;
  private gen = 0;
  private failed = false;
  private asked = false;
  private thumbs = false;
  private opened = false;

  constructor(private readonly ctx: SceneContext) {
    this.root = el(
      `<section class="fc-an" hidden role="dialog" aria-label="${t('Animations')}">` +
        '<header class="fc-an-head"><div class="fc-an-titles">' +
        `<span class="fc-an-title">${t('Animations')}</span>` +
        `<span class="fc-an-hint">${t('Click one to add it to the selected character, or drag it onto a character or its timeline row.')}</span></div>` +
        `<button type="button" class="cv-icon-btn" data-act="close" title="${t('Close')}" aria-label="${t('Close')}">${icon('close', 14)}</button></header>` +
        '<div class="fc-an-body">' +
        '<div class="fc-an-block" data-block="uploads">' +
        `<div class="fc-an-subrow"><h4 class="fc-an-sub">${t('Your animations')}</h4>` +
        `<button type="button" class="cv-btn fc-an-upload" data-act="upload">${icon('upload', 14)}<span>${t('Upload animation')}</span></button></div>` +
        '<div class="fc-an-scroll"><div class="fc-an-grid" data-role="uploads"></div><p class="fc-an-empty"></p>' +
        `<button type="button" class="cv-btn fc-an-more" data-act="more" hidden>${t('Show more')}</button></div></div>` +
        '<div class="fc-an-block" data-block="kit">' +
        `<h4 class="fc-an-sub">${t('Built-in motions')}</h4>` +
        '<div class="fc-an-scroll"><div class="fc-an-grid" data-role="kit"></div></div></div>' +
        '</div></section>',
    );
    this.kitGrid = q(this.root, '[data-role="kit"]');
    this.upGrid = q(this.root, '[data-role="uploads"]');
    this.upBlock = q(this.root, '[data-block="uploads"]');
    this.upNote = q(this.root, '.fc-an-empty');
    this.more = q<HTMLButtonElement>(this.root, '[data-act="more"]');
    this.library = new MotionLibrary(ctx);
    q(this.root, '.fc-an-body').prepend(this.library.root);
    for (const entry of kitEntries(ctx.kit)) {
      this.known.set(entry.key, entry);
      this.kitGrid.append(makeCard(entry));
    }
    ctx.slots.modal.append(this.root);
    this.root.addEventListener('pointerdown', this.onDown);
    this.root.addEventListener('click', this.onClick);
    this.root.addEventListener('keydown', this.onKey);
    ctx.editor.on('mode', (mode) => {
      if (mode === 'record') this.hide();
    });
    this.paintUploads();
  }

  get isOpen(): boolean {
    return this.opened;
  }

  show(): void {
    if (this.ctx.editor.mode === 'record') return;
    if (!this.opened) {
      this.opened = true;
      setHidden(this.root, false);
      const { selected } = this.ctx.store;
      if (selected) this.ctx.view.uncover(selected);
    }
    void this.load(true);
    this.library.open();
    this.askThumbs();
  }

  hide(): void {
    if (!this.opened) return;
    this.opened = false;
    this.gen++;
    setHidden(this.root, true);
    if (this.root.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  }

  private entryOf(e: Event): ClipEntry | null {
    const node = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-an-card') : null;
    return node ? (this.known.get(node.dataset.key ?? '') ?? null) : null;
  }

  private readonly onDown = (e: PointerEvent): void => {
    const entry = this.entryOf(e);
    if (entry) clipCardHandlers(this.ctx, entry.source, entry.name).pointerDown(e);
  };

  private readonly onClick = (e: MouseEvent): void => {
    const entry = this.entryOf(e);
    if (entry) {
      clipCardHandlers(this.ctx, entry.source, entry.name).click();
      (e.target as HTMLElement).closest<HTMLElement>('.fc-an-card')?.blur();
      return;
    }
    const act = (e.target instanceof Element ? e.target.closest<HTMLElement>('[data-act]') : null)?.dataset.act;
    if (act === 'close') this.hide();
    else if (act === 'more') void this.load(false);
    else if (act === 'upload') void this.upload();
  };

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    this.hide();
  };

  private async upload(): Promise<void> {
    const added = await openUploadDialog({ kinds: ['model'] });
    if (added.length > 0) await this.load(true);
  }

  private async load(reset: boolean): Promise<void> {
    const gen = ++this.gen;
    const stop = pendingClass(this.upBlock);
    setDisabled(this.more, true);
    try {
      const offset = reset ? 0 : this.fetched;
      const limit = reset ? Math.min(MAX_FETCH, Math.max(PAGE, this.fetched)) : PAGE;
      const page = await listMediaByRole('animation', { kind: 'model', offset, limit });
      if (gen !== this.gen) return;
      this.items = reset ? page.items : [...this.items, ...page.items];
      this.fetched = offset + page.items.length;
      this.total = page.total;
      this.failed = false;
    } catch {
      if (gen !== this.gen) return;
      this.failed = true;
    } finally {
      stop();
      setDisabled(this.more, false);
    }
    this.asked = true;
    this.paintUploads();
  }

  private paintUploads(): void {
    const list = uploadEntries(this.items);
    for (const entry of list) this.known.set(entry.key, entry);
    patchList(this.upGrid, list, {
      key: (entry) => entry.key,
      create: makeCard,
      update: paintCard,
    });
    const empty = list.length === 0;
    setClass(this.upNote, 'is-shown', empty);
    setText(
      this.upNote,
      !empty ? '' : this.failed ? t('Your animations could not be loaded.') : !this.asked ? t('Loading your animations...') : t('No animations uploaded yet. Add a GLB or glTF animation file to see it here.'),
    );
    setHidden(this.more, !(this.fetched < this.total));
  }

  private askThumbs(): void {
    if (this.thumbs) return;
    this.thumbs = true;
    const cards = Array.from(this.kitGrid.querySelectorAll<HTMLElement>('.fc-an-card'));
    void (async () => {
      for (const card of cards) {
        const id = this.known.get(card.dataset.key ?? '')?.source;
        if (!id || !('kit' in id)) continue;
        try {
          const url = await this.ctx.kit.thumb(id.kit);
          const img = el<HTMLImageElement>(`<img alt="" draggable="false" src="${url}">`);
          await img.decode().catch(() => undefined);
          q(card, '.fc-an-thumb').append(img);
          requestAnimationFrame(() => img.classList.add('is-in'));
        } catch {
          return;
        }
      }
    })();
  }
}
