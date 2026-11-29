import type { EditTrack } from '../../../engine/edit/types';
import { el as html, setAttr, setClass, setHidden, setStyleVar, setText, setTitle } from '../../dom';
import { t } from '../../i18n';
import type { Core } from './core';
import { tlIcon } from './icons';
import { patchKeyed } from './keyed';
import { DIAMOND, KEY_ROW_H, type Row } from './model';

const LANE = '<div class="fc-etl-lane"><div class="fc-etl-krows"></div><div class="fc-etl-cuts"></div></div>';

const LABEL = (): string =>
  `<div class="fc-etl-label"><button type="button" class="fc-etl-lbtn fc-etl-expand" data-act="expand" aria-label="${t('Show keyframe rows')}">${tlIcon('chevron', 12)}</button><span class="fc-etl-lname"></span><button type="button" class="fc-etl-lbtn" data-act="mute"><span class="on">${tlIcon('mute', 14)}</span><span class="off">${tlIcon('volume', 14)}</span></button><button type="button" class="fc-etl-lbtn fc-etl-solo" data-act="solo"><span class="on">${tlIcon('solo', 14)}</span><span class="off">${tlIcon('solo', 14)}</span></button><button type="button" class="fc-etl-lbtn" data-act="hide"><span class="on">${tlIcon('eyeOff', 14)}</span><span class="off">${tlIcon('eye', 14)}</span></button><button type="button" class="fc-etl-lbtn" data-act="lock"><span class="on">${tlIcon('lock', 14)}</span><span class="off">${tlIcon('unlock', 14)}</span></button><i class="fc-etl-lgrip" data-grip="height" title="${t('Drag to change the track height')}"></i></div>`;

interface Dia {
  element: string;
  prop: string;
  key: string;
  x: number;
  on: boolean;
}

export class Lanes {
  readonly lanes = new Map<string, HTMLElement>();
  readonly labels = new Map<string, HTMLElement>();
  private layoutKey = '';
  private readonly tracksSeen = new WeakMap<EditTrack, true>();

  constructor(
    private readonly core: Core,
    private readonly canvas: HTMLElement,
    private readonly labelHost: HTMLElement,
  ) {}

  layout(rows: readonly Row[], total: number, width: number): void {
    setStyleVar(this.canvas, 'height', `${total}px`);
    setStyleVar(this.canvas, 'width', `${width}px`);
    setStyleVar(this.labelHost, 'height', `${total}px`);
    const key = rows.map((r) => `${r.id}:${r.top}:${r.height}:${r.track.type}`).join('|');
    const want = new Set(rows.map((r) => r.id));
    for (const [id, node] of this.lanes) {
      if (want.has(id)) continue;
      node.remove();
      this.lanes.delete(id);
      this.labels.get(id)?.remove();
      this.labels.delete(id);
    }
    for (const row of rows) {
      let lane = this.lanes.get(row.id);
      if (!lane) {
        lane = html<HTMLElement>(LANE);
        lane.dataset.track = row.id;
        this.canvas.appendChild(lane);
        this.lanes.set(row.id, lane);
      }
      let label = this.labels.get(row.id);
      if (!label) {
        label = html<HTMLElement>(LABEL());
        label.dataset.track = row.id;
        this.labelHost.appendChild(label);
        this.labels.set(row.id, label);
      }
      if (key !== this.layoutKey || !this.tracksSeen.has(row.track)) {
        this.tracksSeen.set(row.track, true);
        this.patchRow(row, lane, label);
      }
    }
    this.layoutKey = key;
  }

  private patchRow(row: Row, lane: HTMLElement, label: HTMLElement): void {
    for (const node of [lane, label]) {
      setStyleVar(node, 'top', `${row.top}px`);
      setStyleVar(node, 'height', `${row.height}px`);
      setAttr(node, 'data-type', row.track.type);
    }
    setStyleVar(lane, '--base', `${row.base}px`);
    setStyleVar(label, '--base', `${row.base}px`);
    const tr = row.track;
    setText(label.querySelector('.fc-etl-lname'), tr.name);
    const audio = tr.type === 'audio';
    const mute = label.querySelector('[data-act="mute"]') as HTMLElement;
    const hide = label.querySelector('[data-act="hide"]') as HTMLElement;
    const expand = label.querySelector('[data-act="expand"]') as HTMLElement;
    const solo = label.querySelector('[data-act="solo"]') as HTMLElement;
    const lock = label.querySelector('[data-act="lock"]') as HTMLElement;
    setHidden(mute, !(audio || tr.type === 'video'));
    setHidden(solo, !(audio || tr.type === 'video'));
    setHidden(hide, audio);
    setClass(mute, 'is-on', tr.muted);
    setClass(solo, 'is-on', !!tr.solo);
    setClass(hide, 'is-on', tr.hidden);
    setClass(lock, 'is-on', !!tr.locked);
    setTitle(mute, tr.muted ? t('Unmute track') : t('Mute track'));
    setTitle(solo, tr.solo ? t('Stop solo') : t('Solo: hear only this track'));
    setTitle(hide, tr.hidden ? t('Show track') : t('Hide track'));
    setTitle(lock, tr.locked ? t('Unlock track') : t('Lock track'));
    setClass(lane, 'is-locked', !!tr.locked);
    setAttr(label, 'data-tall', String(row.base >= 46));
    setHidden(expand, row.props.length === 0);
    setClass(expand, 'is-open', row.open);
    setAttr(expand, 'aria-expanded', String(row.open));
    setClass(label, 'is-off', tr.hidden || (audio && tr.muted));
  }

  keyRows(rows: readonly Row[], x0: number, x1: number, keySel: ReadonlySet<string>): void {
    const ppt = this.core.geo.ppt;
    for (const row of rows) {
      const lane = this.lanes.get(row.id);
      if (!lane) continue;
      const host = lane.firstElementChild as HTMLElement;
      const props = row.open ? row.props : [];
      patchKeyed(host, props, {
        key: (p) => p,
        create: () => html<HTMLElement>('<div class="fc-etl-krow"></div>'),
        update: (node, p) => {
          node.dataset.prop = p;
          setStyleVar(node, 'height', `${KEY_ROW_H}px`);
          const items: Dia[] = [];
          for (const el of row.track.elements) {
            const curve = el.anim[p];
            if (!curve) continue;
            const base = el.start * ppt;
            if ((el.start + el.duration) * ppt < x0 || base > x1) continue;
            for (const k of curve.keys) items.push({ element: el.id, prop: p, key: k.id, x: base + k.t * ppt, on: keySel.has(`${el.id}:${p}:${k.id}`) });
          }
          patchKeyed(node, items, {
            key: (d) => `${d.element}:${d.key}`,
            create: () => html<HTMLElement>('<i class="fc-etl-dia"></i>'),
            update: (dn, d) => {
              dn.dataset.element = d.element;
              dn.dataset.prop = d.prop;
              dn.dataset.kid = d.key;
              setStyleVar(dn, 'left', `${Math.round(d.x - DIAMOND / 2)}px`);
              setClass(dn, 'is-selected', d.on);
            },
          });
          setAttr(node, 'title', p);
        },
      });
    }
  }
}
