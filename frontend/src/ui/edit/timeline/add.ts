import { commands } from '../../../engine/commands';
import { t } from '../../i18n';
import { importMediaFiles } from '../../importer';
import { openLibraryPicker } from '../../library/library-modal';
import type { Core } from './core';
import { openList, type ListItem } from './menu';

let input: HTMLInputElement | null = null;
let target: Core | null = null;

function picker(): HTMLInputElement {
  if (input) return input;
  const n = document.createElement('input');
  n.type = 'file';
  n.multiple = true;
  n.hidden = true;
  n.tabIndex = -1;
  n.accept = 'video/*,image/*,audio/*';
  n.setAttribute('aria-hidden', 'true');
  n.addEventListener('change', () => {
    const files = Array.from(n.files ?? []);
    n.value = '';
    const core = target;
    if (!files.length || !core) return;
    void importMediaFiles(files).then((items) => {
      if (items.length) void core.ctx.addMedia(items.map((m) => m.id), core.playhead());
    });
  });
  document.body.appendChild(n);
  input = n;
  return n;
}

export function pickFiles(core: Core): void {
  target = core;
  picker().click();
}

export function pickFromLibrary(core: Core): void {
  void openLibraryPicker({ kinds: ['video', 'image', 'audio'], max: 50, title: t('Add to the edit') }).then((items) => {
    if (items.length) void core.ctx.addMedia(items.map((m) => m.id), core.playhead());
  });
}

export function openAddMenu(core: Core, anchor: HTMLElement): void {
  const r = anchor.getBoundingClientRect();
  const items: ListItem[] = [
    { label: t('From your files...'), run: () => pickFiles(core) },
    { label: t('From library...'), run: () => pickFromLibrary(core) },
  ];
  if (commands.get('library.starter')) items.push({ label: t('From starter library...'), run: () => undefined, attrs: { 'data-starter-open': '', 'data-starter-to': 'edit' } });
  openList(items, r.left, r.bottom + 4);
}
