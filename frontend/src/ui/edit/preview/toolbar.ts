import type { EditStore } from '../../../engine/edit/store';
import { formatTimecode, frameStart, frameTicks, parseTimecode } from '../../../engine/edit/time';
import type { Tick } from '../../../engine/edit/types';
import { el, q, setAttr, setClass, setDisabled, setText, setTitle, setValue } from '../../dom';
import { toast } from '../../toasts';
import { saveBlob } from '../../save-media';
import type { PreviewApi } from '../context';
import { pvIcon } from './icons';
import type { Overlay } from './overlay';
import type { PreviewQuality, Stage } from './stage';
import type { PlayTransport } from './transport';

const PRESETS: ReadonlyArray<{ label: string; percent: number }> = [
  { label: '25%', percent: 25 },
  { label: '50%', percent: 50 },
  { label: '100%', percent: 100 },
  { label: '200%', percent: 200 },
];

const QUALITY: ReadonlyArray<{ label: string; q: PreviewQuality }> = [
  { label: 'Full', q: 1 },
  { label: 'Half', q: 0.5 },
  { label: 'Quarter', q: 0.25 },
];

const btn = (cls: string, icon: string, label: string): string =>
  `<button type="button" class="fc-pv-btn ${cls}" aria-label="${label}" title="${label}">${pvIcon(icon)}</button>`;

export class Toolbar {
  readonly root: HTMLElement;
  private readonly tc: HTMLInputElement;
  private readonly dur: HTMLElement;
  private readonly play: HTMLButtonElement;
  private readonly back: HTMLButtonElement;
  private readonly fwd: HTMLButtonElement;
  private readonly vol: HTMLInputElement;
  private readonly mute: HTMLButtonElement;
  private readonly maskBtn: HTMLButtonElement;
  private readonly zoom: HTMLButtonElement;
  private readonly menu: HTMLElement;
  private readonly full: HTMLButtonElement;
  private readonly snap: HTMLButtonElement;
  private offs: Array<() => void> = [];

  constructor(
    host: HTMLElement,
    private readonly fsTarget: HTMLElement,
    private readonly store: EditStore,
    private readonly transport: PlayTransport,
    private readonly stage: Stage,
    private readonly overlay: Overlay,
    private readonly preview: PreviewApi,
  ) {
    this.root = el(
      '<div class="fc-pv-bar">' +
        '<div class="fc-pv-group fc-pv-left">' +
        '<input class="fc-pv-tc" type="text" spellcheck="false" autocomplete="off" aria-label="Timecode" title="Timecode, type a time and press Enter" value="00:00:00">' +
        '<span class="fc-pv-dur" aria-label="Project length"></span></div>' +
        '<div class="fc-pv-group fc-pv-mid">' +
        btn('fc-pv-back', 'stepBack', 'Previous frame') +
        `<button type="button" class="fc-pv-btn fc-pv-play" aria-label="Play" title="Play">${pvIcon('play')}${pvIcon('pause')}</button>` +
        btn('fc-pv-fwd', 'stepForward', 'Next frame') +
        '</div>' +
        '<div class="fc-pv-group fc-pv-right">' +
        `<button type="button" class="fc-pv-btn fc-pv-mute" aria-label="Mute" title="Mute">${pvIcon('volume')}${pvIcon('muted')}</button>` +
        '<input class="fc-pv-vol" type="range" min="0" max="1" step="0.01" aria-label="Volume">' +
        `<button type="button" class="fc-pv-btn fc-pv-mask" aria-label="Edit mask" title="Edit mask" aria-pressed="false">${pvIcon('mask')}</button>` +
        '<div class="fc-pv-zoomwrap">' +
        `<button type="button" class="fc-pv-btn fc-pv-zoom" aria-haspopup="true" aria-expanded="false" title="Zoom"><span class="fc-pv-zoom-label">Fit</span>${pvIcon('chevronUp')}</button>` +
        '<div class="fc-pv-menu" role="menu" hidden>' +
        PRESETS.map((p) => `<button type="button" role="menuitem" class="fc-pv-item" data-percent="${p.percent}">${p.label}</button>`).join('') +
        '<button type="button" role="menuitem" class="fc-pv-item" data-fit="1">Fit</button>' +
        '<div class="fc-pv-menu-sep" role="separator"></div><div class="fc-pv-menu-head">Preview quality</div>' +
        QUALITY.map((p) => `<button type="button" role="menuitemradio" aria-checked="false" class="fc-pv-item" data-quality="${p.q}">${p.label}</button>`).join('') +
        '</div></div>' +
        btn('fc-pv-snap', 'camera', 'Save a picture of this frame') +
        btn('fc-pv-full', 'expand', 'Full screen') +
        '</div></div>',
    );
    host.append(this.root);
    this.tc = q<HTMLInputElement>(this.root, '.fc-pv-tc');
    this.dur = q(this.root, '.fc-pv-dur');
    this.play = q<HTMLButtonElement>(this.root, '.fc-pv-play');
    this.back = q<HTMLButtonElement>(this.root, '.fc-pv-back');
    this.fwd = q<HTMLButtonElement>(this.root, '.fc-pv-fwd');
    this.vol = q<HTMLInputElement>(this.root, '.fc-pv-vol');
    this.mute = q<HTMLButtonElement>(this.root, '.fc-pv-mute');
    this.maskBtn = q<HTMLButtonElement>(this.root, '.fc-pv-mask');
    this.zoom = q<HTMLButtonElement>(this.root, '.fc-pv-zoom');
    this.menu = q(this.root, '.fc-pv-menu');
    this.full = q<HTMLButtonElement>(this.root, '.fc-pv-full');
    this.snap = q<HTMLButtonElement>(this.root, '.fc-pv-snap');
    this.wire();
    this.patchAll();
  }

  private fps() {
    return this.store.doc.fps;
  }

  private wire(): void {
    this.play.dataset.tipKeys = 'edit.playPause';
    this.back.dataset.tipKeys = 'edit.stepBack';
    this.fwd.dataset.tipKeys = 'edit.stepForward';
    this.play.addEventListener('click', () => this.transport.toggle());
    this.back.addEventListener('click', () => this.step(-1));
    this.fwd.addEventListener('click', () => this.step(1));
    this.mute.addEventListener('click', () => this.transport.setMuted(!this.transport.muted));
    this.vol.addEventListener('input', () => this.transport.setVolume(Number(this.vol.value)));
    this.maskBtn.addEventListener('click', () => this.overlay.setMaskMode(!this.overlay.maskMode));
    this.snap.addEventListener('click', () => void this.snapshot());
    this.full.addEventListener('click', () => void this.toggleFull());
    this.zoom.addEventListener('click', () => this.setMenu(!!this.menu.hidden));
    this.menu.addEventListener('click', (e) => {
      const item = (e.target as Element).closest<HTMLElement>('.fc-pv-item');
      if (!item) return;
      if (item.dataset.quality) this.stage.setQuality(Number(item.dataset.quality) as PreviewQuality);
      else if (item.dataset.fit) this.stage.fit();
      else this.stage.setPercent(Number(item.dataset.percent));
      this.setMenu(false);
    });
    const away = (e: Event): void => {
      if (!this.menu.hidden && !(e.target as Element).closest('.fc-pv-zoomwrap')) this.setMenu(false);
    };
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !this.menu.hidden) {
        this.setMenu(false);
        this.zoom.focus();
      }
    };
    document.addEventListener('pointerdown', away, true);
    document.addEventListener('keydown', esc);
    const fsChange = (): void => this.patchFull();
    document.addEventListener('fullscreenchange', fsChange);
    this.offs.push(
      () => document.removeEventListener('pointerdown', away, true),
      () => document.removeEventListener('keydown', esc),
      () => document.removeEventListener('fullscreenchange', fsChange),
    );

    this.tc.addEventListener('focus', () => this.tc.select());
    this.tc.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        const t = parseTimecode(this.tc.value, this.fps());
        if (t === null) {
          this.flagBad();
          this.patchTime();
        } else {
          this.transport.seek(t);
          this.patchTime();
        }
        this.tc.blur();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        this.patchTime();
        this.tc.blur();
      }
    });
    this.tc.addEventListener('keyup', (e) => e.stopPropagation());
    this.tc.addEventListener('blur', () => this.patchTime());

    this.offs.push(
      this.transport.onTick(() => this.patchTime()),
      this.transport.onState(() => this.patchPlay()),
      this.transport.onLevel(() => this.patchLevel()),
      this.store.on('change', () => this.patchProject()),
      this.store.on('selection', () => this.patchMask()),
      this.overlay.onMode(() => this.patchMask()),
      this.stage.onView(() => this.patchZoom()),
    );
  }

  private flagBad(): void {
    setClass(this.tc, 'is-bad', true);
    window.setTimeout(() => setClass(this.tc, 'is-bad', false), 600);
  }

  private step(dir: number): void {
    const fps = this.fps();
    const cur = Math.round(this.transport.playhead / frameTicks(fps));
    this.transport.pause();
    this.transport.seek(frameStart(cur + dir, fps));
  }

  private setMenu(open: boolean): void {
    if (this.menu.hidden !== !open) this.menu.hidden = !open;
    setAttr(this.zoom, 'aria-expanded', open ? 'true' : 'false');
  }

  private async snapshot(): Promise<void> {
    if (this.store.duration() <= 0) {
      toast('Project is empty', 'info', { key: 'edit-snapshot' });
      return;
    }
    const blob = await this.preview.snapshotPng();
    if (!blob) {
      toast('The picture could not be saved.', 'error', { key: 'edit-snapshot' });
      return;
    }
    await saveBlob(blob, `frame-${formatTimecode(this.transport.playhead, this.fps()).replace(/:/g, '-')}.png`, 'Save frame');
  }

  private async toggleFull(): Promise<void> {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await this.fsTarget.requestFullscreen();
    } catch {
      toast('Full screen is not available here.', 'warning', { key: 'edit-fullscreen' });
    }
  }

  private patchTime(): void {
    const t: Tick = this.transport.playhead;
    const text = formatTimecode(t, this.fps());
    if (document.activeElement !== this.tc) setValue(this.tc, text);
  }

  private patchProject(): void {
    const d = this.store.duration();
    setText(this.dur, `/ ${formatTimecode(d, this.fps())}`);
    setDisabled(this.play, d <= 0);
    setDisabled(this.back, d <= 0);
    setDisabled(this.fwd, d <= 0);
    this.patchTime();
    this.patchMask();
  }

  private patchPlay(): void {
    const on = this.transport.playing;
    setClass(this.play, 'is-playing', on);
    setAttr(this.play, 'aria-label', on ? 'Pause' : 'Play');
    setTitle(this.play, on ? 'Pause' : 'Play');
  }

  private patchLevel(): void {
    setClass(this.mute, 'is-muted', this.transport.muted || this.transport.volume === 0);
    setValue(this.vol, String(this.transport.muted ? 0 : this.transport.volume));
  }

  private patchMask(): void {
    const id = this.store.selection.clips.length === 1 ? this.store.selection.clips[0] : null;
    const hit = id ? this.store.elementById(id) : null;
    const can = !!hit && !!hit.el.mask;
    setDisabled(this.maskBtn, !can);
    setClass(this.maskBtn, 'is-on', this.overlay.maskMode);
    setAttr(this.maskBtn, 'aria-pressed', this.overlay.maskMode ? 'true' : 'false');
  }

  private patchZoom(): void {
    setText(q(this.zoom, '.fc-pv-zoom-label'), this.stage.label());
    const now = String(this.stage.quality);
    for (const item of this.menu.querySelectorAll<HTMLElement>('[data-quality]')) setAttr(item, 'aria-checked', item.dataset.quality === now ? 'true' : 'false');
    setTitle(this.zoom, this.stage.quality === 1 ? 'Zoom' : `Zoom, preview at ${this.stage.quality === 0.5 ? 'half' : 'quarter'} quality`);
  }

  private patchFull(): void {
    const on = document.fullscreenElement === this.fsTarget;
    setClass(this.full, 'is-on', on);
    setTitle(this.full, on ? 'Leave full screen' : 'Full screen');
  }

  private patchAll(): void {
    this.patchProject();
    this.patchPlay();
    this.patchLevel();
    this.patchZoom();
    this.patchFull();
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs = [];
    this.root.remove();
  }
}
