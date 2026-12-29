import './materials.css';
import { MAP_ROLES, type MapRole, type MaterialPatch } from '../../../engine/scene/material';
import type { SceneObject } from '../../../engine/scene/types';
import { mediaThumbUrl, type Media } from '../../../io/api';
import { el, q, setAttr, setChecked, setClass, setDisabled, setHidden, setText, setValue } from '../../dom';
import { icon } from '../../icons';
import { t } from '../../i18n';
import { ContextMenu, type MenuRow } from '../../library/context-menu';
import type { Section, SectionHost } from '../panels/sections';
import { NumInput } from '../panels/num-input';
import { trimmed } from '../panels/numeric';
import { patchSceneEnvMap, setSceneEnvMap } from './env-map';
import { applyMaterial, applyMaterialMedia, mapsOfMedia } from './use';

const ROLE_LABEL: Record<MapRole, string> = { colorMap: 'Colour', normalMap: 'Normal', roughnessMap: 'Roughness', metalnessMap: 'Metalness' };
const PRESETS = 8;

let menu: ContextMenu | null = null;
const menuAt = (anchor: HTMLElement, rows: readonly MenuRow[]): void => {
  menu ??= new ContextMenu();
  const r = anchor.getBoundingClientRect();
  menu.open(r.left, r.bottom, rows, anchor);
};

async function fromLibrary(kinds: Media['kind'][], title: string): Promise<Media | null> {
  const { openLibraryPicker } = await import('../../library/library-modal');
  return (await openLibraryPicker({ kinds, max: 1, title }))[0] ?? null;
}

async function fromStarter(kinds: ('texture' | 'hdri')[], title: string): Promise<Media | null> {
  const { openStarterPicker } = await import('../../library/starter/starter-picker');
  return (await openStarterPicker({ kinds, max: 1, pick: true, title }))[0] ?? null;
}

function range(label: string, key: string): string {
  return `<label class="fc-sp-line fc-sp-range"><span class="fc-sp-flabel" data-en="${label}">${t(label)}</span><input type="range" min="0" max="1" step="0.01" data-k="${key}"><output class="fc-sp-readout"></output></label>`;
}

function numField(host: SectionHost, label: string, decimals: number, patch: (v: number) => MaterialPatch): NumInput {
  return new NumInput(
    { label, decimals },
    {
      type(v) {
        const o = host.object();
        if (o) host.run.preview(o.id, 'Change material', { material: patch(v) });
      },
      close: () => void host.run.close(),
      cancel: () => host.run.cancel(),
      history: (d) => host.history(d),
    },
  );
}

export function materialSection(host: SectionHost): Section {
  const slots = MAP_ROLES.map(
    (r) =>
      `<div class="fc-mt-slot" data-r="${r}"><button type="button" class="fc-mt-map" data-en-title="Choose a map" title="${t('Choose a map')}"><img alt="" hidden draggable="false"><span class="fc-mt-none">${icon('plus', 14)}</span></button>` +
      `<button type="button" class="fc-mt-clear" data-en-title="Clear" title="${t('Clear')}" aria-label="${t('Clear')}">${icon('close', 12)}</button>` +
      `<span class="fc-mt-cap" data-en="${ROLE_LABEL[r]}">${t(ROLE_LABEL[r])}</span></div>`,
  ).join('');
  const root = el(
    '<div class="fc-sp-stack fc-mt">' +
      `<div class="fc-sp-line"><span class="fc-sp-gl" data-en="Material">${t('Material')}</span><span class="fc-mt-links"><button type="button" class="fc-mt-more" data-k="patina" data-en="FormMaterials">${t('FormMaterials')}</button><button type="button" class="fc-mt-more" data-k="more" data-en="More materials">${t('More materials')}</button></span></div>` +
      `<div class="fc-mt-presets" role="group" aria-label="${t('Quick materials')}"></div>` +
      `<div class="fc-mt-maps">${slots}</div>` +
      `<div class="fc-sp-pair"><div class="fc-sp-field"><span class="fc-sp-flabel" data-en="Tiling X">${t('Tiling X')}</span><span data-slot="rx"></span></div><div class="fc-sp-field"><span class="fc-sp-flabel" data-en="Tiling Y">${t('Tiling Y')}</span><span data-slot="ry"></span></div></div>` +
      range('Metalness', 'metalness') + range('Roughness', 'roughness') + range('Opacity', 'opacity') +
      `<div class="fc-sp-pair"><div class="fc-sp-field"><span class="fc-sp-flabel" data-en="Glow colour">${t('Glow colour')}</span><label class="fc-sp-swatch" data-en-title="Glow colour" title="${t('Glow colour')}"><input type="color" data-k="emissive" aria-label="${t('Glow colour')}"></label></div>` +
      `<div class="fc-sp-field"><span class="fc-sp-flabel" data-en="Glow strength">${t('Glow strength')}</span><span data-slot="glow"></span></div></div>` +
      '</div>',
  );
  const presetBox = q(root, '.fc-mt-presets');
  const current = (): Readonly<SceneObject> | undefined => host.object();
  const mat = (): NonNullable<SceneObject['material']> => current()?.material ?? { metalness: 0, roughness: 1 };
  const repeat = (): [number, number] => mat().repeat ?? [1, 1];

  const rx = numField(host, 'Tiling X', 2, (v) => ({ repeat: [v, repeat()[1]] }));
  const ry = numField(host, 'Tiling Y', 2, (v) => ({ repeat: [repeat()[0], v] }));
  const glow = numField(host, 'Glow strength', 2, (v) => ({ emissive: mat().emissive ?? '#ffffff', emissiveStrength: v }));
  q(root, '[data-slot="rx"]').replaceWith(rx.el);
  q(root, '[data-slot="ry"]').replaceWith(ry.el);
  q(root, '[data-slot="glow"]').replaceWith(glow.el);

  const ranges = (['metalness', 'roughness', 'opacity'] as const).map((key) => {
    const input = q<HTMLInputElement>(root, `[data-k="${key}"]`);
    const out = input.parentElement?.querySelector('output') as HTMLElement;
    input.addEventListener('input', () => {
      const o = current();
      if (o) host.run.preview(o.id, 'Change material', { material: { [key]: Number(input.value) } });
    });
    for (const ev of ['change', 'pointerup', 'blur']) input.addEventListener(ev, () => void host.run.close());
    return { key, input, out };
  });
  const emissive = q<HTMLInputElement>(root, '[data-k="emissive"]');
  emissive.addEventListener('input', () => {
    const o = current();
    if (o) host.run.preview(o.id, 'Change material', { material: { emissive: emissive.value, emissiveStrength: mat().emissiveStrength || 1 } });
  });
  emissive.addEventListener('change', () => void host.run.close());

  const setMap = (role: MapRole, m: Media): void => {
    host.run.close();
    const maps = mapsOfMedia(m);
    applyMaterial(host.ctx, { [role]: maps[role] ?? { $media: m.id } });
  };
  for (const role of MAP_ROLES) {
    const slot = q(root, `[data-r="${role}"]`);
    const pick = q<HTMLButtonElement>(slot, '.fc-mt-map');
    pick.addEventListener('click', () =>
      menuAt(pick, [
        { id: 'lib', label: t('From the library'), icon: 'library', run: () => void fromLibrary(['image'], t('Choose a map')).then((m) => m && setMap(role, m)) },
        { id: 'starter', label: t('From the starter library'), icon: 'image', run: () => void fromStarter(['texture'], t('Choose a map')).then((m) => m && setMap(role, m)) },
      ]),
    );
    q(slot, '.fc-mt-clear').addEventListener('click', () => {
      host.run.close();
      applyMaterial(host.ctx, { [role]: null }, 'Clear map');
    });
  }
  q(root, '[data-k="more"]').addEventListener('click', () => {
    host.run.close();
    void fromStarter(['texture'], t('Choose a material')).then((m) => m && applyMaterialMedia(host.ctx, m));
  });

  q(root, '[data-k="patina"]').addEventListener('click', () => {
    host.run.close();
    void import('../patina').then((m) => m.openPatina('materials'));
  });

  let presetsAsked = false;
  const loadPresets = async (): Promise<void> => {
    presetsAsked = true;
    try {
      const { listStarter, starterThumbUrl } = await import('../../library/starter/api-starter');
      const page = await listStarter({ kinds: ['texture'], limit: PRESETS });
      for (const item of page.items.slice(0, PRESETS)) {
        const b = el<HTMLButtonElement>(`<button type="button" class="fc-mt-preset"><img alt="" draggable="false" loading="lazy"></button>`);
        b.title = item.name;
        setAttr(b, 'aria-label', item.name);
        q<HTMLImageElement>(b, 'img').src = starterThumbUrl(item.uid, 64);
        b.addEventListener('click', async () => {
          host.run.close();
          const { addToLibrary } = await import('../../library/starter/starter-use');
          const m = await addToLibrary(item, true);
          if (m) applyMaterialMedia(host.ctx, m);
        });
        presetBox.append(b);
      }
      setClass(presetBox, 'is-empty', presetBox.childElementCount === 0);
    } catch {
      setClass(presetBox, 'is-empty', true);
    }
  };

  return {
    el: root,
    kinds: ['shape', 'model'],
    refresh(o) {
      if (!presetsAsked) void loadPresets();
      const m = o.material ?? { metalness: 0, roughness: 1 };
      const off = o.locked;
      for (const role of MAP_ROLES) {
        const slot = q(root, `[data-r="${role}"]`);
        const img = q<HTMLImageElement>(slot, 'img');
        const id = m[role]?.$media ?? '';
        if (img.dataset.id !== id) {
          img.dataset.id = id;
          if (id) img.src = mediaThumbUrl(id, 96);
          else img.removeAttribute('src');
        }
        setHidden(img, !id);
        setHidden(q(slot, '.fc-mt-none'), !!id);
        setClass(q(slot, '.fc-mt-clear'), 'is-void', !id);
        setDisabled(q<HTMLButtonElement>(slot, '.fc-mt-map'), off);
        setDisabled(q<HTMLButtonElement>(slot, '.fc-mt-clear'), off || !id);
      }
      const r = m.repeat ?? [1, 1];
      rx.show(r[0]);
      ry.show(r[1]);
      glow.show(m.emissiveStrength ?? 0);
      for (const f of [rx, ry, glow]) f.setDisabled(off);
      for (const { key, input, out } of ranges) {
        const v = key === 'opacity' ? m.opacity ?? 1 : m[key];
        if (document.activeElement !== input) input.value = String(v);
        setText(out, trimmed(v, 2).toFixed(2));
        setDisabled(input, off);
      }
      if (!host.run.open) setValue(emissive, m.emissive ?? '#000000');
      setDisabled(emissive, off);
      setDisabled(q<HTMLButtonElement>(root, '[data-k="more"]'), off);
      setDisabled(q<HTMLButtonElement>(root, '[data-k="patina"]'), off);
      for (const b of Array.from(presetBox.querySelectorAll('button'))) setDisabled(b as HTMLButtonElement, off);
    },
  };
}

export function environmentSection(host: SectionHost): Section {
  const root = el(
    '<div class="fc-sp-stack fc-mt">' +
      `<div class="fc-sp-line"><span class="fc-sp-gl" data-en="Environment">${t('Environment')}</span><span class="fc-mt-envname" data-k="name"></span></div>` +
      '<p class="fc-mt-note" data-k="note"></p>' +
      `<div class="fc-sp-pair"><button class="fc-sp-btn" type="button" data-k="choose" data-en="Choose image">${t('Choose image')}</button><button class="fc-sp-btn" type="button" data-k="clear" data-en="Remove">${t('Remove')}</button></div>` +
      `<div class="fc-sp-pair"><div class="fc-sp-field"><span class="fc-sp-flabel" data-en="Light strength">${t('Light strength')}</span><span data-slot="k"></span></div><div class="fc-sp-field"><span class="fc-sp-flabel" data-en="Turn">${t('Turn')}</span><span data-slot="rot"></span></div></div>` +
      `<div class="fc-sp-line"><label class="fc-sp-switch"><input type="checkbox" data-k="bg"><span class="fc-sp-switch-track"></span><span data-en="Show as background">${t('Show as background')}</span></label></div>` +
      '</div>',
  );
  const { ctx } = host;
  const name = q(root, '[data-k="name"]');
  const note = q(root, '[data-k="note"]');
  const choose = q<HTMLButtonElement>(root, '[data-k="choose"]');
  const clear = q<HTMLButtonElement>(root, '[data-k="clear"]');
  const bg = q<HTMLInputElement>(root, '[data-k="bg"]');
  const hooks = (apply: (v: number) => void) => ({ type: apply, close: () => undefined, cancel: () => undefined, history: (d: 'undo' | 'redo') => host.history(d) });
  const k = new NumInput({ label: 'Light strength', decimals: 2 }, hooks((v) => void patchSceneEnvMap(ctx, { intensity: v })));
  const rot = new NumInput({ label: 'Turn', decimals: 0 }, hooks((v) => void patchSceneEnvMap(ctx, { rotation: v })));
  q(root, '[data-slot="k"]').replaceWith(k.el);
  q(root, '[data-slot="rot"]').replaceWith(rot.el);
  const use = (m: Media | null, file?: string): void => {
    if (m) void setSceneEnvMap(ctx, m.id, file ?? m.name);
  };
  choose.addEventListener('click', () =>
    menuAt(choose, [
      { id: 'lib', label: t('From the library'), icon: 'library', run: () => void fromLibrary(['image', 'other'], t('Choose an environment image')).then((m) => use(m)) },
      { id: 'starter', label: t('From the starter library'), icon: 'image', run: () => void fromStarter(['hdri'], t('Choose an environment image')).then((m) => use(m)) },
    ]),
  );
  clear.addEventListener('click', () => void ctx.store.setEnvMap(null));
  bg.addEventListener('change', () => void patchSceneEnvMap(ctx, { background: bg.checked }));

  const section: Section = {
    el: root,
    kinds: ['camera'],
    refresh() {
      const map = ctx.store.doc.envMap ?? null;
      setText(name, map ? map.name : t('None'));
      setText(note, !map ? t('Light the scene with an HDRI or a panorama image.') : map.hdr ? t('HDR image: lights the scene in full range.') : t('Tone-mapped image: works as a background and lights the scene approximately. An .hdr file lights it correctly.'));
      k.show(map?.intensity ?? 1);
      rot.show(map?.rotation ?? 0);
      setChecked(bg, map?.background ?? true);
      for (const f of [k, rot]) f.setDisabled(!map);
      setDisabled(bg, !map);
      setDisabled(clear, !map);
    },
  };
  ctx.store.on('env', (keys) => {
    if (keys.includes('envMap') && !root.hidden) section.refresh(host.object() as SceneObject);
  });
  return section;
}
