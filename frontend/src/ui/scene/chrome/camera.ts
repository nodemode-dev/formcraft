import { ASPECTS, DEFAULT_FOCAL_MM, OUTPUT_SIZES, type AspectId } from '../../../engine/scene/types';
import { commands } from '../../../engine/commands';
import { shortcuts } from '../../../engine/shortcuts';
import { el, patchList, setAttr, setHidden, setText, setTitle } from '../../dom';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import type { SceneContext } from '../context';
import { buildFocal, shownFocal } from './focal';
import { Popover } from './popover';
import { chromeButton, keepFocus, ownTab } from './widgets';

interface CameraRow {
  id: string;
  name: string;
  focal: number;
}

export function mountCamera(ctx: SceneContext): void {
  const { editor, store, view, slots } = ctx;
  const right = slots['top-right'];
  const modal = slots.modal;

  const cam = el('<div class="fc-scc-bar fc-scc-cam"></div>');
  const pill = el<HTMLButtonElement>(
    `<button class="fc-scc-btn fc-scc-camera" type="button"><span class="fc-scc-lead" data-k="look">${icon('scCamera', 16)}</span><span class="fc-scc-lead fc-scc-exit" data-k="exit" hidden>${icon('close', 16)}</span><span class="fc-scc-text fc-scc-camname"></span></button>`,
  );
  const lookIcon = pill.querySelector('[data-k="look"]') as HTMLElement;
  const exitIcon = pill.querySelector('[data-k="exit"]') as HTMLElement;
  const pick = chromeButton({ icon: 'chevronDown', cls: 'fc-scc-pick' });
  setAttr(pick, 'aria-haspopup', 'menu');
  setAttr(pick, 'aria-expanded', 'false');
  cam.append(pill, pick);

  const aspect = chromeButton({ icon: 'scRatio', text: '', chevron: true, cls: 'fc-scc-aspect' });
  setAttr(aspect, 'aria-haspopup', 'menu');
  setAttr(aspect, 'aria-expanded', 'false');
  const aspectBar = el('<div class="fc-scc-bar fc-scc-aspectbar"></div>');
  aspectBar.append(aspect);

  const focal = chromeButton({ icon: 'scLens', text: '', chevron: true, cls: 'fc-scc-focalbtn' });
  setAttr(focal, 'aria-haspopup', 'dialog');
  setAttr(focal, 'aria-expanded', 'false');
  const focalBar = el('<div class="fc-scc-bar fc-scc-focalbar"></div>');
  focalBar.append(focal);

  right.append(cam, aspectBar, focalBar);
  for (const node of [cam, aspectBar, focalBar]) {
    keepFocus(node);
    ownTab(node);
  }
  const name = pill.querySelector('.fc-scc-camname') as HTMLElement;
  const aspectText = aspect.querySelector('.fc-scc-text') as HTMLElement;
  const focalText = focal.querySelector('.fc-scc-text') as HTMLElement;

  const aspectPop = new Popover(modal, { label: t('Aspect ratio'), role: 'menu', align: 'end' });
  aspectPop.panel.classList.add('fc-scc-menu');
  keepFocus(aspectPop.panel);
  ownTab(aspectPop.panel);
  const aspectRows = new Map<AspectId, HTMLButtonElement>();
  for (const id of ASPECTS) {
    const [w, h] = OUTPUT_SIZES[id].still;
    const row = el<HTMLButtonElement>(
      `<button class="fc-scc-item" type="button" role="menuitemradio" aria-checked="false" data-aspect="${id}"><span class="fc-scc-item-check">${icon('check', 14)}</span><span class="fc-scc-item-label">${id}</span><span class="fc-scc-item-keys">${w} x ${h}</span></button>`,
    );
    aspectRows.set(id, row);
    aspectPop.panel.append(row);
  }

  const camPop = new Popover(modal, { label: t('Cameras'), role: 'menu', align: 'end' });
  camPop.panel.classList.add('fc-scc-menu');
  keepFocus(camPop.panel);
  ownTab(camPop.panel);

  const focalPanel = buildFocal(ctx);
  const focalPop = new Popover(modal, { label: t('Focal length'), role: 'dialog', align: 'end', onClose: () => focalPanel.settle() });
  focalPop.panel.classList.add('fc-scc-focalpop');
  focalPop.panel.append(focalPanel.node);
  const align = el<HTMLButtonElement>(`<button class="fc-scc-item" type="button"><span class="fc-scc-item-check">${icon('scCamera', 14)}</span><span class="fc-scc-item-label" data-en="Align camera to view">${t('Align camera to view')}</span><span class="fc-scc-item-keys"></span></button>`);
  focalPop.panel.append(align);
  align.addEventListener('click', () => {
    void commands.run('scene.alignCamera');
    focalPop.close(true);
  });

  const active = () => store.object(store.doc.activeCamera);

  const fillRow = (row: HTMLElement, r: CameraRow): void => {
    setText(row.querySelector('.fc-scc-item-label'), r.name);
    setText(row.querySelector('.fc-scc-item-keys'), shownFocal(r.focal));
    setAttr(row, 'aria-checked', String(r.id === store.doc.activeCamera));
  };

  const paintCameras = (): void => {
    const rows: CameraRow[] = store.cameras.map((c) => ({ id: c.id, name: c.name, focal: c.camera?.focal ?? DEFAULT_FOCAL_MM }));
    patchList(camPop.panel, rows, {
      key: (r) => r.id,
      create: (r) => {
        const row = el<HTMLButtonElement>(
          `<button class="fc-scc-item" type="button" role="menuitemradio" aria-checked="false"><span class="fc-scc-item-check">${icon('check', 14)}</span><span class="fc-scc-item-label"></span><span class="fc-scc-item-keys"></span></button>`,
        );
        fillRow(row, r);
        return row;
      },
      update: fillRow,
    });
  };

  const paint = (): void => {
    const record = editor.mode === 'record';
    const looking = editor.cameraView;
    const obj = active();
    const label = obj?.name ?? t('Camera');
    setText(name, label);
    const leaving = looking && !record;
    setAttr(pill, 'aria-pressed', String(looking));
    pill.classList.toggle('is-on', looking);
    setAttr(pill, 'aria-disabled', String(record));
    setHidden(lookIcon, leaving);
    setHidden(exitIcon, !leaving);
    const keys = shortcuts.label('scene.cameraView');
    const lookText = leaving ? t('Exit camera view') : t('Look through {name}').replace('{name}', () => label);
    const named = leaving ? `${lookText}: ${label}` : lookText;
    setAttr(pill, 'aria-label', record ? t('Recording through {name}').replace('{name}', () => label) : named);
    setTitle(pill, record ? t('Recording through {name}').replace('{name}', () => label) : `${lookText}${keys ? ` (${keys})` : ''}`);
    setAttr(pick, 'aria-label', t('Choose the active camera'));
    setTitle(pick, t('Choose the active camera'));
    setHidden(aspectBar, record);
    setHidden(focalBar, record);
    setHidden(pick, record || store.cameras.length < 2);
    if (record) {
      aspectPop.close(false);
      camPop.close(false);
      focalPop.close(false);
    }
    const ratio = store.doc.aspect;
    setText(aspectText, ratio);
    setAttr(aspect, 'aria-label', `${t('Aspect ratio')}: ${ratio}`);
    setTitle(aspect, `${t('Aspect ratio')}: ${ratio}`);
    for (const [id, row] of aspectRows) setAttr(row, 'aria-checked', String(id === ratio));
    const mm = obj?.camera?.focal ?? DEFAULT_FOCAL_MM;
    setText(focalText, shownFocal(mm));
    setAttr(focal, 'aria-label', `${t('Focal length')}: ${shownFocal(mm)}`);
    setTitle(focal, `${t('Focal length')}: ${shownFocal(mm)}`);
    focalPanel.sync();
    if (!record && store.cameras.length > 1) paintCameras();
  };

  pill.addEventListener('click', () => {
    if (editor.mode === 'record') return;
    view.toggleCameraView();
  });
  pick.addEventListener('click', (e) => {
    paintCameras();
    camPop.toggle(pick, e.detail === 0);
  });
  camPop.panel.addEventListener('click', (e) => {
    const row = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-key]') : null;
    if (!row?.dataset.key) return;
    store.setActiveCamera(row.dataset.key);
    camPop.close(true);
  });
  aspect.addEventListener('click', (e) => aspectPop.toggle(aspect, e.detail === 0));
  aspectPop.panel.addEventListener('click', (e) => {
    const row = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-aspect]') : null;
    if (!row) return;
    store.setAspect(row.dataset.aspect as AspectId);
    aspectPop.close(true);
  });
  focal.addEventListener('click', (e) => {
    focalPanel.sync();
    focalPop.toggle(focal, e.detail === 0 ? (focalPanel.node.querySelector('.fc-scc-range') as HTMLElement) : false);
  });

  const camera = (id: string): boolean => store.object(id)?.kind === 'camera';
  store.on('changed', (id, keys) => {
    if (camera(id) && keys.some((k) => k === 'name' || k === 'camera')) paint();
  });
  store.on('reset', paint);
  store.on('order', paint);
  store.on('env', (keys) => {
    if (keys.includes('aspect') || keys.includes('activeCamera')) paint();
  });
  editor.on('mode', paint);
  editor.on('cameraView', paint);
  editor.on('busy', paint);
  shortcuts.on('change', paint);
  onLanguage(() => {
    relabel(cam);
    paint();
  });
  paint();
}
