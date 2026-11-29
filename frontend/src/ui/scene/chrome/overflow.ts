import { commands } from '../../../engine/commands';
import { shortcuts } from '../../../engine/shortcuts';
import { studios } from '../../../engine/studios';
import { el, setDisabled, setText } from '../../dom';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { Popover } from './popover';
import { chromeButton, keepFocus, ownTab } from './widgets';

const LEVELS = 4;
const WAND = 'wand';

interface Row {
  id: string;
  level: number;
  english?: string;
}

const ROWS: readonly Row[] = [
  { id: 'scene.shortcuts', level: 2 },
  { id: 'scene.toggleSpace', level: 2, english: 'Transform space' },
  { id: 'scene.toggleSnapping', level: 2, english: 'Snap to steps' },
  { id: WAND, level: 2, english: 'Create a 3D model from an image' },
  { id: 'scene.outliner', level: 4 },
];

export function mountOverflow(ctx: SceneContext): void {
  const { slots, editor } = ctx;
  const top = slots['top-right'].parentElement as HTMLElement;
  const parts = [slots['top-left'], slots['top-centre'], slots['top-right']];
  const bar = el('<div class="fc-scc-bar fc-scc-morebar"></div>');
  const more = chromeButton({ icon: 'more', cls: 'fc-scc-tool' });
  more.setAttribute('aria-haspopup', 'menu');
  more.setAttribute('aria-expanded', 'false');
  bar.append(more);
  slots['top-right'].append(bar);
  keepFocus(bar);
  ownTab(bar);

  const pop = new Popover(slots.modal, { label: t('More tools'), role: 'menu', align: 'end' });
  pop.panel.classList.add('fc-scc-menu');
  keepFocus(pop.panel);
  ownTab(pop.panel);
  const rows = new Map<string, HTMLButtonElement>();
  for (const row of ROWS) {
    const node = el<HTMLButtonElement>(
      `<button class="fc-scc-item" type="button" role="menuitem" data-id="${row.id}"><span class="fc-scc-item-label"></span><span class="fc-scc-item-keys"></span></button>`,
    );
    rows.set(row.id, node);
    pop.panel.append(node);
  }

  let level = 0;
  const paintMenu = (): void => {
    for (const row of ROWS) {
      const node = rows.get(row.id) as HTMLButtonElement;
      node.hidden = level < row.level;
      const cmd = row.id === WAND ? null : commands.get(row.id);
      setText(node.querySelector('.fc-scc-item-label'), row.english ? t(row.english) : cmd ? t(commands.label(cmd)) : row.id);
      setText(node.querySelector('.fc-scc-item-keys'), row.id === WAND ? '' : shortcuts.label(row.id));
      setDisabled(node, editor.busy || (cmd ? !commands.enabled(cmd) : false));
    }
  };

  const apply = (next: number): void => {
    level = next;
    for (let i = 1; i <= LEVELS; i++) top.classList.toggle(`is-sq${i}`, next >= i);
  };

  const fits = (): boolean => {
    const style = getComputedStyle(top);
    const room = top.clientWidth - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0);
    const gap = parseFloat(style.columnGap) || 0;
    let used = gap * (parts.length - 1);
    for (const part of parts) used += part.scrollWidth;
    return used <= room + 0.5;
  };

  let frame = 0;
  const measure = (): void => {
    frame = 0;
    if (top.clientWidth < 1) return;
    let next = 0;
    apply(0);
    while (!fits() && next < LEVELS) apply(++next);
    if (level < 2 && pop.isOpen) pop.close(false);
    if (pop.isOpen) paintMenu();
  };
  const schedule = (): void => {
    if (!frame) frame = requestAnimationFrame(measure);
  };

  more.addEventListener('click', (e) => {
    paintMenu();
    pop.toggle(more, e.detail === 0);
  });
  pop.panel.addEventListener('click', (e) => {
    const node = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.fc-scc-item') : null;
    if (!node || node.disabled || !node.dataset.id) return;
    pop.close(false);
    if (node.dataset.id === WAND) void studios.activate('object');
    else void commands.run(node.dataset.id);
  });
  more.setAttribute('aria-label', t('More tools'));
  more.setAttribute('title', t('More tools'));

  const watcher = new ResizeObserver(schedule);
  watcher.observe(top);
  for (const part of parts) watcher.observe(part);
  editor.on('mode', schedule);
  editor.on('panels', schedule);
  measure();
}
