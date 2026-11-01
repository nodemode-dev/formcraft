import '../../styles/viewers.css';
import { mediaFileUrl, type Media } from '../../io/api';
import { el } from '../dom';
import { modelFormat, splatFormat } from './kinds';
import type { ModelViewer } from './model-viewer';
import type { SplatViewer } from './splat-viewer';

type Live = ModelViewer | SplatViewer;

export class ThreeView {
  readonly el: HTMLElement;

  private readonly mode: 'model' | 'splat';
  private viewer: Live | null = null;
  private current = '';
  private ticket = 0;

  constructor(mode: 'model' | 'splat') {
    this.mode = mode;
    this.el = el('<div class="fc-lb-three" hidden></div>');
  }

  show(m: Media): void {
    if (this.viewer && this.current === m.id) return;
    const ticket = ++this.ticket;
    this.current = m.id;
    void this.start(m, ticket);
  }

  private async make(): Promise<Live> {
    if (this.mode === 'model') {
      const mod = await import('./model-viewer');
      return new mod.ModelViewer();
    }
    const mod = await import('./splat-viewer');
    return new mod.SplatViewer();
  }

  private async start(m: Media, ticket: number): Promise<void> {
    try {
      let viewer = this.viewer;
      if (!viewer) {
        const fresh = await this.make();
        if (ticket !== this.ticket) {
          fresh.dispose();
          return;
        }
        viewer = fresh;
        this.viewer = fresh;
        this.el.replaceChildren(fresh.el);
      }
      const url = mediaFileUrl(m.id);
      if (this.mode === 'model') await (viewer as ModelViewer).load(url, modelFormat(m) ?? 'glb');
      else await (viewer as SplatViewer).load(url, splatFormat(m), m.name);
    } catch {
      if (ticket === this.ticket) this.current = '';
    }
  }

  stop(): void {
    this.ticket++;
    this.current = '';
    const viewer = this.viewer;
    this.viewer = null;
    if (viewer) {
      viewer.dispose();
      this.el.replaceChildren();
    }
  }
}
