import { BLANK_SIZES } from '../../../engine/canvas/types';
import { Dialog } from '../../dialogs';
import { el, escapeHtml, setAttr, setClass, setDisabled } from '../../dom';
import { t } from '../../i18n';

const GROUPS: ReadonlyArray<{ title: string; test: (w: number, h: number) => boolean }> = [
  { title: 'Square', test: (w, h) => w === h },
  { title: 'Landscape', test: (w, h) => w > h },
  { title: 'Portrait', test: (w, h) => w < h },
];

const BOX = { w: 56, h: 36 };

class BlankDialog extends Dialog {
  private readonly create: HTMLButtonElement;
  private chosen: readonly [number, number] | null = null;
  private resolve: ((size: readonly [number, number] | null) => void) | null = null;

  constructor() {
    super('Choose canvas size', 560);
    const form = el('<div class="fc-cg-sizes" role="radiogroup"></div>');
    form.setAttribute('aria-label', t('Canvas size'));
    for (const g of GROUPS) {
      const row = el(`<div class="fc-cg-size-group"><span class="fc-cg-size-title" data-en="${g.title}">${t(g.title)}</span><div class="fc-cg-size-row"></div></div>`);
      const holder = row.querySelector<HTMLElement>('.fc-cg-size-row');
      for (const [w, h] of BLANK_SIZES.filter(([bw, bh]) => g.test(bw, bh))) {
        const k = Math.min(BOX.w / w, BOX.h / h);
        const b = el<HTMLButtonElement>(
          `<button class="fc-cg-size" type="button" role="radio" aria-checked="false" data-w="${w}" data-h="${h}">` +
            `<span class="fc-cg-size-box" style="width:${Math.max(8, Math.round(w * k))}px;height:${Math.max(8, Math.round(h * k))}px"></span>` +
            `<span class="fc-cg-size-text">${escapeHtml(`${w} x ${h}`)}</span></button>`,
        );
        holder?.append(b);
      }
      form.append(row);
    }
    this.body.append(form);
    this.button('Cancel', 'ghost', () => this.finish(null));
    this.create = this.button('Create canvas', 'primary', () => this.finish(this.chosen));
    setDisabled(this.create, true);
    this.onClose = () => this.finish(null);
    form.addEventListener('click', (e) => {
      const b = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.fc-cg-size') : null;
      if (!b) return;
      this.chosen = [Number(b.dataset.w), Number(b.dataset.h)];
      for (const n of Array.from(form.querySelectorAll<HTMLElement>('.fc-cg-size'))) {
        const on = n === b;
        setClass(n, 'is-on', on);
        setAttr(n, 'aria-checked', String(on));
      }
      setDisabled(this.create, false);
    });
    form.addEventListener('dblclick', (e) => {
      if (e.target instanceof Element && e.target.closest('.fc-cg-size') && this.chosen) this.finish(this.chosen);
    });
  }

  ask(): Promise<readonly [number, number] | null> {
    if (this.isOpen) this.finish(null);
    this.chosen = null;
    setDisabled(this.create, true);
    for (const n of Array.from(this.body.querySelectorAll<HTMLElement>('.fc-cg-size'))) {
      setClass(n, 'is-on', false);
      setAttr(n, 'aria-checked', 'false');
    }
    this.open(this.body.querySelector<HTMLElement>('.fc-cg-size'));
    return new Promise((resolve) => {
      this.resolve = resolve;
    });
  }

  private finish(size: readonly [number, number] | null): void {
    const done = this.resolve;
    this.resolve = null;
    if (this.isOpen) this.close();
    done?.(size);
  }
}

let dialog: BlankDialog | null = null;

export function askBlankSize(): Promise<readonly [number, number] | null> {
  if (!document.getElementById('overlay-root')) return Promise.resolve(null);
  dialog ??= new BlankDialog();
  return dialog.ask();
}
