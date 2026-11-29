import * as THREE from 'three';
import './nav.css';
import { commands } from '../../../engine/commands';
import { shortcuts } from '../../../engine/shortcuts';
import { DISPLAY_MODES, OBJECT_DISPLAYS, ORBIT_SPEED_MAX, ORBIT_SPEED_MIN, OVERLAYS, type ViewportState } from '../../../engine/scene/viewport';
import { el } from '../../dom';
import { t } from '../../i18n';
import { icon } from '../../icons';

const R = 26;
const AXES: ReadonlyArray<{ k: string; v: THREE.Vector3; cmd: string; label: string; cls: string }> = [
  { k: 'x', v: new THREE.Vector3(1, 0, 0), cmd: 'scene.viewRight', label: 'X', cls: 'x' },
  { k: 'y', v: new THREE.Vector3(0, 1, 0), cmd: 'scene.viewTop', label: 'Y', cls: 'y' },
  { k: 'z', v: new THREE.Vector3(0, 0, 1), cmd: 'scene.viewFront', label: 'Z', cls: 'z' },
  { k: '-x', v: new THREE.Vector3(-1, 0, 0), cmd: 'scene.viewLeft', label: '', cls: 'x' },
  { k: '-y', v: new THREE.Vector3(0, -1, 0), cmd: 'scene.viewBottom', label: '', cls: 'y' },
  { k: '-z', v: new THREE.Vector3(0, 0, -1), cmd: 'scene.viewBack', label: '', cls: 'z' },
];

const DISPLAY_CMD: Record<string, string> = {
  solid: 'scene.displaySolid',
  wire: 'scene.displayWire',
  'solid-wire': 'scene.displaySolidWire',
  material: 'scene.displayMaterial',
  bounds: 'scene.displayBounds',
};

const OVERLAY_CMD: Record<string, string> = {
  axes: 'scene.overlayAxes',
  lights: 'scene.overlayLights',
  cameras: 'scene.overlayCameras',
  outline: 'scene.overlayOutline',
  backface: 'scene.overlayBackface',
};

const OBJECT_CMD: Record<string, string> = {
  inherit: 'scene.displayAsInherit',
  wire: 'scene.displayAsWire',
  bounds: 'scene.displayAsBounds',
  'no-render': 'scene.displayAsNoRender',
};

export interface NavDeps {
  viewport: ViewportState;
  grid(): boolean;
  selected(): string | null;
  ortho(): boolean;
}

function keyOf(action: string): string {
  return shortcuts.label(action);
}

function helpRows(mac: boolean): Array<[string, string]> {
  return [
    [t('Orbit'), mac ? t('Left drag, Option drag or middle drag') : t('Left drag, Alt drag or middle drag')],
    [t('Pan'), t('Shift and middle drag, Space and drag, or two-finger scroll in trackpad mode')],
    [t('Zoom'), t('Scroll wheel or pinch, toward the pointer')],
    [t('Fly'), t('Hold the right button, then W A S D to move and Q E for down and up; scroll to change speed')],
    [t('Frame'), t('F frames the selection, or everything when nothing is selected; double-click an object to focus it')],
    [t('Views'), mac ? t('Numpad or 1, 3, 7 for front, right, top; with Command or Option for the opposite side; 5 for orthographic') : t('Numpad or 1, 3, 7 for front, right, top; with Ctrl or Alt for the opposite side; 5 for orthographic')],
    [t('Reset'), t('Home puts the view back where it started')],
    [t('Display'), t('Z opens the display menu; Shift Z switches wireframe')],
  ];
}

export class NavUi {
  readonly root: HTMLElement;
  private readonly svg: SVGSVGElement;
  private readonly dots = new Map<string, { dot: SVGCircleElement; line: SVGLineElement | null; text: SVGTextElement | null }>();
  private readonly displayPop: HTMLElement;
  private readonly helpPop: HTMLElement;
  private readonly orthoLabel: HTMLElement;
  private readonly displayBtn: HTMLButtonElement;
  private readonly helpBtn: HTMLButtonElement;
  private lastSig = '';
  private readonly offs: Array<() => void> = [];

  constructor(parent: HTMLElement, private readonly deps: NavDeps) {
    const mac = shortcuts.isMac;
    const axisMarkup = AXES.map((a) => {
      const pos = !a.k.startsWith('-');
      return (
        (pos ? `<line class="fc-sc-axis-line is-${a.cls}" data-k="${a.k}" x1="0" y1="0" x2="0" y2="0"></line>` : '') +
        `<circle class="fc-sc-axis-dot is-${a.cls}${pos ? '' : ' is-neg'}" data-k="${a.k}" r="${pos ? 8 : 6}" cx="0" cy="0"><title>${t('Snap to this view')}</title></circle>` +
        (pos ? `<text class="fc-sc-axis-label" data-k="${a.k}" x="0" y="0">${a.label}</text>` : '')
      );
    }).join('');
    const radio = (group: string, items: ReadonlyArray<{ id: string; label: string }>, role: string): string =>
      items.map((i) => `<button type="button" class="fc-sc-pop-item" role="${role}" data-${group}="${i.id}" aria-checked="false"><span class="fc-sc-pop-tick">${icon('check', 12)}</span><span>${t(i.label)}</span></button>`).join('');
    const rows = helpRows(mac).map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('');
    this.root = el(
      '<div class="fc-sc-nav">' +
        `<svg class="fc-sc-axes" viewBox="-36 -36 72 72" width="72" height="72" role="group" aria-label="${t('View orientation')}">${axisMarkup}</svg>` +
        '<div class="fc-sc-navbar">' +
        `<button type="button" class="fc-sc-navbtn" data-k="display" aria-haspopup="menu" aria-expanded="false" title="${t('Display')}">${icon('cube', 14)}</button>` +
        `<button type="button" class="fc-sc-navbtn is-text" data-k="ortho" title="${t('Switch between perspective and orthographic')}"><span data-k="ortho-label">${t('Persp')}</span></button>` +
        `<button type="button" class="fc-sc-navbtn" data-k="frame" title="${t('Frame')}">${icon('fit', 14)}</button>` +
        `<button type="button" class="fc-sc-navbtn" data-k="home" title="${t('Reset the view')}">${icon('home', 14)}</button>` +
        `<button type="button" class="fc-sc-navbtn" data-k="help" aria-haspopup="dialog" aria-expanded="false" title="${t('Navigation')}">${icon('help', 14)}</button>` +
        '</div>' +
        `<div class="fc-sc-pop" data-pop="display" role="menu" aria-label="${t('Display')}" hidden>` +
        `<p class="fc-sc-pop-head">${t('Display')}</p>${radio('mode', DISPLAY_MODES, 'menuitemradio')}` +
        `<p class="fc-sc-pop-head">${t('Show')}</p>${radio('overlay', [{ id: 'grid', label: 'Grid' }, ...OVERLAYS], 'menuitemcheckbox')}` +
        `<p class="fc-sc-pop-head">${t('Selected object displays as')}</p>${radio('object', OBJECT_DISPLAYS, 'menuitemradio')}` +
        '</div>' +
        `<div class="fc-sc-pop is-help" data-pop="help" role="dialog" aria-label="${t('Navigation')}" hidden>` +
        `<p class="fc-sc-pop-head">${t('Navigation')}</p><dl class="fc-sc-help">${rows}</dl>` +
        `<p class="fc-sc-pop-head">${t('Settings')}</p>` +
        `<label class="fc-sc-pop-row"><input type="checkbox" data-pref="trackpad"><span>${t('Trackpad mode (two fingers pan, pinch zooms)')}</span></label>` +
        `<label class="fc-sc-pop-row"><input type="checkbox" data-pref="invertZoom"><span>${t('Invert zoom')}</span></label>` +
        `<label class="fc-sc-pop-row is-range"><span>${t('Orbit speed')}</span><input type="range" data-pref="orbitSpeed" min="${ORBIT_SPEED_MIN}" max="${ORBIT_SPEED_MAX}" step="0.05"></label>` +
        '</div>' +
        '</div>',
    );
    this.svg = this.root.querySelector('.fc-sc-axes') as SVGSVGElement;
    for (const a of AXES) {
      this.dots.set(a.k, {
        dot: this.svg.querySelector(`circle[data-k="${a.k}"]`) as SVGCircleElement,
        line: this.svg.querySelector(`line[data-k="${a.k}"]`),
        text: this.svg.querySelector(`text[data-k="${a.k}"]`),
      });
    }
    this.displayPop = this.root.querySelector('[data-pop="display"]') as HTMLElement;
    this.helpPop = this.root.querySelector('[data-pop="help"]') as HTMLElement;
    this.orthoLabel = this.root.querySelector('[data-k="ortho-label"]') as HTMLElement;
    this.displayBtn = this.root.querySelector('[data-k="display"]') as HTMLButtonElement;
    this.helpBtn = this.root.querySelector('[data-k="help"]') as HTMLButtonElement;
    this.displayBtn.title = this.titled(t('Display'), 'scene.displayMenu');
    this.helpBtn.title = this.titled(t('Navigation'), 'scene.navHelp');
    parent.append(this.root);
    this.root.addEventListener('click', this.onClick);
    this.root.addEventListener('input', this.onInput);
    window.addEventListener('pointerdown', this.onOutside, true);
    window.addEventListener('keydown', this.onKey, true);
    this.offs.push(deps.viewport.on('display', () => this.paintState()), deps.viewport.on('prefs', () => this.paintPrefs()), commands.on('change', () => this.paintState()));
    this.paintState();
    this.paintPrefs();
  }

  private titled(label: string, action: string): string {
    const k = keyOf(action);
    return k ? `${label} (${k})` : label;
  }

  setRoom(px: number): void {
    this.root.style.setProperty('--fc-sc-nav-room', `${Math.max(120, Math.round(px))}px`);
  }

  setTop(px: number): void {
    if (px > 0) this.root.style.setProperty('--fc-sc-nav-top', `${Math.round(px)}px`);
    else this.root.style.removeProperty('--fc-sc-nav-top');
  }

  orient(q: THREE.Quaternion): void {
    const sig = `${q.x.toFixed(4)},${q.y.toFixed(4)},${q.z.toFixed(4)},${q.w.toFixed(4)}`;
    if (sig === this.lastSig) return;
    this.lastSig = sig;
    const inv = q.clone().invert();
    const v = new THREE.Vector3();
    for (const a of AXES) {
      v.copy(a.v).applyQuaternion(inv);
      const x = (v.x * R).toFixed(2);
      const y = (-v.y * R).toFixed(2);
      const parts = this.dots.get(a.k);
      if (!parts) continue;
      parts.dot.setAttribute('cx', x);
      parts.dot.setAttribute('cy', y);
      parts.dot.classList.toggle('is-back', v.z < -0.05);
      parts.line?.setAttribute('x2', x);
      parts.line?.setAttribute('y2', y);
      parts.text?.setAttribute('x', x);
      parts.text?.setAttribute('y', y);
    }
  }

  toggleDisplay(force?: boolean): void {
    const open = force ?? this.displayPop.hidden;
    this.displayPop.hidden = !open;
    this.displayBtn.setAttribute('aria-expanded', String(open));
    if (open) {
      this.toggleHelp(false);
      this.paintState();
      (this.displayPop.querySelector('[aria-checked="true"]') as HTMLElement | null)?.focus({ preventScroll: true });
    }
  }

  toggleHelp(force?: boolean): void {
    const open = force ?? this.helpPop.hidden;
    this.helpPop.hidden = !open;
    this.helpBtn.setAttribute('aria-expanded', String(open));
    if (open) this.toggleDisplay(false);
  }

  get open(): boolean {
    return !this.displayPop.hidden || !this.helpPop.hidden;
  }

  paintState(): void {
    const vp = this.deps.viewport;
    const sel = this.deps.selected();
    for (const b of this.displayPop.querySelectorAll<HTMLButtonElement>('[data-mode]')) b.setAttribute('aria-checked', String(b.dataset.mode === vp.mode));
    for (const b of this.displayPop.querySelectorAll<HTMLButtonElement>('[data-overlay]')) {
      const id = b.dataset.overlay ?? '';
      const on = id === 'grid' ? this.deps.grid() : vp.overlay(id as never);
      b.setAttribute('aria-checked', String(on));
    }
    const current = sel ? vp.objectDisplay(sel) : null;
    for (const b of this.displayPop.querySelectorAll<HTMLButtonElement>('[data-object]')) {
      b.setAttribute('aria-checked', String(b.dataset.object === current));
      b.disabled = !sel;
    }
    const label = this.deps.ortho() ? t('Ortho') : t('Persp');
    if (this.orthoLabel.textContent !== label) this.orthoLabel.textContent = label;
  }

  private paintPrefs(): void {
    const p = this.deps.viewport.prefs;
    for (const input of this.helpPop.querySelectorAll<HTMLInputElement>('[data-pref]')) {
      const k = input.dataset.pref;
      if (k === 'orbitSpeed') input.value = String(p.orbitSpeed);
      else if (k === 'trackpad') input.checked = p.trackpad;
      else if (k === 'invertZoom') input.checked = p.invertZoom;
    }
  }

  private readonly onClick = (e: MouseEvent): void => {
    const target = e.target as Element;
    const dot = target.closest('circle[data-k]');
    if (dot) {
      const axis = AXES.find((a) => a.k === dot.getAttribute('data-k'));
      if (axis) void commands.run(axis.cmd);
      return;
    }
    const btn = target.closest('button') as HTMLButtonElement | null;
    if (!btn) return;
    if (btn.dataset.mode) void commands.run(DISPLAY_CMD[btn.dataset.mode]);
    else if (btn.dataset.overlay) void commands.run(btn.dataset.overlay === 'grid' ? 'scene.grid' : OVERLAY_CMD[btn.dataset.overlay]);
    else if (btn.dataset.object) void commands.run(OBJECT_CMD[btn.dataset.object]);
    else if (btn.dataset.k === 'display') this.toggleDisplay();
    else if (btn.dataset.k === 'help') this.toggleHelp();
    else if (btn.dataset.k === 'ortho') void commands.run('scene.viewOrtho');
    else if (btn.dataset.k === 'frame') void commands.run(this.deps.selected() ? 'scene.focus' : 'scene.frameAll');
    else if (btn.dataset.k === 'home') void commands.run('scene.viewHome');
    this.paintState();
  };

  private readonly onInput = (e: Event): void => {
    const input = e.target as HTMLInputElement;
    const k = input.dataset.pref;
    if (k === 'orbitSpeed') this.deps.viewport.setPrefs({ orbitSpeed: Number(input.value) });
    else if (k === 'trackpad') this.deps.viewport.setPrefs({ trackpad: input.checked });
    else if (k === 'invertZoom') this.deps.viewport.setPrefs({ invertZoom: input.checked });
  };

  private readonly onOutside = (e: PointerEvent): void => {
    if (!this.open || this.root.contains(e.target as Node)) return;
    this.toggleDisplay(false);
    this.toggleHelp(false);
  };

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.code !== 'Escape' || !this.open) return;
    e.preventDefault();
    e.stopPropagation();
    this.toggleDisplay(false);
    this.toggleHelp(false);
  };

  dispose(): void {
    window.removeEventListener('pointerdown', this.onOutside, true);
    window.removeEventListener('keydown', this.onKey, true);
    for (const off of this.offs) off();
    this.root.remove();
  }
}
