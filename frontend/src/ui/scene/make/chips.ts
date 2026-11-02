import * as THREE from 'three';
import { el, q, setClass, setHidden, setStyleVar, setText } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';
import type { SceneContext } from '../context';
import { EDITOR_LAYER } from '../contract';
import { rootZoom } from '../../viewers/stage';
import { readTheme } from '../view/theme';
import type { MakeKind, Spot } from './types';

export interface ChipState {
  name: string;
  state: string;
  progress: number | null;
  failed: boolean;
}

export interface Chip {
  set(state: ChipState): void;
  remove(): void;
}

const GLYPH: Record<MakeKind, string> = { object: 'cube', character: 'spFigure', world: 'globe' };
const LIFT = 0.15;
const CHIP_GAP = 8;
const RING_POINTS = 48;

interface Entry {
  node: HTMLElement;
  anchor: THREE.Vector3 | null;
  marker: THREE.Object3D | null;
}

function makeMarker(ctx: SceneContext, spot: Spot, radius: number, height: number): THREE.Object3D {
  const colour = readTheme(ctx.host).outline;
  const material = new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity: 0.9 });
  const ring: THREE.Vector3[] = [];
  for (let i = 0; i < RING_POINTS; i++) {
    const a = (i / RING_POINTS) * Math.PI * 2;
    ring.push(new THREE.Vector3(Math.cos(a) * radius, 0.004, Math.sin(a) * radius));
  }
  const group = new THREE.Group();
  group.add(new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(ring), material));
  group.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, height, 0)]), material));
  group.position.set(spot.x, spot.y, spot.z);
  group.traverse((n) => {
    n.layers.set(EDITOR_LAYER);
    n.userData.fcUnpickable = true;
  });
  return group;
}

function dropMarker(marker: THREE.Object3D): void {
  marker.removeFromParent();
  marker.traverse((n) => {
    const line = n as THREE.Line;
    if (!line.isLine) return;
    line.geometry.dispose();
    (line.material as THREE.Material).dispose();
  });
}

export class Chips {
  private readonly layer: HTMLElement;
  private readonly tray: HTMLElement;
  private readonly entries = new Set<Entry>();
  private readonly point = new THREE.Vector3();

  constructor(private readonly ctx: SceneContext) {
    this.layer = el('<div class="fc-mk-layer"><div class="fc-mk-tray" role="status" aria-live="polite"></div></div>');
    this.tray = q(this.layer, '.fc-mk-tray');
    ctx.slots.overlay.appendChild(this.layer);
    ctx.view.onFrame(() => this.place());
    ctx.view.events.on('size', () => this.place());
    ctx.editor.on('mode', () => this.place());
  }

  add(kind: MakeKind, spot: Spot | null, size: number, onCancel: () => void): Chip {
    const node = el(
      `<div class="fc-mk-chip"><span class="fc-mk-ico">${icon(GLYPH[kind], 14)}</span>` +
        '<span class="fc-mk-txt"><span class="fc-mk-name"></span><span class="fc-mk-state"></span></span>' +
        `<button type="button" class="fc-mk-x" aria-label="${t('Cancel')}" title="${t('Cancel')}">${icon('close', 12)}</button>` +
        '<span class="fc-mk-bar" hidden><i></i></span></div>',
    );
    const name = q(node, '.fc-mk-name');
    const state = q(node, '.fc-mk-state');
    const bar = q(node, '.fc-mk-bar');
    const fill = q(bar, 'i');
    q<HTMLButtonElement>(node, '.fc-mk-x').addEventListener('click', onCancel);
    const entry: Entry = { node, anchor: null, marker: null };
    if (spot) {
      entry.anchor = new THREE.Vector3(spot.x, spot.y + size + LIFT, spot.z);
      entry.marker = makeMarker(this.ctx, spot, kind === 'character' ? 0.35 : Math.max(0.12, Math.min(1.2, size / 2)), size);
      this.ctx.view.scene.add(entry.marker);
      node.classList.add('is-anchored');
      this.layer.appendChild(node);
    } else {
      this.tray.appendChild(node);
    }
    this.entries.add(entry);
    this.place();
    this.ctx.view.requestRender();
    return {
      set: (s) => {
        setText(name, s.name);
        setText(state, s.state);
        setClass(node, 'is-failed', s.failed);
        setHidden(bar, s.progress === null);
        if (s.progress !== null) setStyleVar(fill, '--p', String(Math.max(0, Math.min(1, s.progress))));
        this.place();
      },
      remove: () => {
        this.entries.delete(entry);
        node.remove();
        if (entry.marker) dropMarker(entry.marker);
        this.ctx.view.requestRender();
      },
    };
  }

  private ceiling(h: number): number {
    const root = this.ctx.slots.modal.querySelector<HTMLElement>('.fc-shot');
    if (!root || root.hidden) return h;
    const base = this.layer.getBoundingClientRect();
    const z = rootZoom();
    let top = Infinity;
    for (const part of Array.from(root.querySelectorAll<HTMLElement>('.fc-shot-bar, .fc-shot-float:not([hidden])'))) {
      const box = part.getBoundingClientRect();
      if (box.height > 0) top = Math.min(top, (box.top - base.top) / z);
    }
    return Number.isFinite(top) ? Math.max(0, Math.round(top - CHIP_GAP)) : h;
  }

  private place(): void {
    const { view, editor } = this.ctx;
    const hide = view.inCameraView || editor.mode !== 'build';
    const w = this.layer.offsetWidth;
    const h = this.layer.offsetHeight;
    view.camera.updateMatrixWorld();
    const ceiling = this.ceiling(h);
    for (const e of this.entries) {
      if (!e.anchor) continue;
      if (e.marker) e.marker.visible = !hide;
      this.point.copy(e.anchor).project(view.camera);
      const off = hide || this.point.z > 1 || w < 2;
      setHidden(e.node, off);
      if (off) continue;
      const x = Math.round((this.point.x * 0.5 + 0.5) * w);
      const y = Math.min(Math.round((-this.point.y * 0.5 + 0.5) * h), ceiling);
      const value = `${x}px ${y}px`;
      if (e.node.style.translate !== value) e.node.style.translate = value;
    }
  }
}
