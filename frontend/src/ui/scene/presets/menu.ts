import { MAX_CAMERAS } from '../../../engine/scene/types';
import { shortcuts } from '../../../engine/shortcuts';
import { el, escapeHtml, q, setAttr, setClass, setHidden, setText } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import { rootZoom } from '../../viewers/stage';
import type { SceneContext } from '../context';
import type { UploadKind } from './sources';

export interface MenuHandlers {
  presets(): void;
  animations(): void;
  figure(): void;
  library(): void;
  upload(kind: UploadKind): void;
  make(kind: 'object' | 'character' | 'world'): void;
  camera(): void;
  light(): void;
  water(): void;
}

interface Row {
  id: string;
  glyph: string;
  label: string;
  key?: boolean;
  run: () => void;
}

const HINT = 'Add a character, an object or a set to begin.';
const GAP = 8;
const EDGE = 12;

function rowsOf(h: MenuHandlers): Array<Row | null> {
  return [
    { id: 'presets', glyph: 'viewGrid', label: 'Presets', key: true, run: h.presets },
    { id: 'animations', glyph: 'play', label: 'Animations', run: h.animations },
    { id: 'figure', glyph: 'spFigure', label: 'New character', run: h.figure },
    null,
    { id: 'library', glyph: 'library', label: 'From library', run: h.library },
    { id: 'starter', glyph: 'spShapes', label: 'From starter library...', run: () => void import('../../library/starter/starter-picker').then((m) => m.starterInto('scene')) },
    { id: 'patina', glyph: 'cube', label: 'FormMaterials shapes...', run: () => void import('../patina').then((m) => m.openPatina('shapes')) },
    { id: 'model', glyph: 'cube', label: 'Upload a 3D model', run: () => h.upload('model') },
    { id: 'image', glyph: 'image', label: 'Upload an image', run: () => h.upload('image') },
    { id: 'world', glyph: 'globe', label: 'Upload a world', run: () => h.upload('splat') },
    null,
    { id: 'makeObject', glyph: 'cube', label: 'Generate object', run: () => h.make('object') },
    { id: 'makeCharacter', glyph: 'spFigure', label: 'Generate character', run: () => h.make('character') },
    { id: 'makeWorld', glyph: 'globe', label: 'Generate world', run: () => h.make('world') },
    null,
    { id: 'camera', glyph: 'spCamera', label: 'Camera', run: h.camera },
    { id: 'light', glyph: 'spBulb', label: 'Point light', run: h.light },
    { id: 'water', glyph: 'spWaves', label: 'Water', run: h.water },
  ];
}

function rowHtml(row: Row): string {
  const sub = row.id === 'camera' ? '<span class="fc-pr-sub"></span>' : '';
  const key = row.key ? '<kbd class="fc-pr-key"></kbd>' : '';
  return (
    `<button type="button" class="fc-pr-item" role="menuitem" tabindex="-1" data-row="${row.id}">${icon(row.glyph, 16)}` +
    `<span class="fc-pr-item-text"><span data-en="${escapeHtml(row.label)}">${escapeHtml(t(row.label))}</span>${sub}</span>${key}</button>`
  );
}

export class AddMenu {
  readonly root: HTMLElement;

  private readonly button: HTMLButtonElement;
  private readonly pop: HTMLElement;
  private readonly hint: HTMLElement;
  private readonly rows = new Map<string, HTMLButtonElement>();
  private readonly runs = new Map<string, () => void>();
  private readonly size: ResizeObserver | null;
  private other: () => boolean = () => false;

  constructor(
    private readonly ctx: SceneContext,
    handlers: MenuHandlers,
  ) {
    const list = rowsOf(handlers);
    const body = list.map((r) => (r ? rowHtml(r) : '<div class="fc-pr-sep" role="separator"></div>')).join('');
    this.root = el(
      `<div class="fc-pr-add"><button type="button" class="fc-pr-plus" aria-haspopup="menu" aria-expanded="false" aria-controls="fc-pr-pop">${icon('plus', 16)}<span data-en="Add">${escapeHtml(t('Add'))}</span></button>` +
        `<p class="fc-pr-hint" aria-hidden="true"><span class="fc-pr-hint-tip"></span><span data-en="${HINT}">${escapeHtml(t(HINT))}</span></p></div>`,
    );
    this.pop = el(`<div class="fc-pr-pop" id="fc-pr-pop" role="menu" hidden>${body}</div>`);
    ctx.slots.modal.appendChild(this.pop);
    this.button = q<HTMLButtonElement>(this.root, '.fc-pr-plus');
    this.hint = q(this.root, '.fc-pr-hint');
    this.size = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.isOpen && this.place()) : null;
    for (const row of list) {
      if (!row) continue;
      this.rows.set(row.id, q<HTMLButtonElement>(this.pop, `[data-row="${row.id}"]`));
      this.runs.set(row.id, row.run);
    }
    this.pop.setAttribute('aria-label', t('Add to the scene'));
    this.wire();
    this.paint();
    onLanguage(() => {
      relabel(this.root);
      relabel(this.pop);
      this.pop.setAttribute('aria-label', t('Add to the scene'));
      this.paint();
    });
  }

  get isOpen(): boolean {
    return !this.pop.hidden;
  }

  watchOther(busy: () => boolean): void {
    this.other = busy;
    this.paintHint();
  }

  private wire(): void {
    const { store, editor } = this.ctx;
    this.button.addEventListener('click', (e) => (this.isOpen ? this.close(true) : this.open(e.detail === 0)));
    this.root.addEventListener('keydown', (e) => this.onKey(e));
    this.pop.addEventListener('keydown', (e) => this.onKey(e));
    this.pop.addEventListener('click', (e) => {
      const row = (e.target instanceof Element ? e.target : null)?.closest<HTMLButtonElement>('[data-row]');
      if (!row || row.getAttribute('aria-disabled') === 'true') return;
      const run = this.runs.get(row.dataset.row ?? '');
      this.close(true);
      run?.();
    });
    for (const event of ['added', 'removed', 'reset'] as const) store.on(event, () => this.paint());
    editor.on('mode', () => {
      if (editor.mode !== 'build') this.close(false);
      this.paint();
    });
    shortcuts.on('change', () => this.paintKeys());
  }

  private paint(): void {
    const build = this.ctx.editor.mode === 'build';
    setHidden(this.root, !build);
    const full = this.ctx.store.cameras.length >= MAX_CAMERAS;
    const camera = this.rows.get('camera');
    if (camera) {
      setAttr(camera, 'aria-disabled', full ? 'true' : null);
      const note = full ? t('Limit reached: {n} cameras').replace('{n}', String(MAX_CAMERAS)) : t('Up to {n} in a scene').replace('{n}', String(MAX_CAMERAS));
      setText(q(camera, '.fc-pr-sub'), note);
      camera.title = full ? note : '';
    }
    this.paintKeys();
    this.paintHint();
  }

  private paintKeys(): void {
    const chip = this.rows.get('presets')?.querySelector('.fc-pr-key');
    if (chip) setText(chip, shortcuts.label('scene.presets'));
  }

  paintHint(): void {
    const empty = this.ctx.store.doc.objects.every((o) => o.kind === 'camera');
    const on = empty && this.ctx.editor.mode === 'build' && !this.isOpen && !this.other();
    setClass(this.hint, 'is-on', on);
  }

  private items(): HTMLButtonElement[] {
    return Array.from(this.rows.values());
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape' && this.isOpen) {
      e.preventDefault();
      e.stopPropagation();
      this.close(true);
      return;
    }
    const inButton = e.target === this.button;
    if (!this.isOpen) {
      if (inButton && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault();
        this.open(true);
      }
      return;
    }
    const list = this.items();
    const at = list.indexOf(e.target as HTMLButtonElement);
    let next = -1;
    if (e.key === 'ArrowDown') next = at < 0 ? 0 : (at + 1) % list.length;
    else if (e.key === 'ArrowUp') next = at < 0 ? list.length - 1 : (at + list.length - 1) % list.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = list.length - 1;
    else if (e.key === 'Tab') this.close(false);
    if (next >= 0) {
      e.preventDefault();
      list[next].focus();
    }
  }

  private readonly away = (e: PointerEvent): void => {
    if (e.target instanceof Node && (this.root.contains(e.target) || this.pop.contains(e.target))) return;
    this.close(false);
  };

  private place(): void {
    const slot = this.ctx.slots.modal.getBoundingClientRect();
    const anchor = this.button.getBoundingClientRect();
    const zoom = rootZoom();
    const wide = this.pop.offsetWidth;
    const centred = (anchor.left + anchor.width / 2 - slot.left) / zoom - wide / 2;
    const x = Math.max(EDGE, Math.min(centred, slot.width / zoom - wide - EDGE));
    const y = (anchor.bottom - slot.top) / zoom + GAP;
    const value = `${Math.round(x)}px ${Math.round(y)}px`;
    if (this.pop.style.translate !== value) this.pop.style.translate = value;
  }

  open(focusFirst = false): void {
    if (this.isOpen || this.ctx.editor.mode !== 'build') return;
    this.pop.hidden = false;
    this.place();
    this.size?.observe(this.ctx.slots.modal);
    this.size?.observe(this.root);
    setAttr(this.button, 'aria-expanded', 'true');
    window.addEventListener('pointerdown', this.away, true);
    this.paintHint();
    if (focusFirst) this.rows.get('presets')?.focus();
  }

  close(restoreFocus: boolean): void {
    if (!this.isOpen) return;
    this.pop.hidden = true;
    this.size?.disconnect();
    setAttr(this.button, 'aria-expanded', 'false');
    window.removeEventListener('pointerdown', this.away, true);
    this.paintHint();
    if (restoreFocus && this.root.isConnected) this.button.focus({ preventScroll: true });
  }
}
