import { el, setText } from '../../dom';
import { t } from '../../i18n';

const WINDOW_MS = 500;

interface MemoryInfo { usedJSHeapSize: number }

export class Stats {
  readonly root: HTMLElement;

  private readonly fps: HTMLElement;
  private readonly ms: HTMLElement;
  private readonly mb: HTMLElement;
  private shown = false;
  private since = 0;
  private frames = 0;
  private total = 0;

  constructor(parent: HTMLElement) {
    this.root = el(
      '<div class="fc-sc-stats" hidden aria-hidden="true"><span class="fc-sc-stat" data-k="fps">0</span><span class="fc-sc-stat" data-k="ms">0</span><span class="fc-sc-stat" data-k="mb">0</span></div>',
    );
    this.fps = this.root.querySelector('[data-k="fps"]') as HTMLElement;
    this.ms = this.root.querySelector('[data-k="ms"]') as HTMLElement;
    this.mb = this.root.querySelector('[data-k="mb"]') as HTMLElement;
    parent.append(this.root);
  }

  get on(): boolean {
    return this.shown;
  }

  set(on: boolean): void {
    if (on === this.shown) return;
    this.shown = on;
    this.root.hidden = !on;
    this.since = 0;
    this.frames = 0;
    this.total = 0;
  }

  sample(now: number, frameMs: number): void {
    if (!this.shown) return;
    if (this.since === 0) this.since = now;
    this.frames++;
    this.total += frameMs;
    const span = now - this.since;
    if (span < WINDOW_MS) return;
    const memory = (performance as unknown as { memory?: MemoryInfo }).memory;
    setText(this.fps, `${Math.round((this.frames * 1000) / span)} ${t('FPS')}`);
    setText(this.ms, `${(this.total / this.frames).toFixed(1)} ${t('ms')}`);
    setText(this.mb, memory ? `${Math.round(memory.usedJSHeapSize / 1048576)} ${t('MB')}` : `-- ${t('MB')}`);
    this.since = now;
    this.frames = 0;
    this.total = 0;
  }

  dispose(): void {
    this.root.remove();
  }
}
