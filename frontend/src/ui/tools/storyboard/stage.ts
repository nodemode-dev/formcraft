import { el, q, setAttr, setDisabled, setHidden, setText } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import type { Pictures } from './pictures';
import { SIZE_MAX, SIZE_MIN, SKETCH_H, SKETCH_W, SketchPad, UNDO_LIMIT, type Tool } from './sketch';
import type { Store } from './store';

export interface StageActions {
  add(): void;
  file(): void;
  library(): void;
  sketch(): void;
}

class Swap {
  private want = '';
  private token = 0;
  private warm: HTMLImageElement | null = null;

  constructor(private readonly img: HTMLImageElement) {}

  show(src: string | null, shown: () => void): void {
    const mine = ++this.token;
    if (!src) {
      this.want = '';
      setHidden(this.img, true);
      shown();
      return;
    }
    if (src === this.want && this.img.getAttribute('src') === src) {
      setHidden(this.img, false);
      shown();
      return;
    }
    this.want = src;
    const probe = new Image();
    probe.decoding = 'async';
    const apply = (): void => {
      if (mine !== this.token) return;
      this.img.src = src;
      setHidden(this.img, false);
      shown();
    };
    probe.onload = () => {
      if (typeof probe.decode === 'function') void probe.decode().catch(() => undefined).then(apply);
      else apply();
    };
    probe.onerror = () => {
      if (mine !== this.token) return;
      setHidden(this.img, true);
      shown();
    };
    probe.src = src;
  }

  prefetch(src: string | null): void {
    if (!src) return;
    const img = new Image();
    img.decoding = 'async';
    img.src = src;
    this.warm = img;
  }
}

export class Stage {
  readonly el: HTMLElement;
  readonly pad: SketchPad;
  private readonly frame: HTMLElement;
  private readonly empty: HTMLElement;
  private readonly blank: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly cap: HTMLElement;
  private readonly capN: HTMLElement;
  private readonly capT: HTMLElement;
  private readonly tools: HTMLElement;
  private readonly colour: HTMLInputElement;
  private readonly size: HTMLInputElement;
  private readonly out: HTMLElement;
  private readonly undo: HTMLButtonElement;
  private readonly swap: Swap;

  constructor(
    private readonly store: Store,
    private readonly pictures: Pictures,
    private readonly actions: StageActions,
    settle: () => Promise<void>,
  ) {
    this.el = el(
      `<section class="fc-sb-stage" aria-label="${t('Preview')}">` +
        `<div class="fc-sb-fit"><div class="fc-sb-frame">` +
        `<img class="fc-sb-img" alt="" draggable="false" hidden>` +
        `<canvas class="fc-sb-canvas" width="${SKETCH_W}" height="${SKETCH_H}" hidden></canvas>` +
        `<div class="fc-sb-blank" hidden><span class="fc-sb-blank-t" data-en="This shot has no picture">${t('This shot has no picture')}</span>` +
        `<div class="fc-sb-blank-b">` +
        `<button class="cv-btn" type="button" data-act="file">${icon('upload', 14)}<span data-en="From file...">${t('From file...')}</span></button>` +
        `<button class="cv-btn" type="button" data-act="library">${icon('library', 14)}<span data-en="From library...">${t('From library...')}</span></button>` +
        `<button class="cv-btn" type="button" data-act="sketch">${icon('sbPencil', 14)}<span data-en="Sketch">${t('Sketch')}</span></button></div></div></div>` +
        `<div class="fc-sb-empty" hidden>${icon('storyboard', 28)}<h3 class="fc-sb-empty-h" data-en="A blank storyboard">${t('A blank storyboard')}</h3>` +
        `<p class="fc-sb-empty-p" data-en="Add a shot to start laying out your scene.">${t('Add a shot to start laying out your scene.')}</p>` +
        `<button class="cv-btn cv-btn-primary" type="button" data-act="add">${icon('plus', 14)}<span data-en="Add the first shot">${t('Add the first shot')}</span></button></div></div>` +
        `<div class="fc-sb-dock"><div class="fc-sb-cap"><span class="fc-sb-cap-n"></span><span class="fc-sb-cap-t"></span></div>` +
        `<div class="fc-sb-tools" hidden>` +
        `<div class="fc-sb-seg" role="group" aria-label="${t('Tool')}">` +
        `<button class="fc-sb-seg-b" type="button" data-tool="pencil" data-en-title="Pencil" title="${t('Pencil')}" aria-label="${t('Pencil')}">${icon('sbPencil', 16)}</button>` +
        `<button class="fc-sb-seg-b" type="button" data-tool="eraser" data-en-title="Eraser" title="${t('Eraser')}" aria-label="${t('Eraser')}">${icon('sbEraser', 16)}</button></div>` +
        `<label class="fc-sb-colour" data-en-title="Colour" title="${t('Colour')}"><input type="color" aria-label="${t('Colour')}"></label>` +
        `<label class="fc-sb-size"><span data-en="Size">${t('Size')}</span><input type="range" min="${SIZE_MIN}" max="${SIZE_MAX}" step="1"><output></output></label>` +
        `<span class="fc-sb-sp"></span>` +
        `<button class="cv-btn" type="button" data-act="undo">${icon('undo', 14)}<span data-en="Undo">${t('Undo')}</span></button>` +
        `<button class="cv-btn" type="button" data-act="clearCanvas">${icon('trash', 14)}<span data-en="Clear">${t('Clear')}</span></button>` +
        `<button class="cv-btn cv-btn-primary" type="button" data-act="done">${icon('check', 14)}<span data-en="Done">${t('Done')}</span></button></div></div></section>`,
    );
    this.frame = q(this.el, '.fc-sb-frame');
    this.empty = q(this.el, '.fc-sb-empty');
    this.blank = q(this.el, '.fc-sb-blank');
    this.canvas = q<HTMLCanvasElement>(this.el, '.fc-sb-canvas');
    this.cap = q(this.el, '.fc-sb-cap');
    this.capN = q(this.el, '.fc-sb-cap-n');
    this.capT = q(this.el, '.fc-sb-cap-t');
    this.tools = q(this.el, '.fc-sb-tools');
    this.colour = q<HTMLInputElement>(this.el, 'input[type="color"]');
    this.size = q<HTMLInputElement>(this.el, 'input[type="range"]');
    this.out = q(this.el, 'output');
    this.undo = q<HTMLButtonElement>(this.el, '[data-act="undo"]');
    this.swap = new Swap(q<HTMLImageElement>(this.el, '.fc-sb-img'));
    this.pad = new SketchPad(this.canvas, store, pictures, settle);

    this.el.addEventListener('click', (e) => this.click(e));
    this.colour.addEventListener('input', () => this.pad.configure({ colour: this.colour.value }));
    this.size.addEventListener('input', () => this.pad.configure({ size: Number(this.size.value) }));
    this.pad.on(() => this.paint());
    store.on('reset', () => {
      void this.pad.end();
      this.paint();
    });
    store.on('select', () => {
      if (this.pad.active && this.pad.shotId !== this.store.selectedId) void this.pad.end();
      this.paint();
      this.warmNext();
    });
    store.on('shots', (kind, id) => {
      if (kind === 'structure' || id === this.store.selectedId) this.paint();
    });
    pictures.on((id) => {
      if (id === this.store.selectedId) this.paint();
    });
    onLanguage(() => {
      relabel(this.el);
      setAttr(this.el, 'aria-label', t('Preview'));
      this.paint();
    });
    this.paint();
  }

  async startSketch(): Promise<void> {
    const shot = this.store.selected;
    if (!shot) return;
    this.store.pause();
    if (this.pad.active && this.pad.shotId === shot.id) return;
    if (this.pad.active) await this.pad.end();
    await this.pad.begin(shot);
    this.paint();
  }

  async stopSketch(): Promise<void> {
    await this.pad.end();
    this.paint();
  }

  private click(e: MouseEvent): void {
    const target = e.target instanceof Element ? e.target : null;
    const tool = target?.closest<HTMLElement>('.fc-sb-seg-b');
    if (tool) {
      this.pad.configure({ tool: tool.dataset.tool as Tool });
      return;
    }
    const b = target?.closest<HTMLButtonElement>('[data-act]');
    if (!b || b.disabled) return;
    switch (b.dataset.act) {
      case 'add':
        this.actions.add();
        break;
      case 'file':
        this.actions.file();
        break;
      case 'library':
        this.actions.library();
        break;
      case 'sketch':
        this.actions.sketch();
        break;
      case 'undo':
        this.pad.undo();
        break;
      case 'clearCanvas':
        this.pad.clear();
        break;
      case 'done':
        void this.stopSketch();
        break;
      default:
        break;
    }
  }

  private warmNext(): void {
    const next = this.store.shots[this.store.index + 1];
    if (next) this.swap.prefetch(this.pictures.full(next));
  }

  private paint(): void {
    const shots = this.store.shots;
    const shot = this.store.selected;
    const none = shots.length === 0;
    setHidden(this.frame, none);
    setHidden(this.empty, !none);
    const drawing = !!shot && this.pad.drawing && this.pad.shotId === shot.id;
    const src = shot && !drawing ? this.pictures.full(shot) : null;
    setHidden(this.blank, !shot || drawing || !!src);
    if (drawing) {
      setHidden(this.canvas, false);
    } else {
      this.swap.show(src, () => {
        if (!this.pad.drawing) setHidden(this.canvas, true);
      });
    }
    setHidden(this.tools, !drawing);
    setHidden(this.cap, drawing);
    const title = shot?.title.trim() ?? '';
    setText(this.capN, shot ? t('Shot {n}').replace('{n}', String(this.store.index + 1)) : '');
    setText(this.capT, title);
    this.paintTools();
  }

  private paintTools(): void {
    for (const b of Array.from(this.el.querySelectorAll<HTMLElement>('.fc-sb-seg-b'))) setAttr(b, 'aria-pressed', b.dataset.tool === this.pad.tool ? 'true' : 'false');
    if (this.colour.value !== this.pad.colour) this.colour.value = this.pad.colour;
    if (this.size.value !== String(this.pad.size)) this.size.value = String(this.pad.size);
    setText(this.out, String(this.pad.size));
    setDisabled(this.undo, this.pad.undoable === 0);
    setAttr(this.undo, 'title', `${t('Undo')} (${this.pad.undoable}/${UNDO_LIMIT})`);
  }
}
