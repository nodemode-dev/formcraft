import '../../../styles/scene-character.css';
import { characterOf } from '../../../engine/scene/character';
import type { SceneObject } from '../../../engine/scene/types';
import type { BodySlider } from '../../../io/api-bodies';
import { el, escapeHtml, q, setAttr, setClass, setDisabled, setHidden, setStyleVar, setText, setTitle, setValue } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import { isShaping, onShaping, shapeCharacter, wantedCharacter } from '../figure/bake';
import { BodyPackRow } from '../figure/pack-row';
import { figureStore } from '../figure/state';
import type { Section, SectionHost } from './sections';

type Field = 'sliders' | 'look';

interface Row {
  field: Field;
  def: Pick<BodySlider, 'id' | 'name' | 'min' | 'max' | 'default' | 'low' | 'high' | 'hint'> & { unit?: string };
  id: string;
  root: HTMLElement;
  input: HTMLInputElement;
  num: HTMLInputElement;
}

const shown = (v: number): string => String(Math.round(v));

export function figureSection(host: SectionHost): Section {
  const root = el(
    '<div class="fc-sp-stack fc-fig">' +
      `<div class="fc-sp-line"><span class="fc-sp-gl" data-en="Character">${t('Character')}</span><span class="fc-fig-busy" role="status"></span>` +
      `<button type="button" class="fc-fig-link" data-k="reset" data-en="Reset body">${t('Reset body')}</button></div>` +
      `<label class="fc-sp-field"><span class="fc-sp-flabel" data-en="Base">${t('Base')}</span><select class="fc-select" data-k="base"></select></label>` +
      '<div class="fc-fig-pack"></div><div class="fc-fig-groups"></div>' +
      `<div class="fc-sp-pair"><button type="button" class="fc-sp-btn" data-k="glb" data-en="Export GLB" title="${t('One GLB with the skeleton, clothes, face shapes and the motion on the timeline')}">${t('Export GLB')}</button>` +
      `<button type="button" class="fc-sp-btn" data-k="shot" data-en="Send to FormShot" title="${t('Send this character as posed now, with what it carries, to FormShot on this computer')}">${t('Send to FormShot')}</button></div></div>`,
  );
  q<HTMLButtonElement>(root, '[data-k="glb"]').addEventListener('click', () => {
    const id = host.object()?.id;
    if (id) void import('../output/glb').then((m) => m.exportSelected(host.ctx, id));
  });
  q<HTMLButtonElement>(root, '[data-k="shot"]').addEventListener('click', () => {
    const id = host.object()?.id;
    if (id) void import('../output/formshot').then((m) => m.sendFromWindow(host.ctx, id));
  });
  const base = q<HTMLSelectElement>(root, '[data-k="base"]');
  const reset = q<HTMLButtonElement>(root, '[data-k="reset"]');
  const busy = q(root, '.fc-fig-busy');
  const packs = q(root, '.fc-fig-pack');
  const groups = q(root, '.fc-fig-groups');
  const row = new BodyPackRow('bodies');
  packs.append(row.root);
  let rows: Row[] = [];
  let built = '';
  let drag: Row | null = null;
  let swatches: HTMLButtonElement[] = [];
  const open = new Set(['skin', 'body']);

  const send = (field: Field, values: Record<string, number>, label: string): void => {
    const o = host.object();
    if (o && !o.locked) void shapeCharacter(host.ctx, o.id, { [field]: values }, label);
  };
  const commit = (r: Row, value: number): void => {
    const o = host.object();
    const now = o && wantedCharacter(host.ctx, o.id);
    if (!now || !Number.isFinite(value)) return;
    const v = Math.min(r.def.max, Math.max(r.def.min, Math.round(value)));
    const values = { ...now[r.field] };
    if (v === r.def.default && !r.id.includes('.')) delete values[r.id];
    else values[r.id] = v;
    if ((now[r.field][r.id] ?? r.def.default) === v) {
      refresh(o);
      return;
    }
    send(r.field, values, r.field === 'look' ? 'Change skin' : 'Shape body');
  };

  function build(): void {
    const table = figureStore.snapshot.sliders;
    const key = table ? `${document.documentElement.lang}:${table.sliders.length}` : '';
    if (key === built) return;
    built = key;
    groups.textContent = '';
    rows = [];
    swatches = [];
    if (!table) return;
    for (const g of [{ id: 'skin', name: 'Skin' }, ...table.groups]) {
      const box = el(
        `<div class="fc-fig-group"><button type="button" class="fc-fig-fold" aria-expanded="${open.has(g.id)}">${icon('chevronRight', 14)}<span data-en="${escapeHtml(g.name)}">${escapeHtml(t(g.name))}</span></button><div class="fc-sp-stack fc-fig-body"></div></div>`,
      );
      const fold = q<HTMLButtonElement>(box, '.fc-fig-fold');
      const body = q(box, '.fc-fig-body');
      setHidden(body, !open.has(g.id));
      fold.addEventListener('click', () => {
        const on = !open.has(g.id);
        if (on) open.add(g.id);
        else open.delete(g.id);
        setAttr(fold, 'aria-expanded', String(on));
        setHidden(body, !on);
      });
      const skin = g.id === 'skin';
      if (skin) {
        const presets = el(`<div class="fc-fig-skins" role="group" aria-label="${escapeHtml(t('Skin presets'))}"></div>`);
        for (const preset of table.looks.presets) {
          const chip = el<HTMLButtonElement>(`<button type="button" class="fc-fig-skin" title="${escapeHtml(t(preset.name))}" aria-label="${escapeHtml(t(preset.name))}"><i></i></button>`);
          setStyleVar(q(chip, 'i'), '--fc-fig-skin', preset.color);
          chip.dataset.look = JSON.stringify(preset.look);
          chip.addEventListener('click', () => send('look', { ...preset.look }, 'Change skin'));
          swatches.push(chip);
          presets.append(chip);
        }
        body.append(presets);
      }
      for (const def of skin ? table.looks.sliders : table.sliders.filter((s) => s.group === g.id)) {
        const r = make(def, skin ? 'look' : 'sliders');
        rows.push(r);
        body.append(r.root);
      }
      groups.append(box);
    }
  }

  function make(def: Row['def'], field: Field): Row {
    const ends = def.low || def.high ? ` (${t(def.low)} / ${t(def.high)})` : '';
    const node = el(
      `<div class="fc-sp-range fc-fig-slide" title="${escapeHtml(t(def.hint) + ends)}"><span class="fc-sp-flabel" data-en="${escapeHtml(def.name)}">${escapeHtml(t(def.name))}</span>` +
        `<input type="range" min="${def.min}" max="${def.max}" step="1" aria-label="${escapeHtml(t(def.name))}">` +
        `<input class="fc-fig-num" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" aria-label="${escapeHtml(t(def.name))}"><span class="fc-fig-unit">${escapeHtml(t(def.unit ?? ''))}</span></div>`,
    );
    const input = q<HTMLInputElement>(node, 'input[type="range"]');
    const num = q<HTMLInputElement>(node, '.fc-fig-num');
    const r: Row = { field, def, id: def.id, root: node, input, num };
    input.addEventListener('input', () => {
      drag = r;
      num.value = shown(Number(input.value));
    });
    input.addEventListener('change', () => {
      drag = null;
      commit(r, Number(input.value));
    });
    input.addEventListener('dblclick', () => commit(r, def.default));
    num.addEventListener('focus', () => num.select());
    num.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') num.blur();
      if (e.key === 'Escape') {
        num.value = num.dataset.good ?? '';
        num.blur();
      }
    });
    num.addEventListener('change', () => {
      const v = Number(num.value.trim().replace(',', '.'));
      if (num.value.trim() && Number.isFinite(v)) commit(r, v);
      else num.value = num.dataset.good ?? '';
    });
    return r;
  }

  base.addEventListener('change', () => {
    const o = host.object();
    if (!o || o.locked) return;
    void shapeCharacter(host.ctx, o.id, { base: base.value }, 'Change character base');
  });
  reset.addEventListener('click', () => send('sliders', {}, 'Reset body'));

  const again = (): void => {
    const o = host.object();
    if (o && !root.hidden) refresh(o);
  };
  onShaping(again);
  figureStore.on(again);

  function refresh(o: Readonly<SceneObject>): void {
    const now = wantedCharacter(host.ctx, o.id);
    setHidden(root, !characterOf(o));
    if (!now) return;
    figureStore.start();
    const { status } = figureStore.snapshot;
    const known = status?.bases ?? [];
    const options = known.some((b) => b.id === now.base) ? known : [...known, { id: now.base, name: now.base, installed: false }];
    const key = options.map((b) => `${b.id}:${b.installed}`).join('|');
    if (base.dataset.key !== key) {
      base.dataset.key = key;
      base.innerHTML = options.map((b) => `<option value="${escapeHtml(b.id)}">${escapeHtml(b.name)}</option>`).join('');
    }
    for (const option of Array.from(base.options)) option.disabled = !known.find((b) => b.id === option.value)?.installed && option.value !== now.base;
    setValue(base, now.base);
    const chosen = figureStore.base(now.base);
    const can = !!status?.available && !!chosen?.installed;
    setHidden(packs, !status || can);
    build();
    setHidden(groups, !can || !chosen?.sliders);
    const work = isShaping(o.id);
    setText(busy, work ? t('Updating...') : '');
    setDisabled(base, o.locked || !status?.available);
    setDisabled(reset, o.locked || !can || Object.keys(now.sliders).length === 0);
    for (const r of rows) {
      const v = now[r.field][r.id] ?? r.def.default;
      if (drag !== r) {
        r.input.value = String(v);
        r.num.dataset.good = shown(v);
        if (document.activeElement !== r.num) setValue(r.num, shown(v));
      }
      setDisabled(r.input, o.locked);
      setDisabled(r.num, o.locked);
      setClass(r.root, 'is-set', v !== r.def.default);
    }
    const looks = figureStore.snapshot.sliders?.looks.sliders ?? [];
    for (const chip of swatches) {
      const look = JSON.parse(chip.dataset.look ?? '{}') as Record<string, number>;
      setAttr(chip, 'aria-pressed', String(looks.every((s) => (now.look[s.id] ?? s.default) === (look[s.id] ?? s.default))));
      setDisabled(chip, o.locked);
    }
    setTitle(base, t(chosen?.description ?? ''));
  }

  return { el: root, kinds: ['model'], refresh };
}
