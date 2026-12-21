import { el, q, setDisabled, setHidden, setStyleVar, setText } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import type { SceneContext } from '../context';
import type { PoseLibrary } from './library';
import type { PoseMode } from './mode';

export interface BarActions {
  toggle(): void;
  animations(): void;
}

const GAP_PX = 8;

export class PoseBar {
  readonly root: HTMLElement;

  private readonly enter: HTMLElement;
  private readonly done: HTMLElement;
  private readonly bone: HTMLElement;
  private readonly poses: HTMLElement;
  private readonly anims: HTMLButtonElement;

  constructor(
    private readonly ctx: SceneContext,
    private readonly mode: PoseMode,
    private readonly library: PoseLibrary,
    private readonly actions: BarActions,
  ) {
    this.root = el(
      `<div class="fc-pz-bar" hidden role="toolbar" aria-label="${t('Pose')}">` +
        `<button type="button" class="fc-pz-btn" data-act="enter">${icon('poseFigure', 14)}<span>${t('Pose')}</span></button>` +
        `<button type="button" class="fc-pz-btn is-on" data-act="done" hidden>${icon('check', 14)}<span>${t('Done')}</span></button>` +
        '<span class="fc-pz-bone" hidden></span>' +
        `<button type="button" class="fc-pz-btn" data-act="poses" aria-haspopup="dialog">${icon('layers', 14)}<span>${t('Poses')}</span></button>` +
        `<button type="button" class="fc-pz-btn" data-act="anims">${icon('motionClip', 14)}<span>${t('Animations')}</span></button>` +
        '</div>',
    );
    this.enter = q(this.root, '[data-act="enter"]');
    this.done = q(this.root, '[data-act="done"]');
    this.bone = q(this.root, '.fc-pz-bone');
    this.poses = q(this.root, '[data-act="poses"]');
    this.anims = q<HTMLButtonElement>(this.root, '[data-act="anims"]');
    ctx.slots.modal.append(this.root);
    this.root.addEventListener('click', this.onClick);
    this.wire();
    this.measure();
    this.paint();
  }

  private wire(): void {
    const { store, editor } = this.ctx;
    const again = (): void => this.paint();
    store.on('selection', again);
    store.on('changed', (id, keys) => {
      if (id === store.selected && (keys.includes('role') || keys.includes('locked') || keys.includes('asset'))) this.paint();
    });
    store.on('removed', again);
    store.on('reset', again);
    editor.on('pose', again);
    editor.on('mode', again);
    editor.on('cameraView', again);
    editor.on('busy', again);
    editor.on('panels', again);
    this.mode.events.on('bone', () => this.paintBone());
  }

  private measure(): void {
    const top = this.ctx.slots['top-left'].parentElement;
    if (!top) return;
    const set = (): void => {
      const used = top.offsetHeight > 0 ? top.offsetTop + top.offsetHeight + GAP_PX : 0;
      setStyleVar(this.ctx.slots.modal, '--pz-top', `${used}px`);
    };
    new ResizeObserver(set).observe(top);
    set();
    const { modal } = this.ctx.slots;
    const { canvas } = this.ctx.view;
    const beside = (): void => {
      const box = modal.getBoundingClientRect();
      const stage = canvas.getBoundingClientRect();
      if (!box.width || !stage.width || !modal.offsetWidth) return;
      setStyleVar(modal, '--pz-left', `${Math.max(0, Math.round(((stage.left - box.left) * modal.offsetWidth) / box.width))}px`);
    };
    new ResizeObserver(beside).observe(canvas);
    beside();
  }

  private paintBone(): void {
    const label = this.mode.label;
    setText(this.bone, label ?? '');
    setHidden(this.bone, label === null);
  }

  paint(): void {
    const { store, editor } = this.ctx;
    const id = store.selected;
    const obj = id ? store.object(id) : undefined;
    const eligible = !!id && !!obj && obj.kind === 'model' && editor.canPose(id);
    const posing = editor.poseTarget !== null;
    setHidden(this.root, !eligible);
    setHidden(this.enter, posing);
    setHidden(this.done, !posing);
    setDisabled(this.anims, posing);
    this.poses.classList.toggle('is-on', this.library.isOpen);
    this.poses.setAttribute('aria-expanded', String(this.library.isOpen));
    if (!eligible) this.library.hide();
    else if (this.library.isOpen) this.library.refresh();
    this.paintBone();
  }

  private readonly onClick = (e: MouseEvent): void => {
    const act = (e.target instanceof Element ? e.target.closest<HTMLElement>('[data-act]') : null)?.dataset.act;
    if (act === 'enter') this.actions.toggle();
    else if (act === 'done') this.ctx.editor.setPoseTarget(null);
    else if (act === 'poses') {
      this.library.toggle();
      this.paint();
    } else if (act === 'anims') this.actions.animations();
  };
}
