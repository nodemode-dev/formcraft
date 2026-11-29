import { el, q, setHidden, setText } from '../../dom';
import { t, tn } from '../../i18n';
import { icon } from '../../icons';
import type { BoardContext } from '../context';
import { Popover } from '../shell/popover';
import { eligible, useAsReference } from '../shell/reference';

export class SelectionBar {
  readonly root: HTMLElement;
  private readonly count: HTMLElement;
  private readonly useBtn: HTMLButtonElement;
  private readonly moveBtn: HTMLButtonElement;
  private readonly menu = new Popover({ className: 'fc-bg-move-pop' });
  private readonly sendMenu = new Popover({ className: 'fc-bg-move-pop' });
  private readonly sendBtn: HTMLButtonElement;
  private readonly palBtn: HTMLButtonElement;
  private shown = false;

  constructor(private readonly ctx: BoardContext) {
    this.root = el<HTMLElement>(
      `<div class="fc-bg-selbar" role="toolbar" aria-label="${t('Selection')}" hidden>` +
        `<span class="fc-bg-selbar-count"></span><span class="fc-bg-selbar-hint" data-en="Press 1 to 5 to rate, 0 to clear.">${t('Press 1 to 5 to rate, 0 to clear.')}</span>` +
        `<button class="fc-bg-btn" type="button" data-act="move" aria-haspopup="true" aria-expanded="false">${icon('folderMove', 14)}<span data-en="Move to">${t('Move to')}</span>${icon('chevronDown', 12)}</button>` +
        `<button class="fc-bg-btn" type="button" data-act="ref" hidden>${icon('bdUse', 14)}<span data-en="Use as reference">${t('Use as reference')}</span></button>` +
        `<button class="fc-bg-btn" type="button" data-act="send" aria-haspopup="true" aria-expanded="false" hidden>${icon('external', 14)}<span data-en="Send to">${t('Send to')}</span>${icon('chevronDown', 12)}</button>` +
        `<button class="fc-bg-btn" type="button" data-act="palette" hidden>${icon('bdSwatch', 14)}<span data-en="Extract palette">${t('Extract palette')}</span></button>` +
        `<button class="fc-bg-btn is-danger" type="button" data-act="delete">${icon('trash', 14)}<span data-en="Delete">${t('Delete')}</span></button>` +
        `<button class="fc-bg-btn is-icon" type="button" data-act="clear" data-en-title="Clear the selection" title="${t('Clear the selection')}" aria-label="${t('Clear the selection')}">${icon('close', 14)}</button></div>`,
    );
    this.count = q(this.root, '.fc-bg-selbar-count');
    this.useBtn = q<HTMLButtonElement>(this.root, '[data-act="ref"]');
    this.moveBtn = q<HTMLButtonElement>(this.root, '[data-act="move"]');
    this.sendBtn = q<HTMLButtonElement>(this.root, '[data-act="send"]');
    this.palBtn = q<HTMLButtonElement>(this.root, '[data-act="palette"]');
    this.sendMenu.panel.innerHTML = (['Canvas', 'Scene', 'Edit'] as const)
      .map((n) => `<button class="fc-bg-pop-row" type="button" data-send="board.send${n}">${icon(n.toLowerCase(), 14)}<span class="fc-bg-pop-label" data-en="${n}">${t(n)}</span></button>`)
      .join('');
    this.sendMenu.panel.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-send]');
      if (!b) return;
      this.sendMenu.close();
      void ctx.commands.run(b.dataset.send ?? '');
    });
    this.root.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-act]');
      if (!b) return;
      const s = ctx.store;
      switch (b.dataset.act) {
        case 'move':
          if (this.menu.isOpen) this.menu.close();
          else this.openMenu();
          break;
        case 'send':
          if (this.sendMenu.isOpen) this.sendMenu.close();
          else this.sendMenu.open(this.sendBtn);
          break;
        case 'palette':
          void ctx.commands.run('board.extractPalette');
          break;
        case 'ref':
          useAsReference(Array.from(s.selection, (id) => s.item(id)).filter((x): x is NonNullable<typeof x> => !!x));
          break;
        case 'delete':
          s.removeItems(Array.from(s.selection));
          break;
        case 'clear':
          s.clearSelection();
          break;
      }
    });
    this.menu.panel.addEventListener('click', (e) => {
      const b = (e.target as Element).closest<HTMLElement>('[data-to]');
      if (!b) return;
      const s = ctx.store;
      const to = b.dataset.to ?? '';
      const ids = Array.from(s.selection);
      this.menu.close();
      if (to === '+') {
        const sec = s.addSection(t('New section'));
        s.moveToSection(ids, sec.id);
      } else {
        s.moveToSection(ids, to === '' ? null : to);
      }
    });
    ctx.store.on('selection', () => this.sync());
    ctx.store.on('items', () => this.sync());
    ctx.store.on('reset', () => this.sync());
    ctx.store.on('view', () => this.sync());
  }

  private openMenu(): void {
    const s = this.ctx.store;
    const row = (to: string, label: string, glyph: string): string =>
      `<button class="fc-bg-pop-row" type="button" data-to="${to}">${icon(glyph, 14)}<span class="fc-bg-pop-label"></span></button>`;
    this.menu.panel.innerHTML = [
      row('', '', 'board'),
      ...s.sections.map((sec) => row(sec.id, '', 'folder')),
      row('+', '', 'folderPlus'),
    ].join('');
    const labels = [t('Ungrouped'), ...s.sections.map((x) => x.name), t('New section')];
    this.menu.panel.querySelectorAll<HTMLElement>('.fc-bg-pop-label').forEach((n, i) => setText(n, labels[i]));
    this.menu.open(this.moveBtn);
  }

  sync(): void {
    const s = this.ctx.store;
    const n = s.selection.size;
    const show = n > 0 && s.view === 'grid';
    if (show !== this.shown) {
      this.shown = show;
      setHidden(this.root, !show);
      if (!show) {
        this.menu.close();
        this.sendMenu.close();
      }
    }
    if (!show) return;
    setText(this.count, tn(n, '{n} selected', '{n} selected'));
    const items = Array.from(s.selection, (id) => s.item(id)).filter((x): x is NonNullable<typeof x> => !!x);
    setHidden(this.useBtn, eligible(items).length === 0);
    setHidden(this.sendBtn, !items.some((i) => !!i.asset));
    setHidden(this.palBtn, !items.some((i) => i.kind === 'image' && !!i.asset));
  }
}
