import { NOTE_COLOUR } from '../../../engine/board/types';
import type { Media } from '../../../io/api';
import { el } from '../../dom';
import { t, tn } from '../../i18n';
import { importMediaFiles } from '../../importer';
import { openLibraryPicker } from '../../library/library-modal';
import type { BoardContext } from '../context';
import { hostOf, itemFromMedia, parseWebUrl } from '../shell/media';

const FILE_EXT = /\.(png|jpe?g|webp|gif|bmp|avif|tiff?|mp4|mov|webm|m4v|mkv)$/i;

export const isBoardFile = (f: File): boolean => f.type.startsWith('image/') || f.type.startsWith('video/') || (f.type === '' && FILE_EXT.test(f.name));

export interface AddHooks {
  reveal(id: string): void;
  edit(id: string): void;
}

export class Adder {
  private picker: HTMLInputElement | null = null;

  constructor(
    private readonly ctx: BoardContext,
    private readonly hooks: AddHooks,
  ) {}

  private get store() {
    return this.ctx.store;
  }

  chooseFiles(): void {
    if (!this.picker) {
      const input = el<HTMLInputElement>('<input type="file" accept="image/*,video/*" multiple hidden tabindex="-1" aria-hidden="true">');
      input.addEventListener('change', () => {
        const files = Array.from(input.files ?? []);
        input.value = '';
        if (files.length) void this.addFiles(files);
      });
      this.ctx.host.appendChild(input);
      this.picker = input;
    }
    this.picker.click();
  }

  async addFiles(files: readonly File[]): Promise<number> {
    const usable = files.filter(isBoardFile);
    if (usable.length < files.length) this.ctx.toast(t('Only pictures and clips can be added to a board.'), 'info', { key: 'board-files-skipped' });
    if (!usable.length) return 0;
    const imported = await importMediaFiles(usable);
    return this.addMedia(imported);
  }

  addMedia(media: readonly Media[], section: string | null = null): number {
    const list = media.map((m) => itemFromMedia(m, section)).filter((x): x is NonNullable<typeof x> => x !== null);
    if (!list.length) return 0;
    const made = this.store.addItems(list);
    this.store.select(made.map((m) => m.id));
    this.hooks.reveal(made[0].id);
    return made.length;
  }

  async fromLibrary(): Promise<number> {
    const picked = await openLibraryPicker({ kinds: ['image', 'video'], max: 60, title: t('Add to the board') });
    if (!picked.length) return 0;
    return this.addMedia(picked);
  }

  addNote(): void {
    const made = this.store.addItem({ kind: 'note', text: '' });
    this.store.select([made.id]);
    this.hooks.reveal(made.id);
    this.hooks.edit(made.id);
  }

  addColour(hex: string = NOTE_COLOUR): void {
    const made = this.store.addItem({ kind: 'colour', colour: hex });
    this.store.select([made.id]);
    this.hooks.reveal(made.id);
  }

  addLink(url: string): boolean {
    const u = parseWebUrl(url);
    if (!u) return false;
    const made = this.store.addItem({ kind: 'link', url: u.href, title: hostOf(u.href) });
    this.store.select([made.id]);
    this.hooks.reveal(made.id);
    this.ctx.toast(t('Added a link card.'), 'success', { key: 'board-link-added' });
    return true;
  }

  async paste(data: DataTransfer | null): Promise<boolean> {
    if (!data) return false;
    const files = Array.from(data.files ?? []).filter((f) => f.type.startsWith('image/'));
    if (files.length) {
      const named = files.map((f, i) => (f.name && f.name !== 'image.png' ? f : new File([f], `pasted-${Date.now()}-${i}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type })));
      const n = await this.addFiles(named);
      if (n) this.ctx.toast(tn(n, 'Pasted {n} picture.', 'Pasted {n} pictures.'), 'success', { key: 'board-pasted' });
      return n > 0;
    }
    const text = data.getData('text/plain');
    return text ? this.addLink(text) : false;
  }
}
