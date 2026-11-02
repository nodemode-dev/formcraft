import { shortcuts } from '../../../engine/shortcuts';
import { el as html, setText } from '../../dom';
import { t } from '../../i18n';
import { selectedElements, splitTargets, type Actions } from './actions';
import type { Core } from './core';
import { isMedia } from './model';

interface Item {
  label: string;
  hint?: string;
  run: () => void;
  off?: boolean;
  danger?: boolean;
}

let panel: HTMLElement | null = null;

export function closeMenu(): void {
  panel?.remove();
  panel = null;
}

function build(core: Core, actions: Actions, clipId: string): (Item | '-')[] {
  const sel = selectedElements(core);
  const one = sel.find((e) => e.id === clipId) ?? sel[0];
  const key = (id: string): string => (shortcuts.has(id) ? shortcuts.label(id) : '');
  const items: (Item | '-')[] = [
    { label: t('Split'), hint: key('edit.split'), off: !splitTargets(core).length, run: () => actions.split('both') },
    { label: t('Delete'), hint: key('edit.delete'), run: () => actions.remove(), danger: true },
    { label: t('Duplicate'), hint: key('edit.duplicate'), run: () => actions.duplicate() },
    '-',
  ];
  if (sel.some((e) => e.kind === 'video' && e.hasAudio && !e.audioExtracted)) items.push({ label: t('Extract audio'), hint: key('edit.extractAudio'), run: () => actions.extract() });
  if (sel.some((e) => e.kind === 'video' && e.audioExtracted)) items.push({ label: t('Recover audio'), hint: key('edit.recoverAudio'), run: () => actions.recover() });
  const allMuted = sel.length > 0 && sel.every((e) => e.muted);
  const allHidden = sel.length > 0 && sel.every((e) => e.hidden);
  items.push({ label: allMuted ? t('Unmute') : t('Mute'), hint: key('edit.mute'), run: () => actions.mute() });
  items.push({ label: allHidden ? t('Show') : t('Hide'), hint: key('edit.hide'), run: () => actions.hide() });
  if (one && isMedia(one)) {
    items.push('-');
    items.push({ label: t('Speed'), run: () => core.openSpeed(one.id, { x: lastX, y: lastY }) });
  }
  if (sel.some((e) => 'media' in e)) {
    items.push('-');
    items.push({ label: t('Show in library'), run: () => actions.reveal() });
  }
  return items;
}

let lastX = 0;
let lastY = 0;

export function openMenu(core: Core, actions: Actions, clipId: string, x: number, y: number): void {
  closeMenu();
  lastX = x;
  lastY = y;
  const list = build(core, actions, clipId);
  const node = html<HTMLElement>('<div class="cv-menu fc-etl-menu" role="menu" tabindex="-1"></div>');
  for (const it of list) {
    if (it === '-') {
      node.appendChild(html('<div class="cv-menu-sep" role="separator"></div>'));
      continue;
    }
    const b = html<HTMLButtonElement>('<button class="cv-menu-item" role="menuitem" type="button"><span class="cv-menu-check"></span><span class="cv-menu-label"></span><span class="cv-menu-keys"></span></button>');
    setText(b.querySelector('.cv-menu-label'), it.label);
    setText(b.querySelector('.cv-menu-keys'), it.hint ?? '');
    if (it.danger) b.classList.add('is-danger');
    b.disabled = !!it.off;
    b.addEventListener('click', () => {
      done();
      it.run();
    });
    node.appendChild(b);
  }
  node.addEventListener('contextmenu', (e) => e.preventDefault());
  node.addEventListener('pointerdown', (e) => e.preventDefault());
  (document.getElementById('overlay-root') ?? document.body).appendChild(node);
  const w = node.offsetWidth;
  const h = node.offsetHeight;
  node.style.left = `${Math.round(Math.max(4, Math.min(x, window.innerWidth - w - 4)))}px`;
  node.style.top = `${Math.round(Math.max(4, Math.min(y, window.innerHeight - h - 4)))}px`;
  panel = node;
  const off = (e: Event): void => {
    if (e.target instanceof Node && node.contains(e.target)) return;
    done();
  };
  const key = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      done();
    }
  };
  const done = (): void => {
    document.removeEventListener('pointerdown', off, true);
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('blur', done);
    window.removeEventListener('resize', done);
    if (panel === node) closeMenu();
    else node.remove();
  };
  document.addEventListener('pointerdown', off, true);
  window.addEventListener('keydown', key, true);
  window.addEventListener('blur', done);
  window.addEventListener('resize', done);
}
