import { studios } from '../../../engine/studios';
import type { BoardView } from '../../../engine/board/types';
import { BoardStore } from '../../../engine/board/store';
import type { Media } from '../../../io/api';
import { commands } from '../../../engine/commands';
import { anyDialogOpen } from '../../dialogs';
import { delayedIndicator, el, patchList, q, setAttr, setClass, setHidden, setText } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import { registerProjectOpener } from '../../projects/session';
import { toast } from '../../toasts';
import { canvasDrop } from '../bridge';
import { SLOT_NAMES, type BoardContext, type Slots } from '../context';
import { Adder } from '../grid/add';
import { GridView } from '../grid/grid';
import { SelectionBar } from '../grid/selbar';
import { GridToolbar } from '../grid/toolbar';
import { Inspector } from '../inspector/inspector';
import { Present } from '../present/present';
import { BoardSession } from './boards';
import { registerBoardCommands } from './commands';
import { learnAspects, parseWebUrl } from './media';
import { Popover } from './popover';

const slot = (name: string): string => `<div class="fc-bd-slot fc-bd-${name}" data-slot="${name}"></div>`;

const skeleton = (): string =>
  `<div class="fc-bd" data-state="idle">` +
  `<div class="fc-bd-slot fc-bd-top" data-slot="top">` +
  `<button class="fc-bd-pick" type="button" aria-haspopup="true" aria-expanded="false" data-en-title="Boards" title="${t('Boards')}">${icon('board', 16)}<span class="fc-bd-pick-name"></span>${icon('chevronDown', 14)}</button>` +
  `<div class="fc-bd-switch" role="group" aria-label="${t('View')}">` +
  `<button class="fc-bd-sw" type="button" data-view="grid">${icon('viewGrid', 14)}<span data-en="Grid">${t('Grid')}</span></button>` +
  `<button class="fc-bd-sw" type="button" data-view="canvas">${icon('canvas', 14)}<span data-en="Canvas">${t('Canvas')}</span></button></div>` +
  `<span class="fc-bd-spacer"></span><span class="fc-bd-saved" aria-live="polite"></span>` +
  `<button class="fc-bg-btn fc-bd-present" type="button">${icon('bdPresent', 14)}<span data-en="Present">${t('Present')}</span></button></div>` +
  `<div class="fc-bd-slot fc-bd-view" data-slot="view"><div class="fc-bd-gridhost"></div><div class="fc-bd-canvashost" hidden></div></div>` +
  `${slot('bottom')}${slot('modal')}` +
  `<div class="fc-bd-boot" hidden role="status" aria-live="polite"><span class="fc-bd-boot-icon" data-k="wait">${icon('loading', 20)}</span>` +
  `<span class="fc-bd-boot-icon" data-k="fail" hidden>${icon('warning', 20)}</span><p class="fc-bd-boot-note"></p>` +
  `<button type="button" class="fc-bd-retry" data-en="Try again" hidden>${t('Try again')}</button></div></div>`;

export class BoardShell {
  readonly ctx: BoardContext;
  readonly store = new BoardStore();
  readonly session: BoardSession;
  readonly adder: Adder;
  readonly grid: GridView;
  readonly inspector: Inspector;
  readonly present: Present;
  private readonly root: HTMLElement;
  private readonly pickBtn: HTMLButtonElement;
  private readonly pickName: HTMLElement;
  private readonly saved: HTMLElement;
  private readonly gridHost: HTMLElement;
  private readonly canvasHost: HTMLElement;
  private readonly boot: HTMLElement;
  private readonly bootNote: HTMLElement;
  private readonly bootWait: HTMLElement;
  private readonly bootFail: HTMLElement;
  private readonly bootRetry: HTMLButtonElement;
  private readonly picker = new Popover({ className: 'fc-bd-pick-pop' });
  private readonly toolbar: GridToolbar;
  private canvasState: 'idle' | 'loading' | 'ready' = 'idle';
  private revealed = false;
  private stopBoot: (() => void) | null = null;

  constructor(private readonly host: HTMLElement) {
    this.root = el<HTMLElement>(skeleton());
    host.replaceChildren(this.root);
    const slots = {} as Record<(typeof SLOT_NAMES)[number], HTMLElement>;
    for (const name of SLOT_NAMES) slots[name] = q(this.root, `[data-slot="${name}"]`);
    this.ctx = { store: this.store, host, slots: slots as Slots, toast, commands };
    this.pickBtn = q<HTMLButtonElement>(this.root, '.fc-bd-pick');
    this.pickName = q(this.root, '.fc-bd-pick-name');
    this.saved = q(this.root, '.fc-bd-saved');
    this.gridHost = q(this.root, '.fc-bd-gridhost');
    this.canvasHost = q(this.root, '.fc-bd-canvashost');
    this.boot = q(this.root, '.fc-bd-boot');
    this.bootNote = q(this.root, '.fc-bd-boot-note');
    this.bootWait = q(this.root, '.fc-bd-boot-icon[data-k="wait"]');
    this.bootFail = q(this.root, '.fc-bd-boot-icon[data-k="fail"]');
    this.bootRetry = q<HTMLButtonElement>(this.root, '.fc-bd-retry');
    this.session = new BoardSession(this.store);
    this.inspector = new Inspector(this.ctx);
    this.present = new Present(this.ctx);
    this.adder = new Adder(this.ctx, { reveal: (id) => this.grid.reveal(id), edit: (id) => this.grid.edit(id) });
    this.grid = new GridView({ ctx: this.ctx, adder: this.adder, open: (id) => this.inspector.open(id) });
    this.toolbar = new GridToolbar(this.ctx, this.session, this.adder);
    const bar = new SelectionBar(this.ctx);
    this.gridHost.append(this.toolbar.bar, this.toolbar.chips, this.grid.root);
    this.ctx.slots.bottom.appendChild(bar.root);
    registerBoardCommands({ ctx: this.ctx, grid: this.grid, adder: this.adder, inspector: this.inspector, present: this.present, active: () => this.active });
    this.wire();
    this.paint();
    this.paintView();
  }

  get active(): boolean {
    return studios.activeRoot === 'board';
  }

  private wire(): void {
    const s = this.store;
    this.root.addEventListener('click', (e) => {
      const sw = (e.target as Element).closest<HTMLElement>('.fc-bd-sw');
      if (sw?.dataset.view) {
        s.setView(sw.dataset.view as BoardView);
        return;
      }
      if ((e.target as Element).closest('.fc-bd-present')) this.present.open();
    });
    this.pickBtn.addEventListener('click', () => {
      if (this.picker.isOpen) this.picker.close();
      else {
        this.paintPicker();
        this.picker.open(this.pickBtn);
      }
    });
    this.picker.panel.addEventListener('click', (e) => {
      const t0 = e.target as Element;
      const row = t0.closest<HTMLElement>('.fc-bd-row');
      if (t0.closest('[data-act="new"]')) {
        this.picker.close();
        void this.session.create();
      } else if (row && t0.closest('.fc-bd-row-del')) {
        void this.session.remove(row.dataset.id ?? '');
      } else if (row && t0.closest('.fc-bd-row-main')) {
        this.picker.close();
        void this.session.switchTo(row.dataset.id ?? '');
      }
    });
    this.session.on(() => {
      this.paint();
      if (this.picker.isOpen) this.paintPicker();
    });
    this.session.onLoaded(() => {
      learnAspects(s);
      this.paintView();
    });
    s.on('view', () => this.paintView());
    s.on('dirty', () => this.paintSaved());
    this.bootRetry.addEventListener('click', () => void this.session.start());
    studios.on('active', (id) => {
      if (studios.rootOf(id) === 'board') this.enter();
    });
    registerProjectOpener('board', async (project) => {
      if (this.session.state === 'ready') await this.session.switchTo(project.id);
      else await this.session.start(project.id);
    });
    document.addEventListener('paste', (e) => this.onPaste(e));
    window.addEventListener('beforeunload', (e) => {
      if (!this.store.dirty) return;
      void this.session.flush();
      e.preventDefault();
      e.returnValue = '';
    });
    if (this.active) this.enter();
  }

  private enter(): void {
    if (this.session.state === 'idle' || this.session.state === 'failed') {
      this.stopBoot?.();
      this.stopBoot = delayedIndicator(
        () => {
          this.revealed = true;
          this.paint();
        },
        () => {
          this.revealed = false;
          this.paint();
        },
      );
      void this.session.start().finally(() => {
        this.stopBoot?.();
        this.stopBoot = null;
      });
    }
    this.grid.setActive(this.store.view === 'grid');
    this.paint();
  }

  private paint(): void {
    const st = this.session.state;
    setText(this.pickName, st === 'ready' ? this.session.name : '');
    this.root.dataset.state = st;
    const failed = st === 'failed';
    setHidden(this.boot, !(failed || (st === 'loading' && this.revealed)));
    setHidden(this.bootWait, failed);
    setHidden(this.bootFail, !failed);
    setHidden(this.bootRetry, !failed);
    setText(this.bootNote, failed ? this.session.error : t('Opening the board'));
    this.paintSaved();
  }

  private paintSaved(): void {
    const dirty = this.store.dirty;
    setText(this.saved, this.session.state === 'ready' ? (dirty ? t('Saving...') : t('Saved')) : '');
    setClass(this.saved, 'is-dirty', dirty);
  }

  private paintPicker(): void {
    const list = this.session.boards();
    const panel = this.picker.panel;
    let rows = panel.querySelector<HTMLElement>('.fc-bd-rows');
    if (!rows) {
      panel.innerHTML = `<div class="fc-bd-rows" role="listbox"></div><button class="fc-bd-new" type="button" data-act="new">${icon('plus', 14)}<span data-en="New board">${t('New board')}</span></button>`;
      rows = q(panel, '.fc-bd-rows');
    }
    patchList(rows, list, {
      key: (p) => p.id,
      create: (p) => {
        const r = el<HTMLElement>(
          `<div class="fc-bd-row" role="option"><button class="fc-bd-row-main" type="button"><span class="fc-bd-row-check">${icon('check', 14)}</span><span class="fc-bd-row-name"></span></button>` +
            `<button class="fc-bd-row-del" type="button" data-en-title="Delete the board" title="${t('Delete the board')}" aria-label="${t('Delete the board')}">${icon('trash', 14)}</button></div>`,
        );
        r.dataset.id = p.id;
        return r;
      },
      update: () => undefined,
    });
    for (const r of Array.from(rows.children) as HTMLElement[]) {
      const p = list.find((x) => x.id === r.dataset.id);
      setText(q(r, '.fc-bd-row-name'), p?.name ?? '');
      const on = r.dataset.id === this.session.id;
      setClass(r, 'is-active', on);
      setAttr(r, 'aria-selected', on ? 'true' : 'false');
    }
  }

  private paintView(): void {
    const view = this.store.view;
    for (const b of Array.from(this.root.querySelectorAll<HTMLElement>('[data-view]'))) {
      const on = b.dataset.view === view;
      setClass(b, 'is-on', on);
      setAttr(b, 'aria-pressed', on ? 'true' : 'false');
    }
    setHidden(this.gridHost, view !== 'grid');
    setHidden(this.canvasHost, view !== 'canvas');
    this.grid.setActive(view === 'grid' && this.active);
    this.root.dataset.view = view;
    if (view === 'canvas' && this.session.state === 'ready') void this.ensureCanvas();
  }

  private async ensureCanvas(): Promise<void> {
    if (this.canvasState !== 'idle') return;
    this.canvasState = 'loading';
    try {
      const mod = await import('../canvas');
      mod.mountBoardCanvas(this.ctx, this.canvasHost);
      this.canvasState = 'ready';
    } catch (err) {
      console.error('[board] canvas', err);
      this.canvasState = 'idle';
      toast(t('The board canvas could not be loaded.'), 'error', { key: 'board-canvas-failed' });
      this.store.setView('grid');
    }
  }

  private onPaste(e: ClipboardEvent): void {
    if (!this.active || this.store.view !== 'grid' || this.session.state !== 'ready') return;
    if (this.inspector.isOpen || this.present.isOpen || anyDialogOpen()) return;
    const tgt = e.target;
    if (tgt instanceof HTMLElement && (tgt.isContentEditable || tgt instanceof HTMLTextAreaElement || (tgt instanceof HTMLInputElement && !['checkbox', 'radio', 'button'].includes(tgt.type)))) return;
    const data = e.clipboardData;
    if (!data) return;
    const pics = Array.from(data.files ?? []).some((f) => f.type.startsWith('image/'));
    if (!pics && !parseWebUrl(data.getData('text/plain'))) return;
    e.preventDefault();
    void this.adder.paste(data);
  }

  async dropFiles(files: File[], x: number, y: number): Promise<boolean> {
    if (this.session.state !== 'ready') return false;
    if (this.store.view === 'canvas') {
      const drop = canvasDrop();
      return drop ? Boolean(await drop.files(files, x, y)) : false;
    }
    return (await this.adder.addFiles(files)) > 0;
  }

  async dropMedia(media: Media[], x: number, y: number): Promise<boolean> {
    if (this.session.state !== 'ready') return false;
    if (this.store.view === 'canvas') {
      const drop = canvasDrop();
      return drop ? Boolean(await drop.media(media, x, y)) : false;
    }
    return this.adder.addMedia(media) > 0;
  }

  flush(): Promise<boolean> {
    return this.session.flush();
  }
}
