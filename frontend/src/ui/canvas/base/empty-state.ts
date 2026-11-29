import { importMediaFiles } from '../../../io/api';
import { el, q, setDisabled, setHidden } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import { openLibraryPicker } from '../../library/library-modal';
import type { CanvasContext } from '../context';
import { setBaseMedia, setBlankBase } from './base-image';
import { askBlankSize } from './blank-dialog';
import { reason } from './util';

const SHELL =
  `<div class="fc-cg-empty" hidden><div class="fc-cg-empty-card" role="group" aria-labelledby="fc-cg-empty-title">` +
  `<span class="fc-cg-empty-mark">${icon('canvas', 28)}</span>` +
  `<h2 class="fc-cg-empty-title" id="fc-cg-empty-title" data-en="Edit an image">${t('Edit an image')}</h2>` +
  `<p class="fc-cg-empty-lead" data-en="Start from a picture or an empty page. You can paint, add layers and generate on top of it.">${t('Start from a picture or an empty page. You can paint, add layers and generate on top of it.')}</p>` +
  `<div class="fc-cg-empty-acts">` +
  `<button class="cv-btn fc-cg-act is-primary" type="button" data-act="files">${icon('upload', 16)}<span data-en="Select images">${t('Select images')}</span></button>` +
  `<button class="cv-btn fc-cg-act" type="button" data-act="library">${icon('library', 16)}<span data-en="Pick from library">${t('Pick from library')}</span></button>` +
  `<button class="cv-btn fc-cg-act" type="button" data-act="blank">${icon('plus', 16)}<span data-en="Blank canvas">${t('Blank canvas')}</span></button>` +
  `</div><button class="fc-cg-open" type="button" data-act="open" data-en="Open a saved canvas">${t('Open a saved canvas')}</button>` +
  `<button class="fc-demo-link" type="button" data-demo-for="canvas" data-en="Open the demo">${t('Open the demo')}</button>` +
  `<button class="fc-demo-link" type="button" data-tour-for="canvas" data-en="Take the tour">${t('Take the tour')}</button>` +
  `<input class="fc-cg-file" type="file" accept="image/*" multiple hidden tabindex="-1"></div></div>`;

export function mountEmptyState(ctx: CanvasContext): { el: HTMLElement; pickFiles(): void } {
  const root = el(SHELL);
  const input = q<HTMLInputElement>(root, '.fc-cg-file');
  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('.fc-cg-act'));
  let busy = false;
  ctx.slots.overlay.append(root);

  const paint = (): void => {
    setHidden(root, ctx.store.base !== null);
    for (const b of buttons) setDisabled(b, busy);
  };
  const guard = async (work: () => Promise<void>): Promise<void> => {
    if (busy) return;
    busy = true;
    paint();
    try {
      await work();
    } finally {
      busy = false;
      paint();
    }
  };

  const fromFiles = (files: File[]): Promise<void> =>
    guard(async () => {
      const images = files.filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp|avif)$/i.test(f.name));
      if (!images.length) {
        ctx.toast(t('Choose a picture file.'), 'warning', { key: 'canvas-pick-none' });
        return;
      }
      const [first, ...rest] = images;
      try {
        const res = await importMediaFiles([first]);
        const item = res.items[0];
        if (!item) throw new Error(t('Upload failed. Please try again.'));
        if (!(await setBaseMedia(ctx, item.id))) return;
        ctx.toast(t('Image uploaded.'), 'success', { key: 'canvas-uploaded' });
      } catch (err) {
        ctx.toast(reason(err, t('Upload failed. Please try again.')), 'error', { key: 'canvas-upload-failed' });
        return;
      }
      if (rest.length) {
        void importMediaFiles(rest).then(
          () => ctx.toast(t('The other pictures were added to your library.'), 'info', { key: 'canvas-upload-rest' }),
          () => ctx.toast(t('The other pictures could not be added to your library.'), 'warning', { key: 'canvas-upload-rest' }),
        );
      }
    });

  input.addEventListener('change', () => {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (files.length) void fromFiles(files);
  });

  q(root, '[data-act="files"]').addEventListener('click', () => input.click());
  q(root, '[data-act="library"]').addEventListener('click', () =>
    void guard(async () => {
      const picked = await openLibraryPicker({ kinds: ['image'], max: 1, title: t('Pick a base image') });
      const item = picked[0];
      if (!item) {
        ctx.toast(t('No image selected.'), 'info', { key: 'canvas-pick-none' });
        return;
      }
      await setBaseMedia(ctx, item.id);
    }),
  );
  q(root, '[data-act="open"]').addEventListener('click', () => void ctx.commands.run('canvas.open'));
  q(root, '[data-act="blank"]').addEventListener('click', () =>
    void guard(async () => {
      const size = await askBlankSize();
      if (size) setBlankBase(ctx, size[0], size[1]);
    }),
  );

  ctx.store.on('base', paint);
  ctx.store.on('reset', paint);
  onLanguage(() => relabel(root));
  paint();
  return { el: root, pickFiles: () => input.click() };
}
