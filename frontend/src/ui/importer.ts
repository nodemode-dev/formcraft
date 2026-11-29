import { commands } from '../engine/commands';
import { Emitter } from '../engine/emitter';
import { ApiError, importMediaFiles as uploadFiles, type Media } from '../io/api';
import { delayedIndicator, el } from './dom';
import { t, tn } from './i18n';
import { toast } from './toasts';
import { screenFiles } from './drop-check';

const BUSY_KEY = 'import-busy';

const emitter = new Emitter<{ imported: [items: Media[]]; busy: [running: number] }>();

let running = 0;
let stopBusy: (() => void) | null = null;
let dismissBusy: (() => void) | null = null;
let picker: HTMLInputElement | null = null;

export const onMediaImported = (fn: (items: Media[]) => void): (() => void) => emitter.on('imported', fn);
export const onImportBusy = (fn: (running: number) => void): (() => void) => emitter.on('busy', fn);
export const importsRunning = (): number => running;

function beginBusy(): void {
  running++;
  emitter.emit('busy', running);
  if (running > 1) return;
  stopBusy = delayedIndicator(
    () => {
      dismissBusy = toast(t('Adding to the library...'), 'info', { key: BUSY_KEY, ms: 0 });
    },
    () => {
      dismissBusy?.();
      dismissBusy = null;
    },
  );
}

function endBusy(): void {
  running = Math.max(0, running - 1);
  emitter.emit('busy', running);
  if (running > 0) return;
  stopBusy?.();
  stopBusy = null;
}

export async function importMediaFiles(files: File[]): Promise<Media[]> {
  const list = screenFiles(Array.from(files));
  if (!list.length) return [];
  beginBusy();
  try {
    const res = await uploadFiles(list);
    const items = res.items;
    if (items.length) emitter.emit('imported', items);
    if (items.length >= list.length) {
      toast(tn(items.length, 'Added {n} file to the library.', 'Added {n} files to the library.'), 'success', { key: 'import-done' });
    } else if (items.length) {
      toast(t('Added {n} of {total} files. The rest could not be read.').replace('{n}', String(items.length)).replace('{total}', String(list.length)), 'warning', { key: 'import-partial' });
    }
    return items;
  } catch (err) {
    const message = err instanceof ApiError ? err.message : t('The files could not be added.');
    toast(message, 'error', { key: `import-error:${message}` });
    return [];
  } finally {
    endBusy();
  }
}

function filePicker(): HTMLInputElement {
  if (picker) return picker;
  const input = el<HTMLInputElement>('<input type="file" multiple hidden tabindex="-1" aria-hidden="true">');
  input.addEventListener('change', () => {
    const files = Array.from(input.files ?? []);
    input.value = '';
    if (files.length) void importMediaFiles(files);
  });
  document.body.appendChild(input);
  picker = input;
  return input;
}

export function pickAndImport(): void {
  filePicker().click();
}

export function registerImportCommand(): void {
  if (commands.get('import')) return;
  commands.register({ id: 'import', label: 'Import...', group: 'File', run: pickAndImport });
}

registerImportCommand();
