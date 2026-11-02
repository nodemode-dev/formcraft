import '../../../styles/edit-preview.css';
import type { EditStore } from '../../../engine/edit/store';
import { el } from '../../dom';
import type { PreviewApi, Transport } from '../context';
import { createMediaResolver } from './media';
import { Overlay } from './overlay';
import { Stage } from './stage';
import { Toolbar } from './toolbar';
import { PlayTransport } from './transport';

export { createMediaResolver } from './media';
export type { MediaOptions, PreviewMedia } from './media';

const RELEASE_MS = 1500;

function usedMedia(store: EditStore): Set<string> {
  const used = new Set<string>();
  for (const scene of store.doc.scenes)
    for (const track of scene.tracks)
      for (const e of track.elements) if (e.kind === 'video' || e.kind === 'image' || e.kind === 'audio') used.add(e.media.$media);
  return used;
}

export function mountPreview(
  slot: HTMLElement,
  store: EditStore,
): { transport: Transport; preview: PreviewApi; dispose: () => void } {
  const root = el('<div class="fc-pv"></div>');
  slot.append(root);
  const main = root;

  let stage: Stage | null = null;
  const media = createMediaResolver({ fps: () => store.doc.fps, onFrame: () => stage?.request() });
  const transport = new PlayTransport(store, media);
  stage = new Stage(main, store, transport, media);
  const overlay = new Overlay(stage.root, store, stage, transport);

  const preview: PreviewApi = {
    invalidate: () => stage?.request(),
    snapshotPng: async () => (store.duration() <= 0 || !stage ? null : stage.snapshot()),
    onRender: (fn) => (stage ? stage.onRender(fn) : () => undefined),
  };

  const bar = new Toolbar(main, root, store, transport, stage, overlay, preview);

  let timer = 0;
  const offChange = store.on('change', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      const used = usedMedia(store);
      media.release(used);
      transport.forgetAudio(used);
    }, RELEASE_MS);
  });

  const dispose = (): void => {
    window.clearTimeout(timer);
    offChange();
    bar.dispose();
    overlay.dispose();
    stage?.dispose();
    transport.dispose();
    media.dispose();
    root.remove();
  };

  return { transport, preview, dispose };
}
