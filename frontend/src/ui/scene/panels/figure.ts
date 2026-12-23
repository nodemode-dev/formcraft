import '../../../styles/scene-character.css';
import { characterOf, type CharacterData } from '../../../engine/scene/character';
import type { SceneObject } from '../../../engine/scene/types';
import type { BodySlider } from '../../../io/api-bodies';
import { el, escapeHtml, q, setAttr, setClass, setDisabled, setHidden, setText, setTitle, setValue } from '../../dom';
import { t } from '../../i18n';
import { isShaping, onBase, onShaping, shapeCharacter, wantedCharacter } from '../figure/bake';
import { BodyPackRow } from '../figure/pack-row';
import { figureStore } from '../figure/state';
import { chips, features, fold, type Feature } from './features';
import type { Section, SectionHost } from './sections';

type Field = 'sliders' | 'look' | 'hair';

interface Row {
  field: Field;
  def: Pick<BodySlider, 'id' | 'name' | 'min' | 'max' | 'default' | 'low' | 'high' | 'hint'> & { unit?: string };
  id: string;
  root: HTMLElement;
  input: HTMLInputElement;
  num: HTMLInputElement;
}

const LABELS: Record<Field, string> = { sliders: 'Shape body', look: 'Change skin', hair: 'Change hair colour' };
const shown = (v: number): string => String(Math.round(v));
const valueOf = (now: CharacterData, r: Row): number => (now[r.field] as Record<string, number | undefined>)[r.id] ?? r.def.default;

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
  let swatches: ReturnType<typeof chips> | null = null;
  let parts: Feature[] = [];
  let boxes = new Map<string, HTMLElement>();
  const open = new Set(['head-model', 'hair', 'eyes', 'skin', 'body']);

  const current = (): CharacterData | null => {
    const o = host.object();
    return o ? wantedCharacter(host.ctx, o.id) : null;
  };
  const send = (field: Field, values: object, label: string): void => {
    const o = host.object();
    if (o && !o.locked) void shapeCharacter(host.ctx, o.id, { [field]: values }, label);
  };
  const commit = (r: Row, value: number): void => {
    const o = host.object();
    const now = o && wantedCharacter(host.ctx, o.id);
    if (!now || !Number.isFinite(value)) return;
    const v = Math.min(r.def.max, Math.max(r.def.min, Math.round(value)));
    const values = { ...now[r.field] } as Record<string, unknown>;
    if (v === r.def.default && !r.id.includes('.')) delete values[r.id];
    else values[r.id] = v;
    if (valueOf(now, r) === v) {
      refresh(o);
      return;
    }
    send(r.field, values, LABELS[r.field]);
  };

  function build(): void {
    const table = figureStore.snapshot.sliders;
    const key = table ? `${document.documentElement.lang}:${table.sliders.length}:${table.styles.length}` : '';
    if (key === built) return;
    built = key;
    groups.textContent = '';
    rows = [];
    swatches = null;
    parts = [];
    if (!table) return;
    parts = features(table, current, (change, label) => {
      const o = host.object();
      if (o && !o.locked) void shapeCharacter(host.ctx, o.id, change, label);
    });
    boxes = new Map();
    for (const g of [parts[0], parts[1], parts[2], { id: 'skin', name: 'Skin' }, ...table.groups]) {
      const box = el(fold(g.id, g.name, open.has(g.id)));
      const press = q<HTMLButtonElement>(box, '.fc-fig-fold');
      const body = q(box, '.fc-fig-body');
      setHidden(body, !open.has(g.id));
      press.addEventListener('click', () => {
        const on = !open.has(g.id);
        if (on) open.add(g.id);
        else open.delete(g.id);
        setAttr(press, 'aria-expanded', String(on));
        setHidden(body, !on);
      });
      boxes.set(g.id, box);
      groups.append(box);
      body.append(...(parts.find((p) => p.id === g.id)?.nodes ?? []));
      const skin = g.id === 'skin';
      if (skin) {
        swatches = chips('Skin presets', table.looks.presets, (id) => {
          const preset = table.looks.presets.find((p) => p.id === id);
          if (preset) send('look', { ...preset.look }, 'Change skin');
        });
        body.append(swatches.node);
      }
      const field: Field = skin ? 'look' : g.id === 'hair' ? 'hair' : 'sliders';
      for (const def of skin ? table.looks.sliders : field === 'hair' ? table.looks.hair.sliders : table.sliders.filter((s) => s.group === g.id)) {
        const r = make(def, field);
        rows.push(r);
        body.append(r.root);
      }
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
    const now = current();
    if (!o || o.locked || !now) return;
    void shapeCharacter(host.ctx, o.id, onBase(now, base.value), 'Change character base');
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
    row.follow(chosen?.needs ?? chosen?.pack ?? 'meshes');
    build();
    setHidden(groups, !can);
    if (chosen) {
      for (const [id, box] of boxes) {
        const part = parts.find((p) => p.id === id);
        setHidden(box, part ? !part.shown(chosen) : id === 'skin' ? !chosen.made : !chosen.sliders);
      }
      for (const part of parts) part.paint(now, chosen, o.locked);
    }
    setHidden(reset, !chosen?.sliders);
    const work = isShaping(o.id);
    setText(busy, work ? t('Updating...') : '');
    setDisabled(base, o.locked || !status?.available);
    setDisabled(reset, o.locked || !can || Object.keys(now.sliders).length === 0);
    for (const r of rows) {
      const v = valueOf(now, r);
      if (r.field === 'hair') setHidden(r.root, !chosen?.made);
      if (drag !== r) {
        r.input.value = String(v);
        r.num.dataset.good = shown(v);
        if (document.activeElement !== r.num) setValue(r.num, shown(v));
      }
      setDisabled(r.input, o.locked);
      setDisabled(r.num, o.locked);
      setClass(r.root, 'is-set', v !== r.def.default);
    }
    const looks = figureStore.snapshot.sliders?.looks;
    swatches?.mark((id) => {
      const look = looks?.presets.find((p) => p.id === id)?.look;
      return !!look && !!looks && looks.sliders.every((s) => (now.look[s.id] ?? s.default) === (look[s.id] ?? s.default));
    }, o.locked);
    setTitle(base, t(chosen?.description ?? ''));
  }

  return { el: root, kinds: ['model'], refresh };
}
