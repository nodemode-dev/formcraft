import { MAX_CAMERAS } from '../../../engine/scene/types';
import { el, patchList, q, setAttr, setClass, setHidden, setText, setTitle } from '../../dom';
import { onLanguage, relabel, t, tn } from '../../i18n';
import { icon } from '../../icons';
import { PickPop } from '../../prompt/pick-pop';
import type { SceneContext } from '../context';

export class CameraPick {
  readonly el: HTMLButtonElement;

  private readonly pop: PickPop;
  private readonly label: HTMLElement;
  private readonly list: HTMLElement;
  private readonly foot: HTMLElement;

  constructor(private readonly ctx: SceneContext) {
    this.el = el<HTMLButtonElement>(
      `<button class="fc-pill fc-gen-cam" type="button" aria-haspopup="listbox" aria-expanded="false" data-en-title="Camera to capture">` +
        `<span class="fc-gen-cam-i">${icon('genCamera', 14)}</span><span class="fc-gen-cam-t"></span><span class="fc-pill-chev">${icon('chevronDown', 12)}</span></button>`,
    );
    this.label = q(this.el, '.fc-gen-cam-t');
    this.pop = new PickPop({ anchor: this.el, label: 'Choose a camera', className: 'fc-gen-cam-pop', prefer: 'down', onOpen: () => this.paintList() });
    this.pop.el.innerHTML = `<div class="fc-gen-cam-list" role="listbox" tabindex="-1"></div><div class="fc-gen-cam-foot"></div>`;
    this.list = q(this.pop.el, '.fc-gen-cam-list');
    this.foot = q(this.pop.el, '.fc-gen-cam-foot');
    relabel(this.el);

    this.el.addEventListener('click', () => this.pop.toggle(() => this.list.querySelector<HTMLElement>('[aria-selected="true"]') ?? this.list));
    this.list.addEventListener('click', (e) => {
      const row = e.target instanceof Element ? e.target.closest<HTMLElement>('.fc-gen-cam-row') : null;
      if (!row?.dataset.id) return;
      this.ctx.store.setActiveCamera(row.dataset.id);
      this.pop.close(true);
    });
    this.list.addEventListener('keydown', (e) => this.onKey(e));

    const refresh = (): void => this.paint();
    const { store } = ctx;
    store.on('env', (keys) => {
      if (keys.includes('activeCamera')) refresh();
    });
    store.on('reset', refresh);
    store.on('order', refresh);
    store.on('added', refresh);
    store.on('removed', refresh);
    store.on('changed', (id, keys) => {
      if (store.object(id)?.kind === 'camera' && (keys.includes('name') || keys.includes('camera'))) refresh();
    });
    onLanguage(() => {
      relabel(this.el);
      this.paint();
    });
    this.paint();
  }

  private name(id: string): string {
    return this.ctx.store.object(id)?.name ?? t('Camera');
  }

  paint(): void {
    const id = this.ctx.store.doc.activeCamera;
    const count = this.ctx.store.cameras.length;
    setText(this.label, this.name(id));
    const text = `${t('Camera to capture')}: ${this.name(id)}`;
    setTitle(this.el, text);
    setAttr(this.el, 'aria-label', text);
    setClass(this.el, 'is-single', count < 2);
    if (this.pop.isOpen) this.paintList();
  }

  private paintList(): void {
    const { store } = this.ctx;
    const active = store.doc.activeCamera;
    patchList(this.list, store.cameras.map((c) => ({ id: c.id, name: c.name, focal: c.camera?.focal ?? 0 })), {
      key: (c) => c.id,
      create: (c) => {
        const row = el<HTMLButtonElement>(
          `<button class="fc-gen-cam-row" type="button" role="option"><span class="fc-gen-cam-name"></span><span class="fc-gen-cam-focal"></span><span class="fc-gen-cam-tick">${icon('check', 14)}</span></button>`,
        );
        row.dataset.id = c.id;
        this.fillRow(row, c, active);
        return row;
      },
      update: (node, c) => this.fillRow(node, c, active),
    });
    for (const node of Array.from(this.list.children) as HTMLElement[]) {
      const on = node.dataset.id === active;
      setAttr(node, 'aria-selected', String(on));
      setClass(node, 'is-chosen', on);
    }
    const n = store.cameras.length;
    setText(this.foot, n >= MAX_CAMERAS ? t('Camera limit reached') : tn(n, '{n} camera in this scene', '{n} cameras in this scene'));
    setHidden(this.foot, false);
  }

  private fillRow(node: HTMLElement, c: { id: string; name: string; focal: number }, active: string): void {
    setText(q(node, '.fc-gen-cam-name'), c.name);
    setText(q(node, '.fc-gen-cam-focal'), c.focal ? `${Math.round(c.focal)} mm` : '');
    const on = c.id === active;
    setAttr(node, 'aria-selected', String(on));
    setClass(node, 'is-chosen', on);
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const rows = Array.from(this.list.querySelectorAll<HTMLElement>('.fc-gen-cam-row'));
    if (!rows.length) return;
    e.preventDefault();
    const at = rows.indexOf(document.activeElement as HTMLElement);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? rows.length - 1 : Math.min(rows.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1)));
    rows[next].focus();
  }
}
