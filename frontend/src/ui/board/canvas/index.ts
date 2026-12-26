import '../../../styles/board-canvas.css';
import { el, q } from '../../dom';
import { t } from '../../i18n';
import { panToField } from '../../typing';
import { registerCanvasDrop } from '../bridge';
import type { BoardContext } from '../context';
import { pastedImages, placeFiles, placeMedia } from './add';
import './icons';
import { isLive, registerCanvasCommands, setActive } from './keys';
import { portFromStore, type CanvasPort } from './port';
import { PointerInput } from './pointer';
import { mountToolbar, setHint } from './toolbar';
import { CanvasView } from './view';

const mounted = new WeakMap<HTMLElement, () => void>();

function typing(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true;
  return target instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file', 'image'].includes(target.type);
}

export interface MountedCanvas { view: CanvasView; dispose(): void }

export function mountBoardCanvasWith(port: CanvasPort, store: BoardContext['store'], host: HTMLElement): MountedCanvas {
  mounted.get(host)?.();
  registerCanvasCommands();
  const root = el<HTMLElement>(
    `<div class="fc-bc" data-tool="select"><canvas class="fc-bc-canvas" tabindex="0" role="application" aria-label="${t('Board canvas')}"></canvas><div class="fc-bc-layer"></div></div>`,
  );
  if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
  host.appendChild(root);
  const canvas = q<HTMLCanvasElement>(root, '.fc-bc-canvas');
  const layer = q(root, '.fc-bc-layer');
  const view = new CanvasView(port, canvas, layer, (shown) => setHint(root, shown));
  const active = { view, host, store };
  const live = (): boolean => isLive(active);
  const input = new PointerInput(view, canvas, live);
  const bar = mountToolbar(root, view, () => view.fit());

  const offs: Array<() => void> = [panToField(view.editor.element, root, (dy) => view.panBy(0, dy))];
  offs.push(port.on('nodes', () => view.nodesChanged()));
  offs.push(port.on('history', () => bar.refresh()));
  offs.push(port.on('selection', () => {
    view.invalidate();
    bar.refresh();
  }));
  offs.push(port.on('view', () => {
    view.adoptViewport();
    bar.refresh();
  }));
  offs.push(port.on('reset', () => {
    view.editor.finish(false);
    view.draft = null;
    view.adoptViewport();
    view.nodesChanged();
    bar.refresh();
  }));
  offs.push(view.events.on('change', () => bar.refresh()));

  const ro = new ResizeObserver(() => view.resize(Math.max(1, root.clientWidth), Math.max(1, root.clientHeight)));
  ro.observe(root);
  view.resize(Math.max(1, root.clientWidth), Math.max(1, root.clientHeight));

  const theme = new MutationObserver(() => view.repaintTheme());
  theme.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'data-theme'] });

  const onPaste = (e: ClipboardEvent): void => {
    if (!live() || typing(e.target)) return;
    const files = pastedImages(e);
    if (!files.length) return;
    e.preventDefault();
    void placeFiles(view, files);
  };
  window.addEventListener('paste', onPaste);

  const inside = (x: number, y: number): boolean => {
    if (!live()) return false;
    const r = canvas.getBoundingClientRect();
    return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  };
  registerCanvasDrop({
    files: async (files, x, y) => {
      if (!inside(x, y)) return false;
      await placeFiles(view, files, view.toWorld(x, y));
      return true;
    },
    media: (items, x, y) => {
      if (!inside(x, y)) return false;
      placeMedia(view, items, view.toWorld(x, y));
      return true;
    },
  });
  setActive(active);
  view.invalidate();

  let gone = false;
  const dispose = (): void => {
    if (gone) return;
    gone = true;
    mounted.delete(host);
    setActive(null);
    registerCanvasDrop(null);
    window.removeEventListener('paste', onPaste);
    for (const off of offs) off();
    ro.disconnect();
    theme.disconnect();
    input.dispose();
    bar.dispose();
    view.dispose();
    root.remove();
  };
  mounted.set(host, dispose);
  return { view, dispose };
}

export function mountBoardCanvas(ctx: BoardContext, host: HTMLElement): () => void {
  return mountBoardCanvasWith(portFromStore(ctx.store), ctx.store, host).dispose;
}
