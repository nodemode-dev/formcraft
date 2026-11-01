import { el } from '../../dom';
import type { Mat } from './geom';
import { TEXT_BASE_W, TEXT_FAMILY, TEXT_LEADING, TEXT_PAD, fontSizeFor } from './text';

export interface EditorTarget {
  id: string;
  width: number;
  height: number;
  text: string;
  world: Mat;
  isNew: boolean;
}

export interface EditorHooks {
  commit(id: string, text: string, height: number, isNew: boolean): void;
  cancel(id: string, isNew: boolean): void;
}

export class TextEditor {
  private readonly area: HTMLTextAreaElement;
  private target: EditorTarget | null = null;
  private done = false;

  constructor(layer: HTMLElement, private readonly hooks: EditorHooks) {
    this.area = el<HTMLTextAreaElement>('<textarea class="fc-bc-editor" rows="1" spellcheck="false" hidden aria-label="Note text"></textarea>');
    layer.appendChild(this.area);
    this.area.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        this.finish(false);
      } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        this.finish(true);
      }
    });
    this.area.addEventListener('keyup', (e) => e.stopPropagation());
    this.area.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.area.addEventListener('input', () => this.grow());
    this.area.addEventListener('blur', () => this.finish(true));
  }

  get id(): string | null {
    return this.target?.id ?? null;
  }

  get open(): boolean {
    return this.target !== null;
  }

  get element(): HTMLTextAreaElement {
    return this.area;
  }

  begin(t: EditorTarget, view: Mat): void {
    this.finish(true);
    this.target = t;
    this.done = false;
    const a = this.area;
    a.hidden = false;
    a.value = t.text;
    const fs = fontSizeFor(t.width);
    const pad = TEXT_PAD * (t.width / TEXT_BASE_W);
    a.style.width = `${t.width}px`;
    a.style.fontSize = `${fs}px`;
    a.style.lineHeight = String(TEXT_LEADING);
    a.style.padding = `${pad}px`;
    a.style.fontFamily = TEXT_FAMILY;
    this.place(t.world, view);
    this.grow();
    a.focus({ preventScroll: true });
    if (t.isNew) a.select();
    else a.setSelectionRange(a.value.length, a.value.length);
  }

  place(world: Mat, view: Mat): void {
    if (!this.target) return;
    const m: Mat = [
      view[0] * world[0] + view[2] * world[1],
      view[1] * world[0] + view[3] * world[1],
      view[0] * world[2] + view[2] * world[3],
      view[1] * world[2] + view[3] * world[3],
      view[0] * world[4] + view[2] * world[5] + view[4],
      view[1] * world[4] + view[3] * world[5] + view[5],
    ];
    this.target.world = world;
    this.area.style.transform = `matrix(${m.join(',')})`;
  }

  currentHeight(): number {
    return this.target ? Math.max(this.target.height, this.area.scrollHeight) : 0;
  }

  private grow(): void {
    const a = this.area;
    if (!this.target) return;
    a.style.height = 'auto';
    a.style.height = `${Math.max(this.target.height, a.scrollHeight)}px`;
  }

  finish(commit: boolean): void {
    const t = this.target;
    if (!t || this.done) return;
    this.done = true;
    const text = this.area.value;
    const height = Math.max(t.height, this.area.scrollHeight);
    this.target = null;
    this.area.hidden = true;
    if (commit) this.hooks.commit(t.id, text, height, t.isNew);
    else this.hooks.cancel(t.id, t.isNew);
  }

  dispose(): void {
    this.done = true;
    this.target = null;
    this.area.remove();
  }
}
