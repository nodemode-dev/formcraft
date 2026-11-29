import { resolveNumber, resolveColour } from '../../../engine/edit/keyframes';
import { isAnimatable, paramSpec } from '../../../engine/edit/params';
import type { BlendMode, EditElement, ElementKind, GraphicShape } from '../../../engine/edit/types';
import { el, q, setClass, setHidden, setText } from '../../dom';
import { t } from '../../i18n';
import { epIcon } from './icons';
import {
  buttonRow, colorRow, iconToggles, numberRow, paramWriter, patchWriter, rowShell, section, segRow, selectRow, textRow, toggleRow,
  type Env, type Row, type Writer,
} from './fields';
import { openFontPicker } from './fonts';
import { localTick } from './link';

export interface Pane {
  readonly el: HTMLElement;
  sync(e: EditElement): void;
}

export function stack(items: Array<Row | HTMLElement>): Pane {
  const root = el<HTMLElement>('<div class="fc-ep-pane-body"></div>');
  const rows: Row[] = [];
  for (const it of items) {
    if (it instanceof HTMLElement) root.appendChild(it);
    else {
      root.appendChild(it.el);
      rows.push(it);
    }
  }
  return {
    el: root,
    sync(e) {
      for (const r of rows) r.sync(e);
    },
  };
}

const SHARED = new Set(['x', 'y', 'scale', 'scaleX', 'scaleY', 'rotation', 'opacity', 'volumeDb']);

function propKey(kind: ElementKind, key: string): string {
  return (kind === 'text' || kind === 'graphic') && !SHARED.has(key) && !key.includes('.') ? `${kind}.${key}` : key;
}

export function paramRow(env: Env, kind: ElementKind, rawKey: string, opts: { mul?: number; unit?: string; label?: string } = {}): Row {
  const key = propKey(kind, rawKey);
  const spec = paramSpec(kind, key);
  if (!spec) throw new Error(`no parameter spec: ${kind}.${key}`);
  const mul = opts.mul ?? 1;
  return numberRow(env, {
    label: opts.label ?? spec.label,
    min: spec.min,
    max: spec.max,
    step: spec.step,
    unit: opts.unit ?? (mul === 100 ? '%' : spec.unit),
    mul,
    prop: isAnimatable(kind, key) ? key : undefined,
    read: (e) => resolveNumber(e, key, localTick(e, env.playhead()), spec.def),
    writer: paramWriter(env, key) as Writer<number>,
  });
}

export function colourParam(env: Env, kind: ElementKind, rawKey: string, label: string, fallback: string): Row {
  const key = propKey(kind, rawKey);
  return colorRow(env, {
    label,
    prop: isAnimatable(kind, key) ? key : undefined,
    read: (e) => resolveColour(e, key, localTick(e, env.playhead()), fallback),
    writer: paramWriter(env, key) as Writer<string>,
  });
}

export function transformPane(env: Env, kind: ElementKind): Pane {
  return stack([
    section('Position'),
    paramRow(env, kind, 'x'),
    paramRow(env, kind, 'y'),
    section('Size'),
    paramRow(env, kind, 'scale', { mul: 100 }),
    paramRow(env, kind, 'scaleX', { mul: 100 }),
    paramRow(env, kind, 'scaleY', { mul: 100 }),
    section('Rotation'),
    paramRow(env, kind, 'rotation'),
  ]);
}

const BLENDS: ReadonlyArray<readonly [BlendMode, string]> = [
  ['normal', 'Normal'], ['multiply', 'Multiply'], ['screen', 'Screen'], ['overlay', 'Overlay'], ['darken', 'Darken'], ['lighten', 'Lighten'],
  ['color-dodge', 'Colour dodge'], ['color-burn', 'Colour burn'], ['hard-light', 'Hard light'], ['soft-light', 'Soft light'],
  ['difference', 'Difference'], ['exclusion', 'Exclusion'], ['hue', 'Hue'], ['saturation', 'Saturation'], ['color', 'Colour'],
  ['luminosity', 'Luminosity'], ['add', 'Add'],
];

export function blendingPane(env: Env, kind: ElementKind): Pane {
  const mode = patchWriter<string>(env, 'Blend mode', (e, v) => ({ ...e, blend: v as BlendMode }));
  return stack([
    section('Blend'),
    selectRow('Mode', BLENDS.map(([value, label]) => ({ value, label })), (e) => e.blend, (v) => mode.commit(v)),
    paramRow(env, kind, 'opacity', { mul: 100 }),
  ]);
}

const WEIGHTS: ReadonlyArray<readonly [string, string]> = [
  ['100', 'Thin'], ['200', 'Extra light'], ['300', 'Light'], ['400', 'Regular'], ['500', 'Medium'], ['600', 'Semibold'], ['700', 'Bold'], ['800', 'Extra bold'], ['900', 'Black'],
];

function textPatch<K extends string>(env: Env, label: string, key: K): Writer<unknown> {
  return patchWriter<unknown>(env, label, (e, v) => (e.kind === 'text' ? { ...e, text: { ...e.text, [key]: v } } : e));
}

export function textPane(env: Env): Pane {
  const content = patchWriter<string>(env, 'Text', (e, v) => (e.kind === 'text' ? { ...e, text: { ...e.text, content: v } } : e));
  const family = patchWriter<string>(env, 'Font', (e, v) => (e.kind === 'text' ? { ...e, text: { ...e.text, fontFamily: v } } : e));
  const fontRow = rowShell('Font', `<button class="fc-ep-fontbtn" type="button" aria-haspopup="dialog"><span class="fc-ep-fontname"></span>${epIcon('chevronDown', 12)}</button>`);
  const fontBtn = q<HTMLButtonElement>(fontRow, 'button');
  const fontName = q(fontRow, '.fc-ep-fontname');
  fontBtn.addEventListener('click', () => {
    const cur = env.cur();
    openFontPicker(fontBtn, cur?.kind === 'text' ? cur.text.fontFamily : '', (f) => family.commit(f));
  });
  const fontRowObj: Row = {
    el: fontRow,
    sync(e) {
      if (e.kind !== 'text') return;
      setText(fontName, e.text.fontFamily);
      fontName.style.fontFamily = `"${e.text.fontFamily}", sans-serif`;
    },
  };
  const weight = textPatch(env, 'Weight', 'fontWeight');
  const align = textPatch(env, 'Alignment', 'align');
  const bool = (label: string, key: 'italic' | 'underline' | 'strike' | 'plate' | 'shadow') => {
    const w = textPatch(env, label, key);
    return (on: boolean): void => w.commit(on);
  };
  const flag = (e: EditElement, key: 'italic' | 'underline' | 'strike' | 'plate' | 'shadow'): boolean => e.kind === 'text' && e.text[key];
  return stack([
    section('Content'),
    textRow(env, 'Text', true, (e) => (e.kind === 'text' ? e.text.content : ''), content),
    section('Font'),
    fontRowObj,
    paramRow(env, 'text', 'fontSize'),
    selectRow('Weight', WEIGHTS.map(([value, label]) => ({ value, label })), (e) => (e.kind === 'text' ? String(e.text.fontWeight) : '400'), (v) => weight.commit(Number(v))),
    iconToggles('Style', [
      { id: 'italic', icon: 'italic', label: 'Italic', read: (e) => flag(e, 'italic'), write: bool('Italic', 'italic') },
      { id: 'underline', icon: 'underline', label: 'Underline', read: (e) => flag(e, 'underline'), write: bool('Underline', 'underline') },
      { id: 'strike', icon: 'strike', label: 'Strikethrough', read: (e) => flag(e, 'strike'), write: bool('Strikethrough', 'strike') },
    ]),
    segRow('Align', [
      { value: 'left', label: 'Left', icon: 'alignLeft' },
      { value: 'center', label: 'Centre', icon: 'alignCenter' },
      { value: 'right', label: 'Right', icon: 'alignRight' },
    ], (e) => (e.kind === 'text' ? e.text.align : 'center'), (v) => align.commit(v)),
    paramRow(env, 'text', 'letterSpacing'),
    paramRow(env, 'text', 'lineHeight'),
    section('Colour'),
    colourParam(env, 'text', 'color', 'Colour', '#ffffff'),
    section('Plate'),
    toggleRow('Plate', (e) => flag(e, 'plate'), bool('Plate', 'plate')),
    colourParam(env, 'text', 'plateColor', 'Plate colour', '#000000'),
    paramRow(env, 'text', 'plateRadius'),
    section('Outline'),
    paramRow(env, 'text', 'strokeWidth'),
    colourParam(env, 'text', 'strokeColor', 'Outline colour', '#000000'),
    toggleRow('Shadow', (e) => flag(e, 'shadow'), bool('Shadow', 'shadow')),
  ]);
}

const SHAPES: ReadonlyArray<readonly [GraphicShape, string]> = [['rectangle', 'Rectangle'], ['ellipse', 'Ellipse'], ['polygon', 'Polygon'], ['star', 'Star']];

export function graphicPane(env: Env): Pane {
  const shape = patchWriter<string>(env, 'Shape', (e, v) => (e.kind === 'graphic' ? { ...e, graphic: { ...e.graphic, shape: v as GraphicShape } } : e));
  const strokeOn = patchWriter<boolean>(env, 'Stroke', (e, on) => {
    if (e.kind !== 'graphic') return e;
    const g = e.graphic;
    return { ...e, graphic: on ? { ...g, stroke: g.lastStroke > 0 ? g.lastStroke : 2 } : { ...g, stroke: 0, lastStroke: g.stroke > 0 ? g.stroke : g.lastStroke } };
  });
  const sides = paramRow(env, 'graphic', 'sides');
  const points = paramRow(env, 'graphic', 'points');
  const depth = paramRow(env, 'graphic', 'depth');
  const radius = paramRow(env, 'graphic', 'radius');
  const shapeRow = selectRow('Shape', SHAPES.map(([value, label]) => ({ value, label })), (e) => (e.kind === 'graphic' ? e.graphic.shape : 'rectangle'), (v) => shape.commit(v));
  const pane = stack([
    section('Shape'),
    shapeRow,
    sides,
    points,
    depth,
    radius,
    section('Fill'),
    colourParam(env, 'graphic', 'fill', 'Fill', '#ffffff'),
    section('Stroke'),
    toggleRow('Stroke', (e) => e.kind === 'graphic' && e.graphic.stroke > 0, (on) => strokeOn.commit(on)),
    paramRow(env, 'graphic', 'stroke'),
    colourParam(env, 'graphic', 'strokeColor', 'Stroke colour', '#000000'),
  ]);
  return {
    el: pane.el,
    sync(e) {
      pane.sync(e);
      if (e.kind !== 'graphic') return;
      const s = e.graphic.shape;
      setHidden(sides.el, s !== 'polygon');
      setHidden(points.el, s !== 'star');
      setHidden(depth.el, s !== 'star');
      setHidden(radius.el, s !== 'rectangle');
    },
  };
}

export function audioPane(env: Env, kind: ElementKind): Pane {
  const mute = toggleRow('Mute', (e) => e.muted, (on) => {
    const id = env.id();
    const cur = env.cur();
    if (id && cur && cur.muted !== on) env.store.toggleMute([id]);
  });
  const extract = buttonRow('Audio track', 'Extract audio', () => {
    const id = env.id();
    const cur = env.cur();
    if (!id || cur?.kind !== 'video') return;
    if (cur.audioExtracted) env.store.recoverAudio(id);
    else env.store.extractAudio(id);
  });
  const inner = stack([section('Volume'), paramRow(env, kind, 'volumeDb'), mute, ...(kind === 'video' ? [extract.el] : [])]);
  return {
    el: inner.el,
    sync(e) {
      inner.sync(e);
      if (e.kind === 'video') {
        setText(extract.button, e.audioExtracted ? t('Recover audio') : t('Extract audio'));
        extract.button.disabled = !e.hasAudio && !e.audioExtracted;
      }
    },
  };
}

export function speedPane(env: Env): Pane {
  const speed = numberRow(env, {
    label: 'Speed',
    min: 0.25,
    max: 4,
    step: 0.01,
    unit: 'x',
    live: false,
    read: (e) => (e.kind === 'video' || e.kind === 'audio' ? e.speed : 1),
    writer: {
      preview: () => undefined,
      commit: (v) => {
        const id = env.id();
        const cur = env.cur();
        if (id && (cur?.kind === 'video' || cur?.kind === 'audio')) env.store.setSpeed(id, v, cur.keepPitch);
      },
    },
  });
  const pitch = toggleRow('Change pitch', (e) => (e.kind === 'video' || e.kind === 'audio') && !e.keepPitch, (on) => {
    const id = env.id();
    const cur = env.cur();
    if (id && (cur?.kind === 'video' || cur?.kind === 'audio')) env.store.setSpeed(id, cur.speed, !on);
  });
  const backwards = toggleRow('Play backwards', (e) => (e.kind === 'video' || e.kind === 'audio') && !!e.reverse, (on) => {
    const id = env.id();
    const cur = env.cur();
    if (id && (cur?.kind === 'video' || cur?.kind === 'audio') && !(cur.kind === 'video' && cur.freeze)) env.store.patchElement(id, { reverse: on || undefined });
  });
  return stack([section('Playback speed'), speed, pitch, backwards, note1()]);
}

function note1(): HTMLElement {
  return el(`<p class="fc-ep-note" data-en="Changing the speed changes the clip length.">${t('Changing the speed changes the clip length.')}</p>`);
}

export { setClass };
