import { MAX_FACE, OWN_HAIR, type CharacterData } from '../../../engine/scene/character';
import type { BodyBase, BodySliders } from '../../../io/api-bodies';
import { el, escapeHtml, q, setAttr, setDisabled, setHidden, setStyleVar, setValue } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';

type Change = (change: Partial<CharacterData>, label: string) => void;
type Paint = (now: CharacterData, base: BodyBase, locked: boolean) => void;

export interface Feature {
  id: string;
  name: string;
  nodes: HTMLElement[];
  shown(base: BodyBase): boolean;
  paint: Paint;
}

const NONE = '';
const ELLIES: ReadonlyArray<readonly [string, string]> = [['ponytail', 'Ponytail'], ['short', 'Short']];

const field = (label: string): { node: HTMLElement; pick: HTMLSelectElement } => {
  const node = el(`<label class="fc-sp-field"><span class="fc-sp-flabel" data-en="${escapeHtml(label)}">${escapeHtml(t(label))}</span><select class="fc-select"></select></label>`);
  return { node, pick: q<HTMLSelectElement>(node, 'select') };
};

function fill(pick: HTMLSelectElement, options: ReadonlyArray<readonly [string, string]>): void {
  const key = options.map((o) => o[0]).join('|');
  if (pick.dataset.key === key) return;
  pick.dataset.key = key;
  pick.innerHTML = options.map(([id, name]) => `<option value="${escapeHtml(id)}">${escapeHtml(t(name))}</option>`).join('');
}

export function chips(label: string, rows: ReadonlyArray<{ id: string; name: string; color: string }>, choose: (id: string) => void): { node: HTMLElement; mark(on: (id: string) => boolean, locked: boolean): void } {
  const node = el(`<div class="fc-fig-skins" role="group" aria-label="${escapeHtml(t(label))}"></div>`);
  const all = rows.map((row) => {
    const chip = el<HTMLButtonElement>(`<button type="button" class="fc-fig-skin" title="${escapeHtml(t(row.name))}" aria-label="${escapeHtml(t(row.name))}"><i></i></button>`);
    setStyleVar(q(chip, 'i'), '--fc-fig-skin', row.color);
    chip.addEventListener('click', () => choose(row.id));
    node.append(chip);
    return { id: row.id, chip };
  });
  return {
    node,
    mark(on, locked) {
      for (const { id, chip } of all) {
        setAttr(chip, 'aria-pressed', String(on(id)));
        setDisabled(chip, locked);
      }
    },
  };
}

export function features(table: BodySliders, current: () => CharacterData | null, change: Change): Feature[] {
  return [headFeature(table, current, change), hairFeature(table, current, change), eyesFeature(table, change)];
}

function headFeature(table: BodySliders, current: () => CharacterData | null, change: Change): Feature {
  const head = field('Head');
  const kind = field('Face');
  fill(head.pick, [['body', "The body's own"], ['gnm', 'GNM, by Google']]);
  fill(kind.pick, table.looks.faces.map((f) => [f.id, f.name] as const));
  const seed = el(
    `<div class="fc-sp-line"><label class="fc-sp-field fc-fig-seed"><span class="fc-sp-flabel" data-en="Face number">${t('Face number')}</span><input class="fc-fig-num" type="text" inputmode="numeric" autocomplete="off" spellcheck="false"></label>` +
      `<button type="button" class="fc-sp-btn" data-en="Another face">${t('Another face')}</button></div>`,
  );
  const num = q<HTMLInputElement>(seed, 'input');
  const next = q<HTMLButtonElement>(seed, 'button');
  const face = (value: number): void => {
    const now = current();
    if (now) change({ face: { ...now.face, seed: Math.min(MAX_FACE, Math.max(0, Math.round(value))) } }, 'Change face');
  };
  head.pick.addEventListener('change', () => change({ head: head.pick.value === 'gnm' ? 'gnm' : 'body' }, 'Change head'));
  kind.pick.addEventListener('change', () => {
    const now = current();
    if (now) change({ face: { ...now.face, kind: kind.pick.value === 'masculine' ? 'masculine' : 'feminine' } }, 'Change face');
  });
  next.addEventListener('click', () => face(1 + Math.floor(Math.random() * MAX_FACE)));
  num.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') num.blur();
  });
  num.addEventListener('change', () => {
    const value = Number(num.value.trim());
    if (num.value.trim() && Number.isFinite(value)) face(value);
    else num.value = num.dataset.good ?? '';
  });
  return {
    id: 'head-model', name: 'Head model', nodes: [head.node, kind.node, seed], shown: (base) => base.heads.length > 1,
    paint(now, _base, locked) {
      const gnm = now.head === 'gnm';
      setValue(head.pick, now.head);
      setValue(kind.pick, now.face.kind);
      num.dataset.good = String(now.face.seed);
      if (document.activeElement !== num) setValue(num, String(now.face.seed));
      setHidden(kind.node, !gnm);
      setHidden(seed, !gnm);
      for (const control of [head.pick, kind.pick, num, next]) setDisabled(control, locked);
    },
  };
}

function hairFeature(table: BodySliders, current: () => CharacterData | null, change: Change): Feature {
  const style = field('Hairstyle');
  const brows = field('Brows');
  const lashes = field('Lashes');
  const of = (kind: string): Array<readonly [string, string]> => table.styles.filter((s) => s.kind === kind).map((s) => [s.id, s.name] as const);
  const set = (part: Partial<CharacterData['hair']>, label: string): void => {
    const now = current();
    if (now) change({ hair: { ...now.hair, ...part } }, label);
  };
  style.pick.addEventListener('change', () => set({ style: style.pick.value }, 'Change hairstyle'));
  brows.pick.addEventListener('change', () => set({ brows: brows.pick.value }, 'Change brows'));
  lashes.pick.addEventListener('change', () => set({ lashes: lashes.pick.value }, 'Change lashes'));
  const tones = table.looks.hair;
  const swatches = chips('Hair colours', tones.presets, (id) => {
    const preset = tones.presets.find((p) => p.id === id);
    if (preset) set(preset.look, 'Change hair colour');
  });
  return {
    id: 'hair', name: 'Hair', nodes: [style.node, brows.node, lashes.node, swatches.node], shown: () => true,
    paint(now, base, locked) {
      const own = table.styles.find((s) => s.id === base.hair)?.name;
      fill(style.pick, base.made ? [[OWN_HAIR, own ? `${t('For this base')}: ${t(own)}` : 'For this base'], [NONE, 'None'], ...of('hair')] : ELLIES);
      fill(brows.pick, [[NONE, 'None'], ...of('brow')]);
      fill(lashes.pick, [[NONE, 'None'], ...of('lash')]);
      setValue(style.pick, base.made || now.hair.style !== OWN_HAIR ? now.hair.style : ELLIES[0][0]);
      setValue(brows.pick, now.hair.brows);
      setValue(lashes.pick, now.hair.lashes);
      for (const node of [brows.node, lashes.node, swatches.node]) setHidden(node, !base.made);
      for (const { pick } of [style, brows, lashes]) setDisabled(pick, locked);
      swatches.mark((id) => {
        const preset = tones.presets.find((p) => p.id === id);
        return !!preset && tones.sliders.every((s) => (now.hair[s.id as 'depth'] ?? s.default) === (preset.look[s.id] ?? s.default));
      }, locked);
    },
  };
}

function eyesFeature(table: BodySliders, change: Change): Feature {
  const eyes = chips('Eye colours', table.looks.eyes, (id) => change({ eyes: id }, 'Change eyes'));
  return { id: 'eyes', name: 'Eyes', nodes: [eyes.node], shown: (base) => base.made, paint: (now, _base, locked) => eyes.mark((id) => now.eyes === id, locked) };
}

export const fold = (id: string, name: string, open: boolean): string =>
  `<div class="fc-fig-group" data-group="${escapeHtml(id)}"><button type="button" class="fc-fig-fold" aria-expanded="${open}">${icon('chevronRight', 14)}<span data-en="${escapeHtml(name)}">${escapeHtml(t(name))}</span></button><div class="fc-sp-stack fc-fig-body"></div></div>`;
