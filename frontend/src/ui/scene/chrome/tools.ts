import { commands } from '../../../engine/commands';
import type { SceneMode } from '../../../engine/scene/types';
import { shortcuts } from '../../../engine/shortcuts';
import { studios } from '../../../engine/studios';
import { el, setAttr, setDisabled, setHidden, setText, setTitle } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import { toggleTipText } from '../../tooltip';
import type { SceneContext } from '../context';
import { chromeButton, keepFocus, ownTab, tip } from './widgets';

const TOOLS = [
  { mode: 'move', id: 'scene.gizmoMove', icon: 'scMove', label: 'Move' },
  { mode: 'rotate', id: 'scene.gizmoRotate', icon: 'scRotate', label: 'Rotate' },
  { mode: 'scale', id: 'scene.gizmoScale', icon: 'scScale', label: 'Scale' },
] as const;

const MODES: ReadonlyArray<{ mode: SceneMode; label: string }> = [
  { mode: 'build', label: 'Build' },
  { mode: 'record', label: 'Record' },
];

export function mountTools(ctx: SceneContext): void {
  const { editor, slots } = ctx;
  const centre = slots['top-centre'];

  const pill = el('<div class="fc-scc-pill fc-scc-mode" role="tablist"></div>');
  const tabs = new Map<SceneMode, HTMLButtonElement>();
  for (const m of MODES) {
    const tab = chromeButton({ english: m.label, role: 'tab', cls: 'fc-scc-tab' });
    tabs.set(m.mode, tab);
    tab.addEventListener('click', () => {
      if (editor.mode !== m.mode) void commands.run('scene.mode');
    });
    pill.append(tab);
  }

  const bar = el('<div class="fc-scc-bar fc-scc-tools" role="toolbar"></div>');
  const buttons = new Map<string, HTMLButtonElement>();
  for (const tool of TOOLS) {
    const b = chromeButton({ icon: tool.icon, cls: 'fc-scc-tool' });
    b.addEventListener('click', () => void commands.run(tool.id));
    buttons.set(tool.id, b);
    bar.append(b);
  }
  bar.append(el('<span class="fc-scc-div" aria-hidden="true"></span>'));
  const space = el<HTMLButtonElement>(
    `<button class="fc-scc-btn fc-scc-space" type="button"><span data-k="world">${icon('globe', 16)}</span><span data-k="local" hidden>${icon('cube', 16)}</span><span class="fc-scc-text"></span></button>`,
  );
  const spaceWorld = space.querySelector('[data-k="world"]') as HTMLElement;
  const spaceLocal = space.querySelector('[data-k="local"]') as HTMLElement;
  const spaceText = space.querySelector('.fc-scc-text') as HTMLElement;
  const snap = chromeButton({ icon: 'scSnap', cls: 'fc-scc-tool' });
  space.dataset.tipKeys = 'scene.toggleSpace';
  snap.dataset.tipKeys = 'scene.toggleSnapping';
  space.addEventListener('click', () => void commands.run('scene.toggleSpace'));
  snap.addEventListener('click', () => void commands.run('scene.toggleSnapping'));
  bar.append(space, snap);

  const wandBar = el('<div class="fc-scc-bar fc-scc-wand"></div>');
  const wand = chromeButton({ icon: 'scWand', cls: 'fc-scc-tool' });
  wand.addEventListener('click', () => void studios.activate('object'));
  wandBar.append(wand);

  centre.append(pill, bar, wandBar);
  for (const node of [pill, bar, wandBar]) {
    keepFocus(node);
    ownTab(node);
  }

  const paint = (): void => {
    const record = editor.mode === 'record';
    setHidden(bar, record);
    setHidden(wandBar, record);
    setAttr(pill, 'aria-label', t('Mode'));
    for (const [mode, tab] of tabs) {
      const on = editor.mode === mode;
      setAttr(tab, 'aria-selected', String(on));
      tab.classList.toggle('is-on', on);
      setDisabled(tab, editor.busy);
      setTitle(tab, mode === 'record' ? tip('Look through the camera and capture', 'scene.mode') : tip('Edit the scene', 'scene.mode'));
    }
    if (record) return;
    setAttr(bar, 'aria-label', t('Transform tools'));
    for (const tool of TOOLS) {
      const b = buttons.get(tool.id) as HTMLButtonElement;
      const on = editor.gizmoMode === tool.mode;
      b.classList.toggle('is-on', on);
      setAttr(b, 'aria-pressed', String(on));
      setDisabled(b, editor.busy);
      setAttr(b, 'aria-label', t(tool.label));
      setTitle(b, tip(tool.label, tool.id));
    }
    const local = editor.gizmoSpace === 'local';
    const scaling = editor.gizmoMode === 'scale';
    setHidden(spaceWorld, local);
    setHidden(spaceLocal, !local);
    setText(spaceText, t(local ? 'Local' : 'Global'));
    setDisabled(space, scaling || editor.busy);
    setAttr(space, 'aria-label', `${t('Transform space')}: ${t(local ? 'Local' : 'Global')}`);
    setAttr(space, 'aria-pressed', String(local));
    setTitle(
      space,
      scaling ? t('Scale always works in local space') : toggleTipText(t('Transform space'), t(local ? 'Local' : 'Global'), t(local ? 'Global' : 'Local')),
    );
    setAttr(snap, 'aria-pressed', String(editor.snapping));
    snap.classList.toggle('is-on', editor.snapping);
    setDisabled(snap, editor.busy);
    setAttr(snap, 'aria-label', t('Snap to steps'));
    setTitle(snap, toggleTipText(t('Snap to steps'), t(editor.snapping ? 'On' : 'Off'), t(editor.snapping ? 'Off' : 'On')));
    setAttr(wand, 'aria-label', t('Create a 3D model from an image'));
    setTitle(wand, t('Create a 3D model from an image'));
    setDisabled(wand, editor.busy);
  };

  editor.on('mode', paint);
  editor.on('gizmo', paint);
  editor.on('busy', paint);
  shortcuts.on('change', paint);
  onLanguage(() => {
    relabel(pill);
    paint();
  });
  paint();
}
