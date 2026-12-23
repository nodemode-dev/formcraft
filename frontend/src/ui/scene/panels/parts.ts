import '../../../styles/scene-character.css';
import { morphsOf, partsOf, type PartLook } from '../../../engine/scene/character';
import type { SceneObject } from '../../../engine/scene/types';
import { el, patchList, q, setAttr, setClass, setDisabled, setHidden, setHtml, setText, setValue } from '../../dom';
import { icon } from '../../icons';
import { t } from '../../i18n';
import type { ModelPart } from '../contract';
import { baseColour } from '../objects/parts';
import { trimmed } from './numeric';
import type { Section, SectionHost } from './sections';

const SLIDERS = [
  ['roughness', 'Roughness'],
  ['metalness', 'Metalness'],
  ['opacity', 'Opacity'],
] as const;

const FACE = /brow|lid|jaw|lip|mouth|cheek|smile|blink|nose|tongue|sneer|pucker/i;

const words = (name: string): string => {
  const text = name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/_/g, ' ')
    .replace(/\bl$/, t('left'))
    .replace(/\br$/, t('right'))
    .trim()
    .toLowerCase();
  return text.charAt(0).toUpperCase() + text.slice(1);
};

export function partsSection(host: SectionHost): Section {
  const root = el(
    '<div class="fc-sp-stack fc-fig">' +
      `<div class="fc-sp-line"><span class="fc-sp-gl"><span data-en="Parts">${t('Parts')}</span> <span class="fc-fig-count"></span></span>` +
      `<button type="button" class="fc-fig-link" data-k="all" data-en="Show all">${t('Show all')}</button></div>` +
      `<div class="fc-fig-list" role="listbox" aria-label="${t('Parts')}"></div>` +
      '<div class="fc-sp-stack fc-fig-detail">' +
      SLIDERS.map(([key, label]) => `<label class="fc-sp-line fc-sp-range"><span class="fc-sp-flabel" data-en="${label}">${t(label)}</span><input type="range" min="0" max="1" step="0.01" data-k="${key}"><output class="fc-sp-readout"></output></label>`).join('') +
      `<button type="button" class="fc-sp-btn" data-k="reset" data-en="Use the file's look">${t("Use the file's look")}</button>` +
      '</div></div>',
  );
  const list = q(root, '.fc-fig-list');
  const count = q(root, '.fc-fig-count');
  const all = q<HTMLButtonElement>(root, '[data-k="all"]');
  const reset = q<HTMLButtonElement>(root, '[data-k="reset"]');
  const detail = q(root, '.fc-fig-detail');
  let picked = '';
  let shown: readonly ModelPart[] = [];

  const write = (key: string, patch: Partial<PartLook> | null): Record<string, unknown> => {
    const parts = { ...partsOf(host.object()) };
    if (patch === null) delete parts[key];
    else parts[key] = { ...parts[key], ...patch };
    return { parts };
  };
  const commit = (label: string, data: Record<string, unknown>): void => {
    const o = host.object();
    if (!o || o.locked) return;
    host.run.close();
    host.ctx.store.update(o.id, { data }, { label });
  };
  const preview = (key: string, patch: Partial<PartLook>): void => {
    const o = host.object();
    if (o && !o.locked) host.run.preview(o.id, 'Change part', { data: write(key, patch) });
  };

  list.addEventListener('click', (e) => {
    const at = e.target instanceof Element ? e.target : null;
    const row = at?.closest<HTMLElement>('.fc-fig-row');
    const o = host.object();
    if (!row || !o || at?.closest('.fc-sp-swatch')) return;
    const key = row.dataset.key ?? '';
    if (at?.closest('[data-act="eye"]')) {
      const hidden = partsOf(o)[key]?.visible === false;
      commit(hidden ? 'Show part' : 'Hide part', write(key, { visible: hidden }));
      return;
    }
    picked = key;
    refresh(o);
  });
  list.addEventListener('input', (e) => {
    const input = e.target as HTMLInputElement;
    const key = input.closest<HTMLElement>('.fc-fig-row')?.dataset.key;
    if (key) preview(key, { color: input.value });
  });
  list.addEventListener('change', () => void host.run.close());
  all.addEventListener('click', () => {
    const parts = Object.fromEntries(Object.entries(partsOf(host.object())).map(([k, v]) => [k, { ...v, visible: true }]));
    commit('Show all parts', { parts });
  });
  reset.addEventListener('click', () => commit('Reset part', write(picked, null)));
  const ranges = SLIDERS.map(([key]) => {
    const input = q<HTMLInputElement>(root, `[data-k="${key}"]`);
    const out = input.parentElement?.querySelector('output') as HTMLElement;
    input.addEventListener('input', () => picked && preview(picked, { [key]: Number(input.value) }));
    for (const ev of ['change', 'pointerup', 'blur']) input.addEventListener(ev, () => void host.run.close());
    return { key, input, out };
  });

  const fileValue = (key: (typeof SLIDERS)[number][0]): number => {
    const mesh = shown.find((p) => p.key === picked)?.meshes[0];
    const mat = (Array.isArray(mesh?.material) ? mesh?.material[0] : mesh?.material) as { roughness?: number; metalness?: number; opacity?: number } | undefined;
    return mat?.[key] ?? (key === 'metalness' ? 0 : 1);
  };

  function refresh(o: Readonly<SceneObject>): void {
    const parts = host.ctx.view.builtFor(o.id)?.parts ?? [];
    setHidden(root, parts.length < 2);
    if (parts.length < 2) return;
    shown = parts;
    const looks = partsOf(o);
    if (!parts.some((p) => p.key === picked)) picked = parts[0].key;
    setText(count, String(parts.length));
    patchList(list, parts, {
      key: (p) => p.key,
      create: (p) => {
        const row = el(
          `<div class="fc-fig-row" role="option"><button type="button" class="fc-sp-act" data-act="eye"></button>` +
            `<button type="button" class="fc-fig-name"></button><label class="fc-sp-swatch"><input type="color"></label></div>`,
        );
        row.dataset.key = p.key;
        paint(row, p);
        return row;
      },
      update: paint,
    });
    function paint(row: HTMLElement, p: ModelPart): void {
      const look = looks[p.key];
      const off = look?.visible === false;
      const name = words(p.label);
      const eye = q<HTMLButtonElement>(row, '[data-act="eye"]');
      setHtml(eye, icon(off ? 'eyeOff' : 'eye', 14), off ? 'off' : 'on');
      setAttr(eye, 'aria-label', `${t(off ? 'Show' : 'Hide')} ${name}`);
      setAttr(eye, 'title', t(off ? 'Show' : 'Hide'));
      setDisabled(eye, o.locked);
      setText(q(row, '.fc-fig-name'), name);
      const swatch = q<HTMLInputElement>(row, 'input');
      setAttr(swatch, 'aria-label', `${t('Colour')}, ${name}`);
      if (!host.run.open) setValue(swatch, look?.color ?? baseColour(p));
      setDisabled(swatch, o.locked);
      setClass(row, 'is-off', off);
      setClass(row, 'is-on', p.key === picked);
      setAttr(row, 'aria-selected', String(p.key === picked));
    }
    const look = looks[picked];
    for (const { key, input, out } of ranges) {
      const v = look?.[key] ?? fileValue(key);
      if (document.activeElement !== input || !host.run.open) input.value = String(v);
      setText(out, trimmed(v, 2).toFixed(2));
      setDisabled(input, o.locked);
    }
    setAttr(detail, 'aria-label', words(parts.find((p) => p.key === picked)?.label ?? ''));
    setDisabled(reset, o.locked || !look);
    setDisabled(all, o.locked || !Object.values(looks).some((l) => l.visible === false));
  }

  return { el: root, kinds: ['model'], refresh };
}

export function morphSection(host: SectionHost): Section {
  const root = el(
    '<div class="fc-sp-stack fc-fig">' +
      `<div class="fc-sp-line"><button type="button" class="fc-fig-fold" aria-expanded="false">${icon('chevronRight', 14)}<span class="fc-fig-title"></span> <span class="fc-fig-count"></span></button>` +
      `<button type="button" class="fc-fig-link" data-k="reset" data-en="Reset">${t('Reset')}</button></div>` +
      '<div class="fc-sp-stack fc-fig-body" hidden>' +
      `<input class="fc-sp-search" type="search" spellcheck="false" autocomplete="off" placeholder="${t('Find a shape')}" aria-label="${t('Find a shape')}">` +
      '<div class="fc-fig-list fc-fig-morphs"></div></div></div>',
  );
  const fold = q<HTMLButtonElement>(root, '.fc-fig-fold');
  const title = q(root, '.fc-fig-title');
  const count = q(root, '.fc-fig-count');
  const body = q(root, '.fc-fig-body');
  const find = q<HTMLInputElement>(root, '.fc-sp-search');
  const list = q(root, '.fc-fig-morphs');
  const reset = q<HTMLButtonElement>(root, '[data-k="reset"]');
  let open = false;

  const filter = (): void => {
    const text = find.value.trim().toLowerCase();
    for (const row of Array.from(list.children) as HTMLElement[]) setHidden(row, !!text && !(row.textContent ?? '').toLowerCase().includes(text));
  };
  fold.addEventListener('click', () => {
    open = !open;
    setHidden(body, !open);
    setAttr(fold, 'aria-expanded', String(open));
    const o = host.object();
    if (o) refresh(o);
  });
  find.addEventListener('input', filter);
  find.addEventListener('keydown', (e) => e.stopPropagation());
  list.addEventListener('input', (e) => {
    const input = e.target as HTMLInputElement;
    const key = input.closest<HTMLElement>('[data-key]')?.dataset.key;
    const o = host.object();
    if (key && o && !o.locked) host.run.preview(o.id, 'Change shape', { data: { morphs: { ...morphsOf(o), [key]: Number(input.value) } } });
  });
  for (const ev of ['change', 'pointerup', 'focusout']) list.addEventListener(ev, () => void host.run.close());
  reset.addEventListener('click', () => {
    const o = host.object();
    if (!o) return;
    host.run.close();
    host.ctx.store.update(o.id, { data: { morphs: null } }, { label: 'Reset shapes' });
  });

  function refresh(o: Readonly<SceneObject>): void {
    const names = host.ctx.view.builtFor(o.id)?.morphs?.names ?? [];
    setHidden(root, names.length === 0);
    if (!names.length) return;
    const weights = morphsOf(o);
    const used = Object.keys(weights).length;
    setText(title, t(names.some((n) => FACE.test(n)) ? 'Face shapes' : 'Shapes'));
    setText(count, used ? `${used} / ${names.length}` : String(names.length));
    setDisabled(reset, o.locked || used === 0);
    if (!open) return;
    patchList(
      list,
      names.map((name) => ({ name })),
      {
        key: (m) => m.name,
        create: (m) => {
          const row = el(`<label class="fc-sp-line fc-sp-range fc-fig-morph"><span class="fc-sp-flabel"></span><input type="range" min="0" max="1" step="0.01"><output class="fc-sp-readout"></output></label>`);
          row.dataset.key = m.name;
          setText(q(row, '.fc-sp-flabel'), words(m.name));
          paint(row, m);
          return row;
        },
        update: paint,
      },
    );
    filter();
    function paint(row: HTMLElement, m: { name: string }): void {
      const v = weights[m.name] ?? 0;
      const input = q<HTMLInputElement>(row, 'input');
      if (document.activeElement !== input || !host.run.open) input.value = String(v);
      setText(q(row, 'output'), v.toFixed(2));
      setDisabled(input, o.locked);
    }
  }

  return { el: root, kinds: ['model'], refresh };
}
