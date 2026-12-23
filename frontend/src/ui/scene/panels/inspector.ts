import { actionOpen, gateFacts } from '../../../engine/scene/actions';
import type { SceneObject, Vec3 } from '../../../engine/scene/types';
import type { ObjectPatch } from '../../../engine/scene/objects';
import { el, q, setAttr, setClass, setDisabled, setHidden, setValue } from '../../dom';
import { icon } from '../../icons';
import { t } from '../../i18n';
import { setInset } from '../chrome/insets';
import type { SceneContext } from '../context';
import { NumInput } from './num-input';
import { toDegrees, toRadians, trimmed } from './numeric';
import { EditRun } from './run';
import { buildSections } from './sections';
import { environmentSection } from '../materials/section';

const PRECISIONS = [10, 1, 0.1, 0.01, 0.001] as const;
const PRECISION_KEY = 'formcraft.scene.precision';
const PIXELS_PER_STEP = 10;
const AXES = ['x', 'y', 'z'] as const;

type GroupKey = 'position' | 'rotation' | 'scale';

interface GroupSpec {
  key: GroupKey;
  label: string;
  run: string;
  decimals: number;
  read(v: number): number;
  write(v: number): number;
}

const GROUPS: readonly GroupSpec[] = [
  { key: 'position', label: 'Location', run: 'Move', decimals: 2, read: (v) => v, write: (v) => v },
  { key: 'rotation', label: 'Rotation', run: 'Rotate', decimals: 2, read: toDegrees, write: toRadians },
  { key: 'scale', label: 'Scale', run: 'Scale', decimals: 6, read: (v) => v, write: (v) => v },
];

export interface Inspector {
  readonly root: HTMLElement;
  focusName(): void;
}

function savedPrecision(): number {
  try {
    const n = Number(localStorage.getItem(PRECISION_KEY));
    if ((PRECISIONS as readonly number[]).includes(n)) return n;
  } catch {
    return 0.1;
  }
  return 0.1;
}

function template(): string {
  const groups = GROUPS.map((g) => {
    const head =
      g.key === 'scale'
        ? `<span class="fc-sp-gl fc-sp-drag" data-k="scale-label" data-en-title="Drag to scale every axis" title="${t('Drag to scale every axis')}"><span data-en="Scale">${t('Scale')}</span></span>` +
          `<span class="fc-sp-prec" role="radiogroup" aria-label="${t('Drag precision')}">${PRECISIONS.map((p) => `<button type="button" role="radio" aria-checked="false" data-p="${p}">${p}</button>`).join('')}</span>`
        : `<span class="fc-sp-gl" data-en="${g.label}">${t(g.label)}</span>${g.key === 'rotation' ? `<span class="fc-sp-hint" data-en="degrees">${t('degrees')}</span>` : ''}`;
    return `<div class="fc-sp-group" data-g="${g.key}"><div class="fc-sp-grouphead">${head}</div><div class="fc-sp-trio"></div></div>`;
  }).join('');
  return (
    '<section class="fc-sp-panel fc-sp-inspector" hidden>' +
    '<div class="fc-sp-ihead">' +
    `<input class="fc-sp-nameinput" type="text" maxlength="80" spellcheck="false" autocomplete="off" aria-label="${t('Name')}">` +
    `<label class="fc-sp-swatch" data-k="color" data-en-title="Colour" title="${t('Colour')}"><input type="color" aria-label="${t('Colour')}"></label>` +
    '</div>' +
    groups +
    '<div class="fc-sp-kinds"></div>' +
    `<div class="fc-sp-foot"><button class="fc-sp-btn fc-sp-danger" type="button" data-k="delete">${icon('trash', 14)}<span data-en="Delete">${t('Delete')}</span></button></div>` +
    '</section>'
  );
}

export function mountInspector(ctx: SceneContext): Inspector {
  const { store, editor, view, commands } = ctx;
  const root = el<HTMLElement>(template());
  root.style.order = '2';
  ctx.slots['bottom-right'].append(root);

  const run = new EditRun(ctx);
  const current = (): Readonly<SceneObject> | undefined => (store.selected ? store.object(store.selected) : undefined);
  const history = (direction: 'undo' | 'redo'): void => void commands.run(direction === 'undo' ? 'scene.undo' : 'scene.redo');

  const name = q<HTMLInputElement>(root, '.fc-sp-nameinput');
  const color = q<HTMLInputElement>(root, '[data-k="color"] input');
  const colorBox = q(root, '[data-k="color"]');
  const remove = q<HTMLButtonElement>(root, '[data-k="delete"]');
  const kindBox = q(root, '.fc-sp-kinds');
  const label = q(root, '[data-k="scale-label"]');
  const precisionButtons = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-p]'));

  const fields = new Map<GroupKey, NumInput[]>();
  for (const g of GROUPS) {
    const trio = q(root, `[data-g="${g.key}"] .fc-sp-trio`);
    const row = AXES.map((axis, i) => {
      const input = new NumInput(
        { label: `${g.label} ${axis.toUpperCase()}`, decimals: g.decimals, axis },
        {
          type(v) {
            const o = current();
            if (!o) return;
            const edits: Array<[string, ObjectPatch]> = [];
            for (const id of [o.id, ...store.selection.filter((x) => x !== o.id)]) {
              const each = store.object(id);
              if (!each || (id !== o.id && (each.locked || (g.key === 'scale' && each.kind === 'camera')))) continue;
              const next: Vec3 = [...each.transform[g.key]];
              next[i] = g.write(v);
              edits.push([id, { transform: { [g.key]: next } }]);
            }
            run.previewAll(g.run, edits);
          },
          close: () => void run.close(),
          cancel: () => run.cancel(),
          history,
        },
      );
      trio.append(input.el);
      return input;
    });
    fields.set(g.key, row);
  }
  const everyField = Array.from(fields.values()).flat();

  const sceneBox = el<HTMLElement>(`<section class="fc-sp-panel fc-sp-inspector fc-sp-scenebox" aria-label="${t('Scene')}" hidden></section>`);
  sceneBox.style.order = '2';
  const sceneSection = environmentSection({ ctx, run, object: current, history });
  sceneSection.el.hidden = false;
  sceneBox.append(sceneSection.el);
  ctx.slots['bottom-right'].append(sceneBox);

  const sections = buildSections({ ctx, run, object: current, history });
  for (const s of sections) {
    s.el.hidden = true;
    kindBox.append(s.el);
  }

  let precision = savedPrecision();
  const paintPrecision = (): void => {
    for (const b of precisionButtons) {
      const on = Number(b.dataset.p) === precision;
      setClass(b, 'is-on', on);
      setAttr(b, 'aria-checked', String(on));
    }
  };
  for (const b of precisionButtons) {
    b.addEventListener('click', () => {
      precision = Number(b.dataset.p);
      paintPrecision();
      try {
        localStorage.setItem(PRECISION_KEY, String(precision));
      } catch {
        return;
      }
    });
  }
  paintPrecision();

  let drag: { x: number; pointer: number; id: string; start: Vec3; live: boolean } | null = null;
  label.addEventListener('pointerdown', (e) => {
    const o = current();
    if (e.button !== 0 || !o || o.locked || o.kind === 'camera' || editor.busy) return;
    run.close();
    drag = { x: e.clientX, pointer: e.pointerId, id: o.id, start: [...o.transform.scale], live: false };
    label.setPointerCapture(e.pointerId);
    label.classList.add('is-dragging');
  });
  label.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pointer) return;
    const steps = Math.round((e.clientX - drag.x) / PIXELS_PER_STEP);
    if (!drag.live && steps === 0) return;
    drag.live = true;
    const delta = steps * precision;
    const next = drag.start.map((s) => trimmed(s + delta, 6)) as Vec3;
    run.preview(drag.id, 'Scale', { transform: { scale: next } });
  });
  const endDrag = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== drag.pointer) return;
    if (label.hasPointerCapture(e.pointerId)) label.releasePointerCapture(e.pointerId);
    drag = null;
    label.classList.remove('is-dragging');
    run.close();
  };
  label.addEventListener('pointerup', endDrag);
  label.addEventListener('pointercancel', endDrag);

  name.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      name.blur();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      name.value = current()?.name ?? '';
      name.blur();
    }
  });
  name.addEventListener('change', () => {
    const o = current();
    if (!o) return;
    const text = name.value.trim();
    if (text && text !== o.name) store.rename(o.id, text);
    name.value = current()?.name ?? '';
  });
  name.addEventListener('focus', () => name.select());

  color.addEventListener('input', () => {
    const o = current();
    if (o) run.previewAll('Change colour', [o.id, ...store.selection.filter((x) => x !== o.id && !store.object(x)?.locked)].map((id) => [id, { color: color.value }] as const));
  });
  color.addEventListener('change', () => void run.close());
  color.addEventListener('blur', () => void run.close());

  remove.addEventListener('click', () => void commands.run('scene.delete'));

  const paint = (): void => {
    const o = current();
    const visible = !!o && editor.mode === 'build';
    setHidden(root, !visible);
    const sceneShown = !o && editor.mode === 'build';
    setHidden(sceneBox, !sceneShown);
    if (sceneShown) sceneSection.refresh({} as SceneObject);
    if (!o || !visible) return;
    const locked = o.locked;
    const isCamera = o.kind === 'camera';
    setValue(name, o.name);
    if (!run.open) setValue(color, o.color);
    setDisabled(color, locked);
    setClass(colorBox, 'is-void', o.kind === 'group' || isCamera);
    setClass(colorBox, 'is-disabled', locked);
    for (const g of GROUPS) {
      const values = o.transform[g.key];
      fields.get(g.key)?.forEach((f, i) => {
        f.show(g.read(values[i]));
        f.setDisabled(locked || (g.key === 'scale' && isCamera));
      });
    }
    const scaleOff = locked || isCamera;
    setClass(label, 'is-disabled', scaleOff);
    for (const b of precisionButtons) setDisabled(b, scaleOff);
    for (const s of sections) {
      const mine = s.kinds.includes(o.kind);
      setHidden(s.el, !mine);
      if (mine) s.refresh(o);
    }
    const removable = store.canRemove(o.id);
    setClass(remove, 'is-void', !removable);
    setAttr(remove, 'aria-hidden', removable ? null : 'true');
    setAttr(remove, 'tabindex', removable ? null : '-1');
    setDisabled(remove, !removable || !actionOpen('scene.delete', gateFacts(store, editor)));
    setAttr(root, 'aria-busy', editor.busy ? 'true' : null);
    root.toggleAttribute('inert', editor.busy);
  };

  store.on('selection', () => {
    run.close();
    for (const f of everyField) f.release();
    paint();
  });
  store.on('changed', (id, _keys, reason) => {
    if (id !== store.selected) return;
    if (reason === 'undo' || reason === 'redo') for (const f of everyField) f.release();
    paint();
  });
  store.on('reset', paint);
  store.on('removed', (id) => {
    if (id === store.selected) paint();
  });
  store.on('env', (keys) => {
    if (keys.includes('activeCamera')) paint();
  });
  for (const ev of ['mode', 'panels', 'pose', 'busy', 'cameraView'] as const) editor.on(ev, paint);
  view.events.on('built', (id) => {
    if (id === store.selected) paint();
  });
  view.events.on('gone', (id) => {
    if (id === store.selected) paint();
  });
  new ResizeObserver(() => {
    const right = root.hidden ? 0 : Math.round(view.canvas.getBoundingClientRect().right - root.getBoundingClientRect().left);
    setInset(ctx, 'inspector', { right });
  }).observe(root);
  paint();

  return {
    root,
    focusName() {
      if (root.hidden) return;
      name.focus();
    },
  };
}
