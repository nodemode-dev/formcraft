import { commands } from '../../../engine/commands';
import { shortcuts } from '../../../engine/shortcuts';
import { el, escapeHtml, setAttr, setDisabled, setHidden, setText, setTitle } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { filePathOf, onSaveState, saveStateOf } from '../../projects/disk';
import { Popover } from '../../scene/chrome/popover';
import { chromeButton, keepFocus, ownTab } from '../../scene/chrome/widgets';
import type { CanvasContext } from '../context';
import { FILE_ROWS } from './commands';
import type { CanvasFiles } from './files';
import '../../../styles/scene-chrome.css';

export function mountFileMenu(ctx: CanvasContext, files: CanvasFiles): HTMLElement {
  const root = el('<div class="fc-scc-bar fc-scc-file fc-cg-filebar" role="toolbar"></div>');
  const file = chromeButton({ english: 'File', chevron: true, cls: 'fc-scc-file-btn' });
  const save = chromeButton({ icon: 'download', english: 'Save' });
  setAttr(file, 'aria-haspopup', 'menu');
  setAttr(file, 'aria-expanded', 'false');
  const dot = el('<span class="fc-cg-dot" hidden aria-hidden="true"></span>');
  root.append(file, save, dot);
  ctx.slots.top.append(root);
  keepFocus(root);
  ownTab(root);

  const pop = new Popover(ctx.slots.modal, { label: t('File'), role: 'menu', align: 'start' });
  pop.panel.classList.add('fc-scc-menu');
  keepFocus(pop.panel);
  ownTab(pop.panel);
  const rows = new Map<string, HTMLButtonElement>();
  for (const id of FILE_ROWS) {
    if (id === '-') {
      pop.panel.append(el('<div class="fc-scc-sep" role="separator"></div>'));
      continue;
    }
    const row = el<HTMLButtonElement>(
      `<button class="fc-scc-item" type="button" role="menuitem" data-id="${escapeHtml(id)}"><span class="fc-scc-item-label"></span><span class="fc-scc-item-keys"></span></button>`,
    );
    rows.set(id, row);
    pop.panel.append(row);
  }

  const paintMenu = (): void => {
    for (const [id, row] of rows) {
      const cmd = commands.get(id);
      if (!cmd) continue;
      setText(row.querySelector('.fc-scc-item-label'), t(commands.label(cmd)));
      setText(row.querySelector('.fc-scc-item-keys'), shortcuts.label(id));
      setDisabled(row, !commands.enabled(cmd));
    }
  };

  const paint = (): void => {
    setAttr(root, 'aria-label', t('Canvas file'));
    setTitle(file, t('File commands'));
    const keys = shortcuts.label('canvas.save');
    const state = saveStateOf(files.id, ctx.store.dirty);
    const path = filePathOf(files.id);
    const word = t(state === 'saving' ? 'Saving' : state === 'saved' ? 'Saved' : 'Edited');
    setTitle(save, `${keys ? `${t('Save')} (${keys})` : t('Save')} · ${word}${path ? ` · ${path}` : ''}`);
    setHidden(dot, state === 'saved');
    setAttr(save, 'aria-label', state === 'saved' ? t('Save') : t('Save (unsaved changes)'));
    setDisabled(save, files.busy);
    if (pop.isOpen) paintMenu();
  };

  file.addEventListener('click', (e) => {
    paintMenu();
    pop.toggle(file, e.detail === 0);
  });
  file.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown') return;
    e.preventDefault();
    paintMenu();
    pop.open(file, true);
  });
  save.addEventListener('click', () => void commands.run('canvas.save'));
  pop.panel.addEventListener('click', (e) => {
    const row = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.fc-scc-item') : null;
    if (!row || row.disabled || !row.dataset.id) return;
    pop.close(false);
    void commands.run(row.dataset.id);
  });
  ctx.store.on('dirty', paint);
  files.on(paint);
  onSaveState(paint);
  commands.on('change', () => {
    if (pop.isOpen) paintMenu();
  });
  shortcuts.on('change', paint);
  onLanguage(() => {
    relabel(root);
    paint();
  });
  paint();
  return root;
}
