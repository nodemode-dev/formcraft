import '../../../styles/scene-character.css';
import * as THREE from 'three';
import { characterOf, MAX_WORN, partsOf, type PartLooks } from '../../../engine/scene/character';
import type { SceneObject } from '../../../engine/scene/types';
import { fitGarment, formFabricState, keepPattern, readEllie, removeGarment, type EllieGarment, type Garment } from '../../../io/api-bodies';
import { ApiError } from '../../../io/api';
import { confirmAction } from '../../dialogs';
import { el, escapeHtml, patchList, q, setAttr, setClass, setDisabled, setHidden, setHtml, setText } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import { isShaping, onShaping, shapeCharacter, wantedCharacter } from '../figure/bake';
import { figureStore } from '../figure/state';
import { attachToBone, detach, holderOf } from '../hand';
import { fromLibrary } from '../presets/sources';
import { boneChoices, boneTitle } from '../rig/bones';
import type { Section, SectionHost } from './sections';

const STAGE: Record<string, string> = {
  body: 'Sending the body...',
  asking: 'FormFabric may ask you to allow this.',
  draping: 'FormFabric is draping the cloth...',
  bringing: 'Bringing the garment back...',
};
const PATTERN = 'pattern';
const ELLIE = 'ellie';

export function wearSection(host: SectionHost): Section {
  const { ctx } = host;
  const root = el(
    '<div class="fc-sp-stack fc-fig">' +
      `<div class="fc-sp-line"><span class="fc-sp-gl" data-en="Wearing">${t('Wearing')}</span></div>` +
      `<div class="fc-fig-list fc-fig-wear"></div>` +
      `<select class="fc-select" data-k="put" aria-label="${t('Put on a garment')}"></select>` +
      `<button type="button" class="fc-fig-fold" data-k="more" aria-expanded="false">${icon('chevronRight', 14)}<span data-en="Fit a garment in FormFabric">${t('Fit a garment in FormFabric')}</span></button>` +
      '<div class="fc-sp-stack fc-fig-body fc-fig-fit" hidden>' +
      `<select class="fc-select" data-k="what" aria-label="${t('Garment')}"></select>` +
      '<input type="file" accept=".ffbrc" hidden>' +
      `<input class="fc-sp-search" data-k="name" type="text" maxlength="60" spellcheck="false" autocomplete="off" placeholder="${t('Name')}" aria-label="${t('Name')}">` +
      `<div class="fc-sp-line"><span class="fc-fig-note" role="status"></span><button type="button" class="fc-sp-btn" data-k="fit" data-en="Fit">${t('Fit')}</button></div>` +
      '<div class="fc-fig-own"></div></div>' +
      `<div class="fc-sp-pair"><select class="fc-select" data-k="bone" aria-label="${t('Bone')}"></select>` +
      `<button type="button" class="fc-sp-btn" data-k="accessory" data-en="Add accessory" title="${t('Pick a model in the library and fix it to this bone')}">${t('Add accessory')}</button></div>` +
      '</div>',
  );
  const list = q(root, '.fc-fig-wear');
  const put = q<HTMLSelectElement>(root, '[data-k="put"]');
  const more = q<HTMLButtonElement>(root, '[data-k="more"]');
  const box = q(root, '.fc-fig-fit');
  const what = q<HTMLSelectElement>(root, '[data-k="what"]');
  const file = q<HTMLInputElement>(root, 'input[type="file"]');
  const name = q<HTMLInputElement>(root, '[data-k="name"]');
  const note = q(root, '.fc-fig-note');
  const fit = q<HTMLButtonElement>(root, '[data-k="fit"]');
  const own = q(root, '.fc-fig-own');
  const bone = q<HTMLSelectElement>(root, '[data-k="bone"]');
  const accessory = q<HTMLButtonElement>(root, '[data-k="accessory"]');
  let pattern: File | null = null;
  let message = '';
  let wantBone = 'Head';

  const garments = (): Garment[] => figureStore.snapshot.status?.garments ?? [];
  const again = (): void => {
    const o = host.object();
    if (o && !root.hidden) refresh(o);
  };
  const say = (text: string): void => {
    message = text;
    setText(note, text);
    setAttr(note, 'title', text);
  };
  const wear = (change: (worn: string[]) => string[], label: string): void => {
    const o = host.object();
    const now = o && wantedCharacter(ctx, o.id);
    if (o && !o.locked && now) void shapeCharacter(ctx, o.id, { wear: change(now.wear) }, label);
  };

  put.addEventListener('change', () => {
    const id = put.value;
    if (id) wear((worn) => [...worn.filter((g) => g !== id), id], 'Put on garment');
  });
  list.addEventListener('click', (e) => {
    const row = (e.target instanceof Element ? e.target : null)?.closest<HTMLElement>('[data-act="off"]')?.closest<HTMLElement>('.fc-fig-row');
    const key = row?.dataset.key ?? '';
    if (key.startsWith('garment:')) wear((worn) => worn.filter((g) => `garment:${g}` !== key), 'Take off garment');
    else if (key.startsWith('object:')) detach(ctx, key.slice(7));
    else if (key.startsWith('ellie:')) swap(key.slice(6));
  });

  let hers: EllieGarment[] = [];
  const partsOfHers = (id: string, garment: EllieGarment): string[] => {
    const names = new Set(garment.parts.map((n) => THREE.PropertyBinding.sanitizeNodeName(n)));
    return (ctx.view.builtFor(id)?.parts ?? []).filter((p) => names.has(p.key)).map((p) => p.key);
  };
  const hidden = (looks: PartLooks, keys: readonly string[]): boolean => keys.length > 0 && keys.every((k) => looks[k]?.visible === false);
  const swap = (id: string): void => {
    const o = host.object();
    const garment = hers.find((g) => g.id === id);
    if (!o || o.locked || !garment) return;
    const looks = partsOf(o);
    const keys = partsOfHers(o.id, garment);
    const on = hidden(looks, keys);
    const parts = { ...looks };
    for (const k of keys) parts[k] = { ...parts[k], visible: on };
    ctx.store.update(o.id, { data: { parts } }, { label: t(on ? 'Put on garment' : 'Take off garment') });
  };
  more.addEventListener('click', () => {
    const on = box.hidden;
    setHidden(box, !on);
    setAttr(more, 'aria-expanded', String(on));
    if (on) void look();
  });
  what.addEventListener('change', () => {
    if (what.value === PATTERN) file.click();
    else pattern = null;
  });
  file.addEventListener('change', () => {
    pattern = file.files?.[0] ?? null;
    file.value = '';
    if (pattern && !name.value.trim()) name.value = pattern.name.replace(/\.ffbrc$/i, '');
    if (pattern) say(pattern.name);
  });
  name.addEventListener('keydown', (e) => e.stopPropagation());
  bone.addEventListener('change', () => {
    wantBone = bone.value;
  });

  async function look(): Promise<void> {
    try {
      const { open } = await formFabricState();
      if (!message || !fit.disabled) say(t(open ? 'FormFabric is open.' : 'Open FormFabric on this computer first.'));
    } catch {
      say('');
    }
  }

  fit.addEventListener('click', () => void start(false));
  async function start(replace: boolean): Promise<void> {
    const o = host.object();
    const now = o && wantedCharacter(ctx, o.id);
    if (!o || !now) return;
    if (what.value === PATTERN && !pattern) {
      file.click();
      return;
    }
    const target = o.id;
    setDisabled(fit, true);
    say(t('Asking FormFabric...'));
    try {
      const token = pattern && what.value === PATTERN ? await keepPattern(pattern) : null;
      const garment = await figureStore.fit(
        () => fitGarment({ base: now.base, sliders: now.sliders, name: name.value.trim(), sample: token ? null : what.value, pattern: token, replace }),
        (stage) => say(t(STAGE[stage] ?? 'Working...')),
      );
      say(t('Done.'));
      name.value = '';
      const worn = wantedCharacter(ctx, target)?.wear;
      if (worn && ctx.store.object(target)) await shapeCharacter(ctx, target, { wear: [...worn, garment] }, 'Put on garment');
    } catch (err) {
      if (err instanceof ApiError && err.code === 'formfabric_has_project' && !replace) {
        say('');
        const ok = await confirmAction(t('Replace the project in FormFabric?'), t(err.message), t('Replace it'), true);
        if (ok) {
          await start(true);
          return;
        }
      } else say(err instanceof Error ? err.message : t('The garment could not be fitted.'));
    } finally {
      again();
    }
  }

  own.addEventListener('click', (e) => {
    const id = (e.target instanceof Element ? e.target : null)?.closest<HTMLElement>('[data-own]')?.dataset.own;
    if (id) void removeGarment(id).then(() => figureStore.refresh());
  });
  accessory.addEventListener('click', () => {
    const o = host.object();
    if (!o) return;
    const at = bone.value;
    void (async () => {
      let last = '';
      for (const id of await fromLibrary(ctx)) {
        if (!(await ctx.view.whenBuilt(id))) continue;
        const done = await attachToBone(ctx, id, o.id, at, true);
        if (done === 'done') last = id;
        else ctx.toast(t('That could not be fixed to the bone.'), 'warning', { key: 'scene-attach' });
      }
      if (!last) return;
      ctx.store.select(last);
      ctx.toast(t('It follows the bone. To move it, drag it where it belongs, then press Attach.'), 'info', { key: 'scene-attach' });
    })();
  });
  onShaping(again);
  figureStore.on(again);
  for (const event of ['added', 'removed'] as const) ctx.store.on(event, again);
  ctx.store.on('changed', (id, keys) => {
    if (keys.includes('data') && id !== host.object()?.id) again();
  });

  function refresh(o: Readonly<SceneObject>): void {
    const made = characterOf(o);
    const info = ctx.view.builtFor(o.id)?.skinned ?? null;
    const carried = ctx.store.doc.objects.filter((x) => holderOf(x)?.of === o.id);
    const wearable = !!made && !!info;
    setHidden(root, !wearable);
    if (!wearable) return;
    figureStore.start();
    const { status } = figureStore.snapshot;
    const now = wantedCharacter(ctx, o.id) ?? made;
    const all = garments();
    const can = !!status?.available && !!figureStore.base(now.base)?.installed && !o.locked;
    const work = isShaping(o.id);
    interface Row {
      key: string;
      name: string;
      detail: string;
    }
    const ellie = now.base === ELLIE;
    if (ellie && !hers.length) void readEllie().then((found) => { hers = found.garments; again(); }, () => undefined);
    for (const node of [put, more]) setHidden(node, ellie);
    if (ellie) setHidden(box, true);
    const looks = partsOf(o);
    const rows: Row[] = [
      ...(ellie ? hers.map((g) => ({ key: `ellie:${g.id}`, name: t(g.name), detail: hidden(looks, partsOfHers(o.id, g)) ? t('Off') : '' })) : []),
      ...now.wear.map((id) => {
        const g = all.find((x) => x.id === id);
        const detail = !g ? t('Not on this computer') : g.bases.includes(now.base) ? '' : t('Not fitted to this base');
        return { key: `garment:${id}`, name: g ? t(g.name) : id, detail };
      }),
      ...carried.map((x) => ({ key: `object:${x.id}`, name: x.name, detail: boneTitle(holderOf(x)?.bone ?? '') })),
    ];
    setHidden(list, rows.length === 0);
    patchList(list, rows, {
      key: (r) => r.key,
      create: (r) => {
        const row = el(`<div class="fc-fig-row fc-fig-worn"><span class="fc-fig-name"></span><span class="fc-fig-detail2"></span><button type="button" class="fc-sp-act" data-act="off">${icon('close', 14)}</button></div>`);
        row.dataset.key = r.key;
        paint(row, r);
        return row;
      },
      update: paint,
    });
    function paint(row: HTMLElement, r: Row): void {
      const garment = r.key.startsWith('garment:');
      const own = r.key.startsWith('ellie:');
      const off = q<HTMLButtonElement>(row, '[data-act="off"]');
      const label = t(own && r.detail ? 'Put on' : garment || own ? 'Take off' : 'Detach');
      setHtml(off, icon(own ? 'eye' : 'close', 14), own ? 'eye' : 'close');
      setClass(row, 'is-off', own && !!r.detail);
      setText(q(row, '.fc-fig-name'), r.name);
      setText(q(row, '.fc-fig-detail2'), r.detail);
      setAttr(off, 'title', label);
      setAttr(off, 'aria-label', `${label} ${r.name}`);
      setDisabled(off, garment ? !can : o.locked);
    }
    const free = all.filter((g) => !now.wear.includes(g.id) && g.bases.includes(now.base));
    setHtml(
      put,
      `<option value="">${escapeHtml(t('Put on...'))}</option>` + free.map((g) => `<option value="${escapeHtml(g.id)}">${escapeHtml(t(g.name))}</option>`).join(''),
      `${document.documentElement.lang}:${free.map((g) => g.id).join('|')}`,
    );
    put.value = '';
    setDisabled(put, !can || !free.length || now.wear.length >= MAX_WORN);
    const samples = status?.samples ?? [];
    const kept = what.value;
    setHtml(
      what,
      samples.map((s) => `<option value="${escapeHtml(s.id)}">${escapeHtml(t(s.name))} · ${escapeHtml(t('drafted for this body'))}</option>`).join('') + `<option value="${PATTERN}">${escapeHtml(t('A FormFabric project (.ffbrc)...'))}</option>`,
      `${document.documentElement.lang}:${samples.map((s) => s.id).join('|')}`,
    );
    if (kept) what.value = kept;
    setDisabled(fit, !can || work || figureStore.fitting);
    const mine = all.filter((g) => g.own);
    setHidden(own, mine.length === 0);
    patchList(own, mine, {
      key: (g) => g.id,
      create: (g) => {
        const row = el(`<div class="fc-fig-row fc-fig-worn"><span class="fc-fig-name"></span><span class="fc-fig-detail2"></span><button type="button" class="fc-sp-act">${icon('trash', 14)}</button></div>`);
        const button = q<HTMLButtonElement>(row, 'button');
        button.dataset.own = g.id;
        setText(q(row, '.fc-fig-name'), g.name);
        setAttr(button, 'aria-label', `${t('Delete from this computer')}: ${g.name}`);
        setAttr(button, 'title', t('Delete from this computer'));
        return row;
      },
      update: (row, g) => setDisabled(q<HTMLButtonElement>(row, 'button'), now.wear.includes(g.id)),
    });
    const choices = info ? boneChoices(info) : [];
    setHtml(bone, choices.map((c) => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.label)}</option>`).join(''), choices.map((c) => c.name).join('|') || 'none');
    bone.value = choices.some((c) => c.name === wantBone) ? wantBone : (choices[0]?.name ?? '');
    setDisabled(bone, o.locked);
    setDisabled(accessory, o.locked || !choices.length);
  }

  return { el: root, kinds: ['model'], refresh };
}
