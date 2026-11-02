import { getEffect, listEffects } from '../../../engine/edit/effects';
import { resolveNumber } from '../../../engine/edit/keyframes';
import { MASK_KINDS, defaultMask } from '../../../engine/edit/masks';
import type { EditElement, EffectInstance, Mask, MaskKind, StrokeAlign } from '../../../engine/edit/types';
import { el, patchList, q, setAttr, setClass, setHidden, setText } from '../../dom';
import { t } from '../../i18n';
import { epIcon } from './icons';
import { buttonRow, colorRow, numberRow, paramWriter, patchWriter, rowShell, section, segRow, textRow, toggleRow, type Env, type Row, type Writer } from './fields';
import { openFontPicker } from './fonts';
import { localTick } from './link';
import { stack, type Pane } from './panes';

type MaskKey = keyof Mask;

function maskWriter<T>(env: Env, label: string, fn: (m: Mask, v: T) => Mask): Writer<T> {
  return patchWriter<T>(env, label, (e, v) => (e.mask ? { ...e, mask: fn(e.mask, v) } : e));
}

export function masksPane(env: Env): Pane {
  const root = el<HTMLElement>('<div class="fc-ep-pane-body"></div>');
  const grid = el<HTMLElement>(
    `<div class="fc-ep-mask-grid" role="group" aria-label="${t('Mask shape')}">` +
      `<button type="button" class="fc-ep-chip" data-kind="">${t('None')}</button>` +
      MASK_KINDS.map((k) => `<button type="button" class="fc-ep-chip" data-kind="${k.kind}">${t(k.label)}</button>`).join('') +
      `</div>`,
  );
  root.append(section('Mask'), grid);

  const num = (label: string, key: MaskKey, min: number, max: number, step: number, unit?: string, mul = 1): Row =>
    numberRow(env, {
      label,
      min,
      max,
      step,
      unit,
      mul,
      read: (e) => Number(e.mask?.[key] ?? 0),
      writer: maskWriter<number>(env, label, (m, v) => ({ ...m, [key]: v })),
    });

  const x = num('X', 'x', -100, 100, 1, '%');
  const y = num('Y', 'y', -100, 100, 1, '%');
  const width = num('Width', 'width', 1, 200, 1, '%');
  const height = num('Height', 'height', 1, 200, 1, '%');
  const scale = num('Scale', 'scale', 1, 500, 1, '%');
  const rotation = num('Rotation', 'rotation', -360, 360, 0.5, 'deg');
  const inner = num('Inner size', 'innerRatio', 0.05, 0.95, 0.01);
  const feather = num('Feather', 'feather', 0, 100, 1, '%');
  const stroke = num('Stroke', 'stroke', 0, 100, 1);
  const textSize = num('Text size', 'fontSize', 5, 300, 1);
  const invert = toggleRow('Invert', (e) => !!e.mask?.invert, (on) => maskWriter<boolean>(env, 'Invert', (m, v) => ({ ...m, invert: v })).commit(on));
  const align = segRow(
    'Stroke align',
    [{ value: 'inside', label: 'Inside' }, { value: 'center', label: 'Centre' }, { value: 'outside', label: 'Outside' }],
    (e) => e.mask?.strokeAlign ?? 'center',
    (v) => maskWriter<StrokeAlign>(env, 'Stroke align', (m, a) => ({ ...m, strokeAlign: a })).commit(v as StrokeAlign),
  );
  const strokeColor = colorRow(env, {
    label: 'Stroke colour',
    read: (e) => e.mask?.strokeColor ?? '#ffffff',
    writer: maskWriter<string>(env, 'Stroke colour', (m, v) => ({ ...m, strokeColor: v })),
  });
  const words = textRow(env, 'Mask text', false, (e) => e.mask?.text ?? '', maskWriter<string>(env, 'Mask text', (m, v) => ({ ...m, text: v })));
  const fontRow = rowShell('Font', `<button class="fc-ep-fontbtn" type="button" aria-haspopup="dialog"><span class="fc-ep-fontname"></span>${epIcon('chevronDown', 12)}</button>`);
  const fontBtn = q<HTMLButtonElement>(fontRow, 'button');
  const fontName = q(fontRow, '.fc-ep-fontname');
  const fontWrite = maskWriter<string>(env, 'Mask font', (m, v) => ({ ...m, fontFamily: v }));
  fontBtn.addEventListener('click', () => openFontPicker(fontBtn, env.cur()?.mask?.fontFamily ?? 'Inter', (f) => fontWrite.commit(f)));
  const penNote = el<HTMLElement>(`<p class="fc-ep-note" data-en="Click the preview to place points. Click the first point to close the shape.">${t('Click the preview to place points. Click the first point to close the shape.')}</p>`);
  const penClear = buttonRow('Points', 'Clear points', () => {
    maskWriter<null>(env, 'Clear points', (m) => ({ ...m, points: [], closed: false })).commit(null);
  });

  const body: Array<{ el: HTMLElement; sync(e: EditElement): void }> = [x, y, width, height, scale, rotation, inner, feather, stroke, align, strokeColor, invert, words, { el: fontRow, sync: (e) => {
    const f = e.mask?.fontFamily ?? 'Inter';
    setText(fontName, f);
    fontName.style.fontFamily = `"${f}", sans-serif`;
  } }, textSize, { el: penNote, sync: () => undefined }, { el: penClear.el, sync: () => undefined }];
  const detail = el<HTMLElement>('<div class="fc-ep-mask-detail"></div>');
  const secTitle = section('Shape');
  detail.append(secTitle, ...body.slice(0, 7).map((b) => b.el), section('Edge'), ...body.slice(7, 12).map((b) => b.el), ...body.slice(12).map((b) => b.el));
  root.appendChild(detail);

  const boxLike = new Set<MaskKind>(['rectangle', 'ellipse', 'heart', 'diamond', 'star', 'text']);

  grid.addEventListener('click', (ev) => {
    const b = (ev.target as Element).closest<HTMLElement>('[data-kind]');
    const id = env.id();
    const cur = env.cur();
    if (!b || !id || !cur) return;
    const kind = (b.dataset.kind ?? '') as MaskKind | '';
    if (!kind || cur.mask?.kind === kind) {
      env.store.setMask(id, null);
      return;
    }
    const base = defaultMask(kind);
    const old = cur.mask;
    env.store.setMask(id, old ? { ...base, feather: old.feather, invert: old.invert, stroke: old.stroke, strokeColor: old.strokeColor, strokeAlign: old.strokeAlign } : base);
  });

  return {
    el: root,
    sync(e) {
      const m = e.mask;
      for (const b of Array.from(grid.children) as HTMLElement[]) {
        const on = (b.dataset.kind ?? '') === (m?.kind ?? '');
        setClass(b, 'is-on', on);
        setAttr(b, 'aria-pressed', String(on));
      }
      setHidden(detail, !m);
      if (!m) return;
      for (const b of body) b.sync(e);
      const k = m.kind;
      setHidden(x.el, k === 'split' || k === 'bars' || k === 'pen');
      setHidden(y.el, k === 'pen');
      setHidden(width.el, !boxLike.has(k) || k === 'text');
      setHidden(height.el, !boxLike.has(k) || k === 'text');
      setHidden(scale.el, k === 'pen');
      setHidden(rotation.el, k === 'pen');
      setHidden(inner.el, k !== 'star');
      setHidden(words.el, k !== 'text');
      setHidden(fontRow, k !== 'text');
      setHidden(textSize.el, k !== 'text');
      setHidden(penNote, k !== 'pen');
      setHidden(penClear.el, k !== 'pen');
    },
  };
}

export function effectsPane(env: Env): Pane {
  const defs = listEffects();
  const root = el<HTMLElement>(
    `<div class="fc-ep-pane-body"><div class="fc-ep-fx-add"><select class="fc-ep-select" aria-label="${t('Effect')}">` +
      defs.map((d) => `<option value="${d.id}">${d.name}</option>`).join('') +
      `</select><button class="fc-ep-btn" type="button">${epIcon('plus', 12)}<span>${t('Add effect')}</span></button></div>` +
      `<div class="fc-ep-fx-wrap"><div class="fc-ep-fx-list"></div><div class="fc-ep-fx-line" hidden></div></div>` +
      `<p class="fc-ep-note fc-ep-fx-empty">${t('No effects on this clip yet.')}</p></div>`,
  );
  const select = q<HTMLSelectElement>(root, 'select');
  const add = q<HTMLButtonElement>(root, '.fc-ep-fx-add button');
  const wrap = q(root, '.fc-ep-fx-wrap');
  const list = q(root, '.fc-ep-fx-list');
  const line = q(root, '.fc-ep-fx-line');
  const empty = q(root, '.fc-ep-fx-empty');
  const rowsOf = new WeakMap<HTMLElement, Row[]>();
  let dragFrom = -1;
  let dropTo = -1;

  add.addEventListener('click', () => {
    const id = env.id();
    if (id && select.value) env.store.addEffect(id, select.value);
  });

  const create = (fx: EffectInstance): HTMLElement => {
    const def = getEffect(fx.type);
    const node = el<HTMLElement>(
      `<div class="fc-ep-fx"><div class="fc-ep-fx-head"><span class="fc-ep-grip" aria-hidden="true">${epIcon('grip', 14)}</span>` +
        `<span class="fc-ep-fx-name"></span>` +
        `<button class="fc-ep-switch" type="button" role="switch" aria-checked="true" aria-label="${t('Enabled')}"><span></span></button>` +
        `<button class="fc-ep-iconbtn" type="button" aria-label="${t('Remove effect')}" title="${t('Remove effect')}">${epIcon('close', 12)}</button></div>` +
        `<div class="fc-ep-fx-params"></div></div>`,
    );
    setText(q(node, '.fc-ep-fx-name'), def?.name ?? fx.type);
    const holder = q(node, '.fc-ep-fx-params');
    const rows: Row[] = [];
    for (const p of def?.params ?? []) {
      const row = numberRow(env, {
        label: p.label,
        min: p.min,
        max: p.max,
        step: p.step,
        unit: p.unit,
        prop: `fx.${fx.id}.${p.key}`,
        read: (e) => resolveNumber(e, `fx.${fx.id}.${p.key}`, localTick(e, env.playhead()), p.def),
        writer: paramWriter(env, `fx.${fx.id}.${p.key}`) as Writer<number>,
        gestureLabel: def?.name,
      });
      rows.push(row);
      holder.appendChild(row.el);
    }
    rowsOf.set(node, rows);
    const sw = q<HTMLButtonElement>(node, '.fc-ep-switch');
    sw.addEventListener('click', () => {
      const id = env.id();
      const cur = env.cur()?.effects.find((f) => f.id === fx.id);
      if (id && cur) env.store.patchEffect(id, fx.id, { enabled: !cur.enabled });
    });
    q<HTMLButtonElement>(node, '.fc-ep-iconbtn').addEventListener('click', () => {
      const id = env.id();
      if (id) env.store.removeEffect(id, fx.id);
    });
    const grip = q(node, '.fc-ep-grip');
    grip.addEventListener('pointerdown', () => node.setAttribute('draggable', 'true'));
    node.addEventListener('dragstart', (ev) => {
      dragFrom = Array.from(list.children).indexOf(node);
      ev.dataTransfer?.setData('text/plain', fx.id);
      if (ev.dataTransfer) ev.dataTransfer.effectAllowed = 'move';
      setClass(node, 'is-dragging', true);
    });
    node.addEventListener('dragend', () => {
      node.removeAttribute('draggable');
      setClass(node, 'is-dragging', false);
      setHidden(line, true);
      dragFrom = -1;
      dropTo = -1;
    });
    return node;
  };

  const gapAt = (clientY: number): number => {
    const kids = Array.from(list.children) as HTMLElement[];
    for (let i = 0; i < kids.length; i++) {
      const r = kids[i].getBoundingClientRect();
      if (clientY < r.top + r.height / 2) return i;
    }
    return kids.length;
  };

  list.addEventListener('dragover', (ev) => {
    if (dragFrom < 0) return;
    ev.preventDefault();
    dropTo = gapAt(ev.clientY);
    const kids = Array.from(list.children) as HTMLElement[];
    const base = wrap.getBoundingClientRect().top;
    const y = dropTo >= kids.length ? (kids[kids.length - 1]?.getBoundingClientRect().bottom ?? base) - base : kids[dropTo].getBoundingClientRect().top - base;
    line.style.transform = `translateY(${Math.round(y)}px)`;
    setHidden(line, false);
  });
  list.addEventListener('drop', (ev) => {
    if (dragFrom < 0) return;
    ev.preventDefault();
    const id = env.id();
    const from = dragFrom;
    const to = dropTo > from ? dropTo - 1 : dropTo;
    setHidden(line, true);
    dragFrom = -1;
    dropTo = -1;
    if (id && to >= 0 && to !== from) env.store.moveEffect(id, from, to);
  });

  return {
    el: root,
    sync(e) {
      const paint = (node: HTMLElement, fx: EffectInstance): void => {
        const sw = q(node, '.fc-ep-switch');
        setAttr(sw, 'aria-checked', String(fx.enabled));
        setClass(sw, 'is-on', fx.enabled);
        setClass(node, 'is-off', !fx.enabled);
        for (const r of rowsOf.get(node) ?? []) r.sync(e);
      };
      patchList(list, e.effects, {
        key: (fx) => fx.id,
        create: (fx) => {
          const node = create(fx);
          paint(node, fx);
          return node;
        },
        update: paint,
      });
      setHidden(empty, e.effects.length > 0);
    },
  };
}

export { stack };
