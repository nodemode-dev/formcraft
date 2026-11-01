import '../../styles/viewers.css';
import { delayedIndicator, el, escapeHtml, q, setAttr, setClass, setHidden, setHtml, setText, type Disposer } from '../dom';
import { relabel, t } from '../i18n';
import { icon } from '../icons';
import type { StageColors } from './stage';

export const COVER_BACKGROUND = 0x2a2a30;
export const COVER_SIZE = 512;

const FALLBACK: StageColors = { background: COVER_BACKGROUND, grid: 0x8a8a92, accent: 0x7a64f2 };

export interface ShellTool { id: string; icon: string; label: string; on?: boolean }

let probe: CanvasRenderingContext2D | null | undefined;

function parseColor(css: string, fallback: number): number {
  if (!css) return fallback;
  if (probe === undefined) probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!probe) return fallback;
  probe.fillStyle = '#010203';
  probe.fillStyle = css;
  if (probe.fillStyle === '#010203') return fallback;
  probe.clearRect(0, 0, 1, 1);
  probe.fillRect(0, 0, 1, 1);
  const d = probe.getImageData(0, 0, 1, 1).data;
  return (d[0] << 16) | (d[1] << 8) | d[2];
}

export function themeColors(node: HTMLElement): StageColors {
  if (!node.isConnected) return FALLBACK;
  const style = getComputedStyle(node);
  const pick = (name: string, fallback: number): number => parseColor(style.getPropertyValue(name).trim(), fallback);
  return {
    background: pick('--surface-0', FALLBACK.background),
    grid: pick('--text-muted', FALLBACK.grid),
    accent: pick('--accent-color', FALLBACK.accent),
  };
}

export class ViewerShell {
  readonly el: HTMLElement;
  readonly host: HTMLElement;

  private readonly bar: HTMLElement;
  private readonly clips: HTMLSelectElement;
  private readonly note: HTMLElement;
  private readonly glyph: HTMLElement;
  private readonly message: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly buttons = new Map<string, HTMLButtonElement>();
  private stopIndicator: Disposer | null = null;
  private waiting = '';

  constructor(tools: ShellTool[], onTool: (id: string) => void, onClip: (index: number) => void) {
    const buttons = tools
      .map(
        (tool) =>
          `<button class="cv-icon-btn fc-vw-tool" type="button" data-tool="${tool.id}" data-en-title="${escapeHtml(tool.label)}" title="${escapeHtml(t(tool.label))}" aria-label="${escapeHtml(t(tool.label))}" aria-pressed="false" hidden>${icon(tool.icon, 16)}</button>`,
      )
      .join('');
    this.el = el(
      `<div class="fc-vw" data-state="idle"><div class="fc-vw-host"></div>` +
        `<div class="fc-vw-bar" hidden><select class="cv-input fc-vw-clips" data-en-title="Animation" title="${escapeHtml(t('Animation'))}" aria-label="${escapeHtml(t('Animation'))}" hidden></select>${buttons}</div>` +
        `<div class="fc-vw-note" hidden><span class="fc-vw-glyph"></span><span class="fc-vw-msg"></span><span class="fc-vw-sub"></span></div></div>`,
    );
    this.host = q(this.el, '.fc-vw-host');
    this.bar = q(this.el, '.fc-vw-bar');
    this.clips = q<HTMLSelectElement>(this.el, '.fc-vw-clips');
    this.note = q(this.el, '.fc-vw-note');
    this.glyph = q(this.el, '.fc-vw-glyph');
    this.message = q(this.el, '.fc-vw-msg');
    this.sub = q(this.el, '.fc-vw-sub');
    for (const tool of tools) {
      const btn = q<HTMLButtonElement>(this.bar, `[data-tool="${tool.id}"]`);
      this.buttons.set(tool.id, btn);
      btn.addEventListener('click', () => onTool(tool.id));
    }
    this.clips.addEventListener('change', () => onClip(Number(this.clips.value)));
  }

  relabel(): void {
    relabel(this.el);
  }

  newCanvas(reuse: HTMLCanvasElement | null = null): HTMLCanvasElement {
    const canvas = reuse ?? document.createElement('canvas');
    canvas.className = 'fc-vw-canvas';
    this.host.replaceChildren(canvas);
    return canvas;
  }

  begin(text: string): void {
    this.endWait();
    setAttr(this.el, 'data-state', 'loading');
    this.waiting = text;
    setHidden(this.bar, true);
    setHidden(this.note, true);
    this.stopIndicator = delayedIndicator(
      () => this.paintNote('loading', 'loading', t(text), ''),
      () => undefined,
      240,
      0,
    );
  }

  progress(ratio: number): void {
    if (this.el.dataset.state !== 'loading' || this.note.hidden) return;
    setText(this.sub, `${Math.round(Math.min(1, Math.max(0, ratio)) * 100)}%`);
  }

  ready(): void {
    this.endWait();
    setAttr(this.el, 'data-state', 'ready');
    setHidden(this.note, true);
    setHidden(this.bar, false);
  }

  fail(message: string, detail = ''): void {
    this.endWait();
    setAttr(this.el, 'data-state', 'error');
    setHidden(this.bar, true);
    this.paintNote('cube', 'error', t(message), detail ? t(detail) : '');
  }

  private paintNote(glyph: string, kind: string, message: string, sub: string): void {
    setAttr(this.note, 'data-kind', kind);
    setHtml(this.glyph, icon(glyph, 40), glyph);
    setText(this.message, message);
    setText(this.sub, sub);
    setHidden(this.note, false);
  }

  private endWait(): void {
    this.stopIndicator?.();
    this.stopIndicator = null;
    this.waiting = '';
  }

  get wait(): string {
    return this.waiting;
  }

  show(id: string, on: boolean): void {
    const btn = this.buttons.get(id);
    if (btn) setHidden(btn, !on);
  }

  press(id: string, on: boolean): void {
    const btn = this.buttons.get(id);
    if (!btn) return;
    setAttr(btn, 'aria-pressed', on ? 'true' : 'false');
    setClass(btn, 'is-active', on);
  }

  setClips(items: Array<{ name: string; duration: number }>, selected: number): void {
    const rest = `<option value="-1" data-en="Rest pose">${escapeHtml(t('Rest pose'))}</option>`;
    const rows = items.map((c, i) => `<option value="${i}">${escapeHtml(c.duration > 0 ? `${c.name} · ${c.duration.toFixed(1)} s` : c.name)}</option>`);
    this.clips.innerHTML = rest + rows.join('');
    this.clips.value = String(selected);
    setHidden(this.clips, items.length === 0);
  }

  destroy(): void {
    this.endWait();
    this.host.replaceChildren();
  }
}
