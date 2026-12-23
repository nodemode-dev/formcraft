import type { ObjectPatch } from '../../../engine/scene/objects';
import { OBJECT_DISPLAYS, type ObjectDisplay } from '../../../engine/scene/viewport';
import type { ModelRole, ObjectKind, SceneObject } from '../../../engine/scene/types';
import { el, q, setChecked, setClass, setDisabled, setText, setValue } from '../../dom';
import { icon } from '../../icons';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { openAnimationLibrary } from '../anims';
import { togglePose } from '../pose';
import { attachSection } from './attach';
import { figureSection } from './figure';
import { NumInput } from './num-input';
import { morphSection, partsSection } from './parts';
import { trimmed } from './numeric';
import type { EditRun } from './run';
import { environmentSection, materialSection } from '../materials/section';
import { wearSection } from './wear';

export interface SectionHost {
  readonly ctx: SceneContext;
  readonly run: EditRun;
  object(): Readonly<SceneObject> | undefined;
  history(direction: 'undo' | 'redo'): void;
}

export interface Section {
  readonly el: HTMLElement;
  readonly kinds: readonly ObjectKind[];
  refresh(o: Readonly<SceneObject>): void;
}

const ROLE_LABEL: Record<ModelRole, string> = { object: 'Object', character: 'Character', creature: 'Creature', set: 'Set' };

function labelled(text: string, body: HTMLElement): HTMLElement {
  const wrap = el(`<div class="fc-sp-field"><span class="fc-sp-flabel" data-en="${text}">${t(text)}</span></div>`);
  wrap.append(body);
  return wrap;
}

function numberField(host: SectionHost, label: string, decimals: number, runLabel: string, patch: (v: number) => ObjectPatch): NumInput {
  return new NumInput(
    { label, decimals },
    {
      type(v) {
        const o = host.object();
        if (o) host.run.preview(o.id, runLabel, patch(v));
      },
      close: () => void host.run.close(),
      cancel: () => host.run.cancel(),
      history: (d) => host.history(d),
    },
  );
}

function swatch(label: string): { el: HTMLElement; input: HTMLInputElement } {
  const root = el(`<label class="fc-sp-swatch" data-en-title="${label}" title="${t(label)}"><input type="color" aria-label="${t(label)}"></label>`);
  return { el: root, input: q<HTMLInputElement>(root, 'input') };
}

function lightSection(host: SectionHost): Section {
  const root = el('<div class="fc-sp-pair"></div>');
  const intensity = numberField(host, 'Intensity', 2, 'Change light', (v) => ({ light: { intensity: v } }));
  const distance = numberField(host, 'Distance', 2, 'Change light', (v) => ({ light: { distance: v } }));
  root.append(labelled('Intensity', intensity.el), labelled('Distance', distance.el));
  q(distance.el, 'input').title = t('0 means no limit');
  return {
    el: root,
    kinds: ['light'],
    refresh(o) {
      intensity.show(o.light?.intensity ?? 1);
      distance.show(o.light?.distance ?? 100);
      intensity.setDisabled(o.locked);
      distance.setDisabled(o.locked);
    },
  };
}

function planeSection(host: SectionHost): Section {
  const root = el(
    '<div class="fc-sp-stack">' +
      '<div class="fc-sp-line">' +
      `<label class="fc-sp-switch"><input type="checkbox" data-k="chroma"><span class="fc-sp-switch-track"></span><span data-en="Chroma key">${t('Chroma key')}</span></label>` +
      '</div>' +
      `<div class="fc-sp-line"><span class="fc-sp-flabel" data-en="Key colour">${t('Key colour')}</span><span class="fc-sp-slot-key"></span></div>` +
      `<label class="fc-sp-line fc-sp-range"><span class="fc-sp-flabel" data-en="Threshold">${t('Threshold')}</span>` +
      '<input type="range" min="0" max="1" step="0.01" data-k="threshold"><output class="fc-sp-readout"></output></label>' +
      '</div>',
  );
  const on = q<HTMLInputElement>(root, '[data-k="chroma"]');
  const key = swatch('Key colour');
  q(root, '.fc-sp-slot-key').replaceWith(key.el);
  const range = q<HTMLInputElement>(root, '[data-k="threshold"]');
  const readout = q(root, '.fc-sp-readout');
  const chroma = (): { on: boolean; color: string; threshold: number } => {
    const o = host.object();
    return { on: o?.plane?.chroma.on ?? false, color: o?.plane?.chroma.color ?? '#00ff00', threshold: o?.plane?.chroma.threshold ?? 0.4 };
  };
  on.addEventListener('change', () => {
    const o = host.object();
    if (!o) return;
    host.run.close();
    host.ctx.store.update(o.id, { plane: { chroma: { ...chroma(), on: on.checked } } }, { label: on.checked ? 'Key out a colour' : 'Stop keying' });
  });
  key.input.addEventListener('input', () => {
    const o = host.object();
    if (o) host.run.preview(o.id, 'Change key colour', { plane: { chroma: { ...chroma(), color: key.input.value } } });
  });
  key.input.addEventListener('change', () => void host.run.close());
  range.addEventListener('input', () => {
    const o = host.object();
    if (o) host.run.preview(o.id, 'Change threshold', { plane: { chroma: { ...chroma(), threshold: Number(range.value) } } });
  });
  range.addEventListener('change', () => void host.run.close());
  range.addEventListener('pointerup', () => void host.run.close());
  range.addEventListener('blur', () => void host.run.close());
  return {
    el: root,
    kinds: ['image', 'video'],
    refresh(o) {
      const c = o.plane?.chroma ?? { on: false, color: '#00ff00', threshold: 0.4 };
      setChecked(on, c.on);
      setValue(key.input, c.color);
      if (document.activeElement !== range) range.value = String(c.threshold);
      setText(readout, trimmed(c.threshold, 2).toFixed(2));
      setDisabled(on, o.locked);
      setDisabled(key.input, o.locked || !c.on);
      setDisabled(range, o.locked || !c.on);
    },
  };
}

function cameraSection(host: SectionHost): Section {
  const root = el('<div class="fc-sp-pair"></div>');
  const focal = numberField(host, 'Focal length', 1, 'Change focal length', (v) => ({ camera: { focal: v } }));
  const make = el<HTMLButtonElement>(`<button class="fc-sp-btn" type="button" data-en="Make active">${t('Make active')}</button>`);
  const unit = el(`<span class="fc-sp-unit">mm</span>`);
  const field = labelled('Focal length', focal.el);
  field.append(unit);
  root.append(field, labelled('Camera', make));
  make.addEventListener('click', () => {
    const o = host.object();
    if (o) host.ctx.store.setActiveCamera(o.id);
  });
  return {
    el: root,
    kinds: ['camera'],
    refresh(o) {
      focal.show(o.camera?.focal ?? 17);
      focal.setDisabled(o.locked);
      const active = host.ctx.store.doc.activeCamera === o.id;
      setText(make, t(active ? 'Active camera' : 'Make active'));
      setDisabled(make, active);
    },
  };
}

function modelSection(host: SectionHost): Section {
  const root = el(
    '<div class="fc-sp-stack">' +
      '<div class="fc-sp-pair">' +
      `<div class="fc-sp-field"><span class="fc-sp-flabel" data-en="Role">${t('Role')}</span><span class="fc-sp-value" data-k="role"></span></div>` +
      `<div class="fc-sp-field"><span class="fc-sp-flabel" data-en="Rig">${t('Rig')}</span><span class="fc-sp-value" data-k="rig"></span></div>` +
      '</div>' +
      '<div class="fc-sp-pair fc-sp-actions">' +
      `<button class="fc-sp-btn" type="button" data-k="pose"><span data-en="Pose">${t('Pose')}</span></button>` +
      `<button class="fc-sp-btn" type="button" data-k="anim">${icon('plus', 14)}<span data-en="Add animation">${t('Add animation')}</span></button>` +
      '</div></div>',
  );
  const role = q(root, '[data-k="role"]');
  const rig = q(root, '[data-k="rig"]');
  const actions = q(root, '.fc-sp-actions');
  const pose = q<HTMLButtonElement>(root, '[data-k="pose"]');
  const poseText = q(pose, 'span');
  const anim = q<HTMLButtonElement>(root, '[data-k="anim"]');
  pose.addEventListener('click', () => togglePose(host.ctx));
  anim.addEventListener('click', () => openAnimationLibrary(host.ctx));
  return {
    el: root,
    kinds: ['model'],
    refresh(o) {
      const { editor, view } = host.ctx;
      const built = view.builtFor(o.id);
      const skinned = built?.skinned ?? null;
      const rigged = !!skinned || editor.isRigged(o.id);
      const posing = editor.poseTarget === o.id;
      setText(role, t(ROLE_LABEL[o.role ?? 'object']));
      setText(rig, !built ? t('Loading') : skinned ? `${t(skinned.humanoid ? 'Humanoid' : 'Rigged')} · ${skinned.bones.length} ${t('bones')}` : t('No rig'));
      setClass(actions, 'is-void', !rigged);
      setClass(anim, 'is-void', posing);
      setText(poseText, t(posing ? 'Done' : 'Pose'));
      setDisabled(pose, !rigged || (!posing && (!editor.canPose(o.id) || o.locked)));
      setDisabled(anim, !rigged || posing);
    },
  };
}

function displaySection(host: SectionHost): Section {
  const options = OBJECT_DISPLAYS.map((d) => `<option value="${d.id}" data-en="${d.label}">${t(d.label)}</option>`).join('');
  const select = el<HTMLSelectElement>(`<select class="fc-select" aria-label="${t('Display as')}">${options}</select>`);
  const root = el('<div class="fc-sp-stack"></div>');
  root.append(labelled('Display as', select));
  const vp = host.ctx.editor.viewport;
  select.addEventListener('change', () => {
    const o = host.object();
    if (o) vp.setObjectDisplay(o.id, select.value as ObjectDisplay);
  });
  const paint = (): void => {
    const o = host.object();
    if (o && !root.hidden) setValue(select, vp.objectDisplay(o.id));
  };
  vp.on('object', paint);
  return {
    el: root,
    kinds: ['shape', 'water', 'image', 'video', 'model', 'splat', 'group'],
    refresh(o) {
      setValue(select, vp.objectDisplay(o.id));
    },
  };
}

export function buildSections(host: SectionHost): Section[] {
  return [lightSection(host), planeSection(host), cameraSection(host), modelSection(host), figureSection(host), wearSection(host), partsSection(host), morphSection(host), attachSection(host), materialSection(host), displaySection(host), environmentSection(host)];
}
