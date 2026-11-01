import type { Media } from '../../../io/api';
import { el } from '../../dom';
import { t } from '../../i18n';
import { importMediaFiles } from '../../importer';
import { openLibraryPicker } from '../../library/library-modal';
import { toast } from '../../toasts';
import type { Pt } from './geom';
import type { CanvasView } from './view';

const ACCEPT = /^(image|video)\//;
const EXT = /\.(png|jpe?g|webp|gif|bmp|avif|heic|mp4|mov|webm|m4v|mkv)$/i;

export const isPlaceable = (f: File): boolean => ACCEPT.test(f.type) || (f.type === '' && EXT.test(f.name));

let picker: HTMLInputElement | null = null;

export async function placeFiles(view: CanvasView, files: File[], at?: Pt): Promise<number> {
  const usable = files.filter(isPlaceable);
  if (!usable.length) {
    if (files.length) toast(t('Only pictures and videos can be placed on the canvas.'), 'info', { key: 'bc-kind' });
    return 0;
  }
  const items = await importMediaFiles(usable);
  if (!view.alive) return 0;
  return view.addMedia(items, at);
}

export function placeMedia(view: CanvasView, items: readonly Media[], at?: Pt): number {
  if (!view.alive) return 0;
  const n = view.addMedia(items, at);
  if (n < items.length) toast(t('Only pictures and videos can be placed on the canvas.'), 'info', { key: 'bc-kind' });
  return n;
}

export function pickUpload(view: CanvasView): void {
  if (!picker) {
    picker = el<HTMLInputElement>('<input type="file" multiple accept="image/*,video/*" hidden tabindex="-1" aria-hidden="true">');
    document.body.appendChild(picker);
  }
  const input = picker;
  const use = (): void => {
    const files = Array.from(input.files ?? []);
    input.value = '';
    input.removeEventListener('change', use);
    if (files.length) void placeFiles(view, files);
  };
  input.addEventListener('change', use);
  input.click();
}

export async function pickLibrary(view: CanvasView): Promise<void> {
  const items = await openLibraryPicker({ kinds: ['image', 'video'], max: 24, title: t('Add to the canvas') });
  if (items.length) placeMedia(view, items);
}

export function pastedImages(e: ClipboardEvent): File[] {
  const out: File[] = [];
  for (const f of Array.from(e.clipboardData?.files ?? [])) if (f.type.startsWith('image/')) out.push(f);
  if (out.length) return out;
  for (const it of Array.from(e.clipboardData?.items ?? [])) {
    if (it.kind !== 'file' || !it.type.startsWith('image/')) continue;
    const f = it.getAsFile();
    if (f) out.push(f);
  }
  return out;
}
