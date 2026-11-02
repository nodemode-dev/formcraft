import type { ModelNode } from '../../../engine/canvas/types';
import { mediaFileUrl } from '../../../io/api';
import { el, q, setHidden, setStyleVar, setText } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import { importBlob } from '../../tools/hidden-import';
import { reason, stamp } from '../base/util';
import type { CanvasContext } from '../context';
import { FOV_RANGE, ModelRig, SCALE_RANGE, clampView } from './render';

type Dial = 'scale' | 'orbit' | 'fov';

const RAD_PER_PX = 0.01;
const SCALE_PER_PX = 0.01;
const FOV_PER_PX = 0.3;
const DIAL_GAP = 62;

const SHELL =
  `<div class="fc-cg-e3d" hidden>` +
  `<div class="fc-cg-e3d-frame"><span class="fc-cg-e3d-wait" hidden>${icon('loading', 20)}</span></div>` +
  `<div class="fc-cg-e3d-dials" role="group" data-en-aria="Edit 3D">` +
  `<button class="fc-cg-dial" type="button" data-dial="scale" data-en-title="Scale: drag" title="${t('Scale: drag')}">${icon('scScale', 18)}<span class="fc-cg-dial-v"></span></button>` +
  `<button class="fc-cg-dial" type="button" data-dial="orbit" data-en-title="Rotate: drag" title="${t('Rotate: drag')}">${icon('scRotate', 18)}<span class="fc-cg-dial-v"></span></button>` +
  `<button class="fc-cg-dial" type="button" data-dial="fov" data-en-title="Field of view: drag" title="${t('Field of view: drag')}">${icon('scLens', 18)}<span class="fc-cg-dial-v"></span></button>` +
  `<button class="fc-cg-dial is-commit" type="button" data-dial="commit" data-en-title="Apply" title="${t('Apply')}">${icon('check', 18)}</button>` +
  `</div></div>`;

export class Edit3D {
  private readonly btn = el<HTMLButtonElement>(`<button class="cv-btn fc-cg-e3d-btn" type="button" hidden>${icon('cube', 14)}<span data-en="Edit 3D">${t('Edit 3D')}</span></button>`);
  private readonly root = el(SHELL);
  private readonly frame: HTMLElement;
  private readonly wait: HTMLElement;
  private readonly dials: HTMLElement;
  private rig: ModelRig | null = null;
  private node: ModelNode | null = null;
  private view = clampView({ scale: 1, yaw: 0, pitch: 0, fov: 45 });
  private start = '';
  private raf = 0;
  private busy = false;
  private run = 0;
  private drag: { dial: Dial; x: number; y: number; id: number } | null = null;

  constructor(private readonly ctx: CanvasContext) {
    this.frame = q(this.root, '.fc-cg-e3d-frame');
    this.wait = q(this.root, '.fc-cg-e3d-wait');
    this.dials = q(this.root, '.fc-cg-e3d-dials');
    ctx.slots.overlay.append(this.btn, this.root);
    const sync = (): void => this.place();
    ctx.store.on('selection', () => {
      this.followSelection();
      sync();
    });
    ctx.store.on('scene', sync);
    ctx.store.on('base', () => {
      if (this.node) void this.close(false);
      sync();
    });
    ctx.store.on('reset', () => {
      if (this.node) void this.close(false);
      sync();
    });
    ctx.stage.on('view', sync);
    ctx.stage.on('gesture', sync);
    this.btn.addEventListener('click', () => {
      const n = this.single();
      if (n) void this.open(n);
    });
    this.btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.dials.addEventListener('pointerdown', (e) => this.onDialDown(e));
    this.dials.addEventListener('pointermove', (e) => this.onDialMove(e));
    this.dials.addEventListener('pointerup', (e) => this.onDialUp(e));
    this.dials.addEventListener('pointercancel', (e) => this.onDialUp(e));
    q(this.dials, '[data-dial="commit"]').addEventListener('click', () => void this.close(true));
    window.addEventListener('pointerdown', (e) => this.onOutside(e), true);
    window.addEventListener('keydown', (e) => this.onKey(e), true);
    onLanguage(() => relabel(this.root));
    this.place();
  }

  get isOpen(): boolean {
    return this.node !== null;
  }

  private single(): ModelNode | null {
    const sel = this.ctx.store.selectedNodes();
    return sel.length === 1 && sel[0].kind === 'model' ? (sel[0] as ModelNode) : null;
  }

  private followSelection(): void {
    if (!this.node) return;
    const now = this.single();
    if (!now || now.id !== this.node.id) void this.close(true);
  }

  private place(): void {
    const open = this.node !== null;
    const target = open ? (this.ctx.store.node(this.node?.id ?? '') as ModelNode | undefined) : this.single();
    const show = !!target && !this.ctx.stage.gesturing;
    setHidden(this.btn, !show || open);
    setHidden(this.root, !open || !show);
    if (!target || !show) return;
    const layer = this.ctx.slots.overlay.getBoundingClientRect();
    const zoom = this.ctx.stage.zoom;
    const o = this.ctx.stage.canvasToClient(target.x, target.y);
    const w = Math.max(1, target.width * target.scaleX * zoom);
    const h = Math.max(1, target.height * target.scaleY * zoom);
    const rad = (target.rotation * Math.PI) / 180;
    const ox = o.x - layer.left;
    const oy = o.y - layer.top;
    const cx = ox + (w / 2) * Math.cos(rad) - (h / 2) * Math.sin(rad);
    const cy = oy + (w / 2) * Math.sin(rad) + (h / 2) * Math.cos(rad);
    this.frame.style.width = `${w}px`;
    this.frame.style.height = `${h}px`;
    this.frame.style.transform = `translate(${ox}px, ${oy}px) rotate(${target.rotation}deg)`;
    this.dials.style.transform = `translate(${cx}px, ${cy}px)`;
    this.btn.style.transform = `translate(${cx}px, ${cy}px) translate(-50%, -50%)`;
    setStyleVar(this.root, '--fc-cg-dial-gap', `${DIAL_GAP}px`);
  }

  private paintValues(): void {
    const v = this.view;
    setText(q(this.dials, '[data-dial="scale"] .fc-cg-dial-v'), `${v.scale.toFixed(2)}x`);
    setText(q(this.dials, '[data-dial="orbit"] .fc-cg-dial-v'), `${Math.round(((v.yaw * 180) / Math.PI) % 360)}°`);
    setText(q(this.dials, '[data-dial="fov"] .fc-cg-dial-v'), `${Math.round(v.fov)}°`);
  }

  private schedule(): void {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.rig?.draw(this.view);
    });
  }

  private async open(node: ModelNode): Promise<void> {
    if (this.node || this.busy) return;
    const run = ++this.run;
    this.busy = true;
    this.node = node;
    this.view = clampView(node.view);
    this.start = JSON.stringify(this.view);
    this.btn.disabled = true;
    setHidden(this.wait, false);
    setHidden(this.root, false);
    setHidden(this.btn, true);
    this.ctx.stage.setOverrides(new Map([[node.id, { width: 0.001, height: 0.001 }]]));
    document.dispatchEvent(new CustomEvent('fc-canvas-edit3d', { detail: { open: true } }));
    const rig = new ModelRig();
    this.rig = rig;
    try {
      await rig.load(mediaFileUrl(node.model.$media));
      if (run !== this.run) return;
      this.frame.replaceChildren(this.wait, rig.canvas);
      rig.canvas.className = 'fc-cg-e3d-canvas';
      setHidden(this.wait, true);
      this.paintValues();
      rig.draw(this.view);
    } catch (err) {
      if (run !== this.run) return;
      this.ctx.toast(reason(err, t('The 3D model could not be opened.')), 'error', { key: 'canvas-e3d-open' });
      this.teardown();
    } finally {
      this.busy = false;
      this.btn.disabled = false;
      this.place();
    }
  }

  async close(commit: boolean): Promise<void> {
    const node = this.node;
    const rig = this.rig;
    if (!node) return;
    const view = this.view;
    const changed = JSON.stringify(view) !== this.start;
    const run = ++this.run;
    this.node = null;
    const ready = rig !== null && rig.canvas.isConnected && this.ctx.store.node(node.id) !== undefined;
    let keep = false;
    if (commit && changed && ready && rig) {
      try {
        const png = await rig.png(view);
        const media = await importBlob(png, `canvas-model-${stamp()}.png`, { hidden: true });
        if (this.ctx.store.node(node.id)) {
          this.ctx.store.updateNode(node.id, { render: { $media: media.id }, view });
          keep = true;
        }
      } catch (err) {
        this.ctx.toast(reason(err, t('The 3D model could not be drawn.')), 'error', { key: 'canvas-e3d-commit' });
      }
    }
    if (run !== this.run) return;
    this.rig = rig;
    this.teardown();
    const sel = this.ctx.store.selected;
    if (commit && keep && sel.length === 1 && sel[0] === node.id) this.ctx.store.clearSelection();
    this.place();
  }

  private teardown(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.drag = null;
    this.node = null;
    this.rig?.dispose();
    this.rig = null;
    this.frame.replaceChildren(this.wait);
    setHidden(this.wait, true);
    setHidden(this.root, true);
    this.ctx.stage.setOverrides(null);
    document.dispatchEvent(new CustomEvent('fc-canvas-edit3d', { detail: { open: false } }));
  }

  private onDialDown(e: PointerEvent): void {
    const b = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-dial]') : null;
    const dial = b?.dataset.dial;
    if (!b || e.button !== 0 || (dial !== 'scale' && dial !== 'orbit' && dial !== 'fov')) return;
    e.preventDefault();
    b.setPointerCapture(e.pointerId);
    this.drag = { dial, x: e.clientX, y: e.clientY, id: e.pointerId };
  }

  private onDialMove(e: PointerEvent): void {
    const d = this.drag;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x;
    const dy = e.clientY - d.y;
    d.x = e.clientX;
    d.y = e.clientY;
    const v = { ...this.view };
    if (d.dial === 'scale') v.scale = Math.min(SCALE_RANGE.max, Math.max(SCALE_RANGE.min, v.scale + dx * SCALE_PER_PX));
    else if (d.dial === 'orbit') {
      v.yaw += dx * RAD_PER_PX;
      v.pitch -= dy * RAD_PER_PX;
    } else v.fov = Math.min(FOV_RANGE.max, Math.max(FOV_RANGE.min, v.fov + dx * FOV_PER_PX));
    this.view = clampView(v);
    this.paintValues();
    this.schedule();
  }

  private onDialUp(e: PointerEvent): void {
    if (this.drag?.id === e.pointerId) this.drag = null;
  }

  private onOutside(e: PointerEvent): void {
    if (!this.node || e.button !== 0) return;
    const t0 = e.target instanceof Node ? e.target : null;
    if (t0 && (this.root.contains(t0) || this.btn.contains(t0))) return;
    void this.close(true);
  }

  private onKey(e: KeyboardEvent): void {
    if (!this.node || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    void this.close(true);
  }
}

export function mountEdit3D(ctx: CanvasContext): Edit3D {
  return new Edit3D(ctx);
}
