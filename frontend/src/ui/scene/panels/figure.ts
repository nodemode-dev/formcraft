import '../../../styles/scene-character.css';
import { characterOf } from '../../../engine/scene/character';
import type { SceneObject } from '../../../engine/scene/types';
import type { BodySlider } from '../../../io/api-bodies';
import { el, escapeHtml, q, setAttr, setClass, setDisabled, setHidden, setText, setTitle, setValue } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import { isShaping, onShaping, shapeCharacter, wantedCharacter } from '../figure/bake';
import { BodyPackRow } from '../figure/pack-row';
import { figureStore } from '../figure/state';
import type { Section, SectionHost } from './sections';

interface Row {
  def: BodySlider;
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
      '<div class="fc-fig-pack"></div><div class="fc-fig-groups"></div></div>',
  );
  const base = q<HTMLSelectElement>(root, '[data-k="base"]');
  const reset = q<HTMLButtonElement>(root, '[data-k="reset"]');
  const busy = q(root, '.fc-fig-busy');
  const packs = q(root, '.fc-fig-pack');
  const groups = q(root, '.fc-fig-groups');
  const row = new BodyPackRow('bodies');
  packs.append(row.root);
  let rows: Row[] = [];
  let built = '';
  let drag: string | null = null;
  const open = new Set(['body']);

  const send = (sliders: Record<string, number>, label: string): void => {
    const o = host.object();
    if (o && !o.locked) void shapeCharacter(host.ctx, o.id, { sliders }, label);
  };
  const commit = (r: Row, value: number): void => {
    const o = host.object();
    const now = o && wantedCharacter(host.ctx, o.id);
    if (!now || !Number.isFinite(value)) return;
    const v = Math.min(r.def.max, Math.max(r.def.min, Math.round(value)));
    const sliders = { ...now.sliders };
    if (v === r.def.default && !r.id.includes('.')) delete sliders[r.id];
    else sliders[r.id] = v;
    if ((now.sliders[r.id] ?? r.def.default) === v) {
      refresh(o);
      return;
    }
    send(sliders, 'Shape body');
  };

  function build(): void {
    const table = figureStore.snapshot.sliders;
    const key = table ? `${document.documentElement.lang}:${table.sliders.length}` : '';
    if (key === built) return;
    built = key;
    groups.textContent = '';
    rows = [];
    if (!table) return;
    for (const g of table.groups) {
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
      for (const def of table.sliders.filter((s) => s.group === g.id)) {
        const r = make(def);
        rows.push(r);
        body.append(r.root);
      }
      groups.append(box);
    }
  }

  function make(def: BodySlider): Row {
    const ends = def.low || def.high ? ` (${t(def.low)} / ${t(def.high)})` : '';
    const node = el(
      `<div class="fc-sp-range fc-fig-slide" title="${escapeHtml(t(def.hint) + ends)}"><span class="fc-sp-flabel" data-en="${escapeHtml(def.name)}">${escapeHtml(t(def.name))}</span>` +
        `<input type="range" min="${def.min}" max="${def.max}" step="1" aria-label="${escapeHtml(t(def.name))}">` +
        `<input class="fc-fig-num" type="text" inputmode="numeric" autocomplete="off" spellcheck="false" aria-label="${escapeHtml(t(def.name))}"><span class="fc-fig-unit">${escapeHtml(t(def.unit))}</span></div>`,
    );
    const input = q<HTMLInputElement>(node, 'input[type="range"]');
    const num = q<HTMLInputElement>(node, '.fc-fig-num');
    const r: Row = { def, id: def.id, root: node, input, num };
    input.addEventListener('input', () => {
      drag = def.id;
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
  reset.addEventListener('click', () => send({}, 'Reset body'));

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
      const v = now.sliders[r.id] ?? r.def.default;
      if (drag !== r.def.id) {
        r.input.value = String(v);
        r.num.dataset.good = shown(v);
        if (document.activeElement !== r.num) setValue(r.num, shown(v));
      }
      setDisabled(r.input, o.locked);
      setDisabled(r.num, o.locked);
      setClass(r.root, 'is-set', v !== r.def.default);
    }
    setTitle(base, t(chosen?.description ?? ''));
  }

  return { el: root, kinds: ['model'], refresh };
}
