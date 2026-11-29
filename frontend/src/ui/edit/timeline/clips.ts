import { TICKS_PER_SECOND, type EditElement, type EditTrack, type Tick } from '../../../engine/edit/types';
import { mediaThumbUrl } from '../../../io/api';
import { el as html, setClass, setStyleVar, setText } from '../../dom';
import { t } from '../../i18n';
import type { Core } from './core';
import { patchKeyed } from './keyed';
import { DIAMOND, MIN_KEY_CLIP_W, isMedia, type Row } from './model';
import { drawWave, peaksFor, type Peaks } from './waveform';

export interface ClipView {
  id: string;
  node: HTMLElement;
  body: HTMLElement;
  thumb: HTMLElement;
  label: HTMLElement;
  keys: HTMLElement;
  wave: HTMLCanvasElement | null;
  el: EditElement | null;
  lane: HTMLElement | null;
  geo: number;
  stamp: number;
  off: boolean;
  track: EditTrack | null;
  left: number;
  width: number;
  peaks: Peaks | null | undefined;
}

export interface Stamp {
  geo: number;
  keys: number;
}

const TEMPLATE = (kind: string): string =>
  `<div class="fc-etl-clip" data-kind="${kind}"><div class="fc-etl-clip-body"><div class="fc-etl-thumb"></div>${
    kind === 'audio' ? '<canvas class="fc-etl-wave"></canvas>' : ''
  }<span class="fc-etl-clip-label"></span><i class="fc-etl-fadeband is-in"></i><i class="fc-etl-fadeband is-out"></i></div><div class="fc-etl-keys"></div><i class="fc-etl-fade is-in" data-fade="in" title="Drag to fade in"></i><i class="fc-etl-fade is-out" data-fade="out" title="Drag to fade out"></i><i class="fc-etl-handle is-start" data-edge="start"></i><i class="fc-etl-handle is-end" data-edge="end"></i></div>`;

function labelOf(el: EditElement): string {
  return el.kind === 'text' ? el.text.content || el.name : el.name;
}

function mediaIdOf(el: EditElement): string | null {
  return 'media' in el ? el.media.$media : null;
}

export class Clips {
  readonly views = new Map<string, ClipView>();
  private colour = '';

  constructor(private readonly core: Core) {}

  private make(el: EditElement): ClipView {
    const node = html<HTMLElement>(TEMPLATE(el.kind));
    node.dataset.id = el.id;
    const view: ClipView = {
      id: el.id,
      node,
      body: node.querySelector('.fc-etl-clip-body') as HTMLElement,
      thumb: node.querySelector('.fc-etl-thumb') as HTMLElement,
      label: node.querySelector('.fc-etl-clip-label') as HTMLElement,
      keys: node.querySelector('.fc-etl-keys') as HTMLElement,
      wave: node.querySelector('.fc-etl-wave'),
      el: null,
      lane: null,
      geo: -1,
      stamp: -1,
      off: false,
      track: null,
      left: 0,
      width: 0,
      peaks: undefined,
    };
    const media = mediaIdOf(el);
    if (media && (el.kind === 'video' || el.kind === 'image')) setStyleVar(view.thumb, 'background-image', `url("${mediaThumbUrl(media, 256)}")`);
    if (media && el.kind === 'audio') {
      void peaksFor(media).then((p) => {
        view.peaks = p;
        this.paintWave(view);
      });
    }
    return view;
  }

  private patch(view: ClipView, el: EditElement, row: Row, off: boolean, stamp: Stamp, selected: boolean, keySel: ReadonlySet<string>): void {
    const geo = this.core.geo;
    const left = Math.round(geo.x(el.start));
    const width = Math.max(2, Math.round(geo.x(el.start + el.duration)) - left);
    const changed = view.el !== el || view.geo !== geo.version;
    if (changed) {
      if (view.left !== left) setStyleVar(view.node, 'left', `${left}px`);
      if (view.width !== width) setStyleVar(view.node, 'width', `${width}px`);
      view.left = left;
      view.width = width;
      const frozen = el.kind === 'video' && !!el.freeze;
      const lbl = labelOf(el) + (isMedia(el) && el.speed !== 1 && !frozen ? `  ${+el.speed.toFixed(2)}x` : '') + (isMedia(el) && el.reverse ? `  ${t('backwards')}` : '');
      setText(view.label, lbl);
      setClass(view.node, 'is-narrow', width < 24);
      setStyleVar(view.node, '--fi', `${Math.min(width, Math.round((el.fadeIn ?? 0) * geo.ppt))}px`);
      setStyleVar(view.node, '--fo', `${Math.min(width, Math.round((el.fadeOut ?? 0) * geo.ppt))}px`);
    }
    setClass(view.node, 'is-selected', selected);
    setClass(view.node, 'is-off', off);
    setClass(view.node, 'is-muted', el.muted || row.track.muted);
    if (view.stamp !== stamp.keys || changed) this.patchKeys(view, el, width, keySel);
    view.el = el;
    view.geo = geo.version;
    view.stamp = stamp.keys;
    view.off = off;
    view.track = row.track;
    if (view.wave) this.paintWave(view);
  }

  private patchKeys(view: ClipView, el: EditElement, width: number, sel: ReadonlySet<string>): void {
    const times = new Map<Tick, boolean>();
    if (width >= MIN_KEY_CLIP_W) {
      for (const [prop, curve] of Object.entries(el.anim)) {
        for (const k of curve.keys) times.set(k.t, (times.get(k.t) ?? false) || sel.has(`${el.id}:${prop}:${k.id}`));
      }
    }
    const items = Array.from(times, ([t, on]) => ({ t, on })).sort((a, b) => a.t - b.t);
    const ppt = this.core.geo.ppt;
    patchKeyed(view.keys, items, {
      key: (i) => String(i.t),
      create: () => html<HTMLElement>('<i class="fc-etl-dia"></i>'),
      update: (node, i) => {
        node.dataset.t = String(i.t);
        setStyleVar(node, 'left', `${Math.round(i.t * ppt - DIAMOND / 2)}px`);
        setClass(node, 'is-selected', i.on);
      },
    });
  }

  paintWave(view: ClipView): void {
    const el = view.el;
    const wave = view.wave;
    if (!el || !wave || !isMedia(el)) return;
    const sx = this.core.scrollX();
    const vis0 = Math.max(0, sx - view.left - 40);
    const vis1 = Math.min(view.width, sx + this.core.viewW() - view.left + 40);
    const w = Math.max(0, Math.round(vis1 - vis0));
    if (w < 2) return;
    const sec = TICKS_PER_SECOND;
    const secPerPx = (el.speed / this.core.geo.pps);
    const srcStart = el.trimStart / sec + vis0 * secPerPx;
    if (this.colour === '') this.colour = getComputedStyle(view.node).getPropertyValue('--wave').trim() || '#4ade80';
    setStyleVar(wave, 'left', `${Math.round(vis0)}px`);
    setStyleVar(wave, 'width', `${w}px`);
    drawWave(wave, view.peaks ?? null, srcStart, secPerPx, w, Math.max(8, view.body.clientHeight || 50), this.colour);
  }

  paintAllWaves(): void {
    for (const v of this.views.values()) if (v.wave) this.paintWave(v);
  }

  sync(rows: readonly Row[], lanes: ReadonlyMap<string, HTMLElement>, x0: number, x1: number, selected: ReadonlySet<string>, keySel: ReadonlySet<string>, stamp: Stamp, keep: ReadonlySet<string>): void {
    const live = new Set<string>();
    for (const row of rows) {
      const lane = lanes.get(row.id);
      if (!lane) continue;
      const track: EditTrack = row.track;
      const off = track.hidden;
      for (const el of track.elements) {
        const left = this.core.geo.x(el.start);
        const right = this.core.geo.x(el.start + el.duration);
        const visible = right >= x0 && left <= x1;
        if (!visible && !keep.has(el.id) && !selected.has(el.id)) continue;
        live.add(el.id);
        let view = this.views.get(el.id);
        if (!view) {
          view = this.make(el);
          this.views.set(el.id, view);
        }
        if (view.lane !== lane) {
          lane.appendChild(view.node);
          view.lane = lane;
        }
        const stampDirty = view.stamp !== stamp.keys;
        if (view.el !== el || view.geo !== this.core.geo.version || stampDirty || view.track !== row.track || view.off !== (off || el.hidden) || view.node.classList.contains('is-selected') !== selected.has(el.id)) {
          this.patch(view, el, row, off || el.hidden, stamp, selected.has(el.id), keySel);
        } else if (view.wave && view.peaks !== undefined) {
          this.paintWave(view);
        }
      }
    }
    for (const [id, view] of this.views) {
      if (live.has(id)) continue;
      view.node.remove();
      this.views.delete(id);
    }
  }
}
