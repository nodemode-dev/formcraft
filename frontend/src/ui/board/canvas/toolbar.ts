import { commands } from '../../../engine/commands';
import { shortcuts } from '../../../engine/shortcuts';
import { el, q, setAttr, setDisabled, setHidden, setText, setTitle } from '../../dom';
import { icon } from '../../icons';
import { t } from '../../i18n';
import { PopupMenu } from '../../menu';
import { CMD } from './keys';
import type { CanvasView } from './view';

interface Spec { cmd: string; icon: string; label: string; toggle?: 'tool' | 'snap' }

const GROUPS: readonly (readonly Spec[])[] = [
  [{ cmd: CMD.select, icon: 'bcSelect', label: 'Select', toggle: 'tool' }, { cmd: CMD.lasso, icon: 'bcLasso', label: 'Lasso', toggle: 'tool' }, { cmd: CMD.text, icon: 'bcText', label: 'Text note', toggle: 'tool' }],
  [{ cmd: CMD.group, icon: 'bcGroup', label: 'Group' }, { cmd: CMD.ungroup, icon: 'bcUngroup', label: 'Ungroup' }],
  [{ cmd: CMD.fitGrid, icon: 'bcGrid', label: 'Snap items to the grid' }, { cmd: CMD.pack, icon: 'bcPack', label: 'Pack as a collage' }, { cmd: CMD.autoGroup, icon: 'bcCluster', label: 'Group nearby items' }],
  [{ cmd: CMD.snapping, icon: 'bcMagnet', label: 'Snapping', toggle: 'snap' }],
  [{ cmd: CMD.undo, icon: 'undo', label: 'Undo' }, { cmd: CMD.redo, icon: 'redo', label: 'Redo' }],
  [{ cmd: CMD.remove, icon: 'trash', label: 'Delete' }],
];

const button = (s: Spec): string =>
  `<button class="fc-bc-btn" type="button" data-cmd="${s.cmd}" data-en-title="${s.label}" aria-label="${t(s.label)}"${s.toggle ? ' aria-pressed="false"' : ''}>${icon(s.icon, 16)}</button>`;

export interface Toolbar { refresh(): void; dispose(): void }

export function mountToolbar(root: HTMLElement, view: CanvasView, onHint: () => void): Toolbar {
  const bar = el<HTMLElement>(
    `<div class="fc-bc-bar" role="toolbar" aria-label="${t('Canvas tools')}">` +
      `<button class="fc-bc-btn" type="button" data-add aria-haspopup="menu" aria-expanded="false" data-en-title="Add to the canvas" aria-label="${t('Add to the canvas')}">${icon('plus', 16)}</button>` +
      GROUPS.map((g) => `<span class="fc-bc-sep" aria-hidden="true"></span>${g.map(button).join('')}`).join('') +
      `<span class="fc-bc-sep" aria-hidden="true"></span><button class="fc-bc-btn" type="button" data-arrange aria-haspopup="menu" aria-expanded="false" data-en-title="Align and arrange" title="${t('Align and arrange')}" aria-label="${t('Align and arrange')}">${icon('bcAlign', 16)}</button>` +
      `<span class="fc-bc-sep" aria-hidden="true"></span><button class="fc-bc-btn" type="button" data-out aria-haspopup="menu" aria-expanded="false" data-en-title="Export and send" title="${t('Export and send')}" aria-label="${t('Export and send')}">${icon('download', 16)}</button>` +
      '</div>',
  );
  const zoom = el<HTMLElement>(
    `<div class="fc-bc-zoom"><button class="fc-bc-btn" type="button" data-cmd="${CMD.fit}" data-en-title="Fit everything" aria-label="${t('Fit everything')}">${icon('fit', 16)}</button>` +
      `<button class="fc-bc-pct" type="button" data-cmd="${CMD.reset}" data-en-title="Reset zoom and pan" aria-label="${t('Reset zoom and pan')}">100%</button></div>`,
  );
  const hint = el<HTMLButtonElement>(`<button class="fc-bc-hint" type="button" hidden>${icon('fit', 14)}<span>${t('Items are out of view. Recenter')}</span></button>`);
  root.append(bar, zoom, hint);

  const menu = new PopupMenu(null, true);
  menu.setItems([CMD.upload, CMD.library]);
  const add = q<HTMLButtonElement>(bar, '[data-add]');
  menu.onClose = () => setAttr(add, 'aria-expanded', 'false');
  add.addEventListener('click', () => {
    if (menu.isOpen) {
      menu.close();
      return;
    }
    const r = add.getBoundingClientRect();
    menu.openAt(r.left, r.bottom + 6);
    setAttr(add, 'aria-expanded', 'true');
  });
  const outMenu = new PopupMenu(null, true);
  outMenu.setItems([CMD.exportBoard, CMD.exportBoard2x, CMD.exportSelection, 'board.makePrompt', '-', 'board.extractPalette', 'board.sendCanvas', 'board.sendScene', 'board.sendEdit', '-', 'board.exportMedia']);
  const out = q<HTMLButtonElement>(bar, '[data-out]');
  outMenu.onClose = () => setAttr(out, 'aria-expanded', 'false');
  out.addEventListener('click', () => {
    if (outMenu.isOpen) {
      outMenu.close();
      return;
    }
    const r = out.getBoundingClientRect();
    outMenu.openAt(r.left, r.bottom + 6);
    setAttr(out, 'aria-expanded', 'true');
  });
  const arrMenu = new PopupMenu(null, true);
  arrMenu.setItems([
    CMD.alignLeft, CMD.alignCentre, CMD.alignRight, '-', CMD.alignTop, CMD.alignMiddle, CMD.alignBottom, '-',
    CMD.distributeH, CMD.distributeV, '-', CMD.duplicate, CMD.connect, '-', CMD.lock, CMD.unlockAll,
  ]);
  const arr = q<HTMLButtonElement>(bar, '[data-arrange]');
  arrMenu.onClose = () => setAttr(arr, 'aria-expanded', 'false');
  arr.addEventListener('click', () => {
    if (arrMenu.isOpen) {
      arrMenu.close();
      return;
    }
    const r = arr.getBoundingClientRect();
    arrMenu.openAt(r.left, r.bottom + 6);
    setAttr(arr, 'aria-expanded', 'true');
  });
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape' && (menu.isOpen || outMenu.isOpen || arrMenu.isOpen)) {
      e.stopPropagation();
      menu.close();
      outMenu.close();
      arrMenu.close();
    }
  };
  window.addEventListener('keydown', onKey, true);
  const click = (e: Event): void => {
    const b = (e.target as Element).closest<HTMLButtonElement>('[data-cmd]');
    if (!b || b.disabled) return;
    void commands.run(b.dataset.cmd ?? '');
  };
  bar.addEventListener('click', click);
  zoom.addEventListener('click', click);
  hint.addEventListener('click', onHint);

  const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-cmd]'));
  const pct = q(zoom, '.fc-bc-pct');
  const refresh = (): void => {
    for (const b of buttons) {
      const id = b.dataset.cmd ?? '';
      const cmd = commands.get(id);
      const on = !!cmd && commands.enabled(cmd);
      setDisabled(b, !on);
      const spec = GROUPS.flat().find((s) => s.cmd === id);
      const base = t(spec?.label ?? b.dataset.enTitle ?? '');
      const keys = shortcuts.label(id);
      setTitle(b, keys ? `${base} (${keys})` : base);
      if (spec?.toggle === 'tool') setAttr(b, 'aria-pressed', String((id === CMD.select && view.tool === 'select') || (id === CMD.lasso && view.tool === 'lasso') || (id === CMD.text && view.tool === 'text')));
      else if (spec?.toggle === 'snap') setAttr(b, 'aria-pressed', String(view.port.snapping()));
      b.classList.toggle('is-on', b.getAttribute('aria-pressed') === 'true');
    }
    setText(pct, `${Math.round(view.vp.zoom * 100)}%`);
    menu.refresh();
    outMenu.refresh();
    arrMenu.refresh();
  };
  const offCommands = commands.on('change', refresh);
  const offKeys = shortcuts.on('change', refresh);
  refresh();
  return {
    refresh,
    dispose: () => {
      offCommands();
      offKeys();
      window.removeEventListener('keydown', onKey, true);
      menu.close();
      menu.panel.remove();
      outMenu.close();
      outMenu.panel.remove();
      arrMenu.close();
      arrMenu.panel.remove();
      bar.remove();
      zoom.remove();
      hint.remove();
    },
  };
}

export function setHint(root: HTMLElement, shown: boolean): void {
  setHidden(q(root, '.fc-bc-hint'), !shown);
}
