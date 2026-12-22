import { commands } from '../../../engine/commands';
import { shortcuts } from '../../../engine/shortcuts';
import { el, escapeHtml, setAttr, setDisabled, setHidden, setText, setTitle } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import type { SceneContext } from '../context';
import { Popover } from './popover';
import type { Sheet } from './sheet';
import { chromeButton, keepFocus, ownTab, tip } from './widgets';

const ROWS: readonly string[] = ['scene.new', 'scene.open', '-', 'scene.save', 'scene.saveCopy', 'scene.revert', '-', 'scene.export', 'scene.exportGlb', 'scene.formshot', '-', 'scene.resetLayout'];

export function mountFileCluster(ctx: SceneContext, sheet: Sheet): void {
  const { editor, slots } = ctx;
  const root = el('<div class="fc-scc-bar fc-scc-file" role="toolbar"></div>');
  const file = chromeButton({ english: 'File', chevron: true, cls: 'fc-scc-file-btn' });
  const outliner = chromeButton({ icon: 'sidebar', english: 'Outliner' });
  const keys = chromeButton({ icon: 'keyboard', english: 'Shortcuts' });
  setAttr(file, 'aria-haspopup', 'menu');
  setAttr(file, 'aria-expanded', 'false');
  root.append(file, outliner, keys);
  slots['top-left'].append(root);
  keepFocus(root);
  ownTab(root);
  sheet.setAnchor(keys);

  const pop = new Popover(slots.modal, { label: t('File'), role: 'menu', align: 'start' });
  pop.panel.classList.add('fc-scc-menu');
  keepFocus(pop.panel);
  ownTab(pop.panel);
  const rows = new Map<string, HTMLButtonElement>();
  for (const id of ROWS) {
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
    const record = editor.mode === 'record';
    setHidden(root, record);
    if (record) {
      pop.close(false);
      sheet.close();
    }
    setAttr(root, 'aria-label', t('Scene file and panels'));
    setAttr(outliner, 'aria-pressed', String(editor.outlinerOpen));
    setTitle(outliner, tip('Show or hide the outliner', 'scene.outliner'));
    setTitle(keys, tip('Show the scene shortcuts', 'scene.shortcuts'));
    setTitle(file, t('File commands'));
    setAttr(keys, 'aria-pressed', String(sheet.isOpen));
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
  pop.panel.addEventListener('click', (e) => {
    const row = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.fc-scc-item') : null;
    if (!row || row.disabled || !row.dataset.id) return;
    pop.close(false);
    void commands.run(row.dataset.id);
  });
  outliner.addEventListener('click', () => void commands.run('scene.outliner'));
  keys.addEventListener('click', () => sheet.toggle(keys));

  sheet.onToggle(paint);
  editor.on('mode', paint);
  editor.on('panels', paint);
  editor.on('busy', paint);
  commands.on('change', () => {
    if (pop.isOpen) paintMenu();
  });
  shortcuts.on('change', paint);
  onLanguage(() => {
    relabel(root);
    paint();
  });
  paint();
}
