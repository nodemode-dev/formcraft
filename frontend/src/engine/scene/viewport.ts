import { Emitter } from '../emitter';

export type DisplayMode = 'solid' | 'wire' | 'solid-wire' | 'material' | 'bounds';
export type ObjectDisplay = 'inherit' | 'wire' | 'bounds' | 'no-render';
export type Overlay = 'axes' | 'lights' | 'cameras' | 'outline' | 'backface';
export type ViewPreset = 'front' | 'back' | 'left' | 'right' | 'top' | 'bottom';

export const DISPLAY_MODES: ReadonlyArray<{ id: DisplayMode; label: string }> = [
  { id: 'solid', label: 'Solid' },
  { id: 'wire', label: 'Wireframe' },
  { id: 'solid-wire', label: 'Solid with wire' },
  { id: 'material', label: 'Material preview' },
  { id: 'bounds', label: 'Bounding box' },
];

export const OBJECT_DISPLAYS: ReadonlyArray<{ id: ObjectDisplay; label: string }> = [
  { id: 'inherit', label: 'Viewport setting' },
  { id: 'wire', label: 'Wireframe' },
  { id: 'bounds', label: 'Bounding box' },
  { id: 'no-render', label: 'Hidden in render' },
];

export const OVERLAYS: ReadonlyArray<{ id: Overlay; label: string }> = [
  { id: 'axes', label: 'Axes' },
  { id: 'lights', label: 'Light helpers' },
  { id: 'cameras', label: 'Camera helpers' },
  { id: 'outline', label: 'Selection outline' },
  { id: 'backface', label: 'Backface culling' },
];

export const VIEW_PRESETS: Readonly<Record<ViewPreset, { yaw: number; pitch: number; label: string }>> = {
  front: { yaw: 0, pitch: 0, label: 'Front' },
  back: { yaw: Math.PI, pitch: 0, label: 'Back' },
  right: { yaw: Math.PI / 2, pitch: 0, label: 'Right' },
  left: { yaw: -Math.PI / 2, pitch: 0, label: 'Left' },
  top: { yaw: 0, pitch: -Math.PI / 2, label: 'Top' },
  bottom: { yaw: 0, pitch: Math.PI / 2, label: 'Bottom' },
};

export interface NavPrefs {
  invertZoom: boolean;
  orbitSpeed: number;
  trackpad: boolean;
}

export const NAV_STORAGE_KEY = 'formcraft.scene.nav';
export const ORBIT_SPEED_MIN = 0.25;
export const ORBIT_SPEED_MAX = 3;

type ViewportEvents = { display: []; prefs: []; object: [id: string] };

const DEFAULT_OVERLAYS: Readonly<Record<Overlay, boolean>> = { axes: true, lights: true, cameras: true, outline: true, backface: false };

function detectMac(): boolean {
  try {
    return typeof navigator !== 'undefined' && /Mac/.test(navigator.platform || navigator.userAgent);
  } catch {
    return false;
  }
}

export class ViewportState {
  private readonly emitter = new Emitter<ViewportEvents>();
  private mode_: DisplayMode = 'material';
  private ortho_ = false;
  private readonly overlays: Record<Overlay, boolean> = { ...DEFAULT_OVERLAYS };
  private readonly objects = new Map<string, ObjectDisplay>();
  private prefs_: NavPrefs = { invertZoom: false, orbitSpeed: 1, trackpad: detectMac() };

  constructor() {
    this.load();
  }

  on<E extends keyof ViewportEvents>(event: E, fn: (...args: ViewportEvents[E]) => void): () => void {
    return this.emitter.on(event, fn);
  }

  get mode(): DisplayMode {
    return this.mode_;
  }

  get ortho(): boolean {
    return this.ortho_;
  }

  get prefs(): Readonly<NavPrefs> {
    return this.prefs_;
  }

  setMode(mode: DisplayMode): boolean {
    if (mode === this.mode_ || !DISPLAY_MODES.some((m) => m.id === mode)) return false;
    this.mode_ = mode;
    this.emitter.emit('display');
    return true;
  }

  cycleMode(): DisplayMode {
    const i = DISPLAY_MODES.findIndex((m) => m.id === this.mode_);
    this.setMode(DISPLAY_MODES[(i + 1) % DISPLAY_MODES.length].id);
    return this.mode_;
  }

  toggleWire(): boolean {
    return this.setMode(this.mode_ === 'wire' ? 'material' : 'wire');
  }

  setOrtho(on: boolean): boolean {
    if (on === this.ortho_) return false;
    this.ortho_ = on;
    this.emitter.emit('display');
    return true;
  }

  overlay(id: Overlay): boolean {
    return this.overlays[id];
  }

  setOverlay(id: Overlay, on: boolean): boolean {
    if (!(id in this.overlays) || this.overlays[id] === on) return false;
    this.overlays[id] = on;
    this.emitter.emit('display');
    return true;
  }

  toggleOverlay(id: Overlay): boolean {
    return this.setOverlay(id, !this.overlays[id]);
  }

  objectDisplay(id: string): ObjectDisplay {
    return this.objects.get(id) ?? 'inherit';
  }

  hasObjectDisplays(): boolean {
    return this.objects.size > 0;
  }

  objectEntries(): IterableIterator<[string, ObjectDisplay]> {
    return this.objects.entries();
  }

  setObjectDisplay(id: string, display: ObjectDisplay): boolean {
    if (!OBJECT_DISPLAYS.some((d) => d.id === display) || this.objectDisplay(id) === display) return false;
    if (display === 'inherit') this.objects.delete(id);
    else this.objects.set(id, display);
    this.emitter.emit('object', id);
    this.emitter.emit('display');
    return true;
  }

  forget(id?: string): void {
    if (id === undefined) {
      if (this.objects.size === 0) return;
      this.objects.clear();
    } else if (!this.objects.delete(id)) return;
    this.emitter.emit('display');
  }

  saved(): { display: DisplayMode; ortho: boolean; overlays: Record<Overlay, boolean> } {
    return { display: this.mode_, ortho: this.ortho_, overlays: { ...this.overlays } };
  }

  restore(p: { display?: string; ortho?: boolean; overlays?: Record<string, boolean> }): void {
    let changed = false;
    const mode = DISPLAY_MODES.find((m) => m.id === p.display)?.id;
    if (mode && mode !== this.mode_) {
      this.mode_ = mode;
      changed = true;
    }
    if (typeof p.ortho === 'boolean' && p.ortho !== this.ortho_) {
      this.ortho_ = p.ortho;
      changed = true;
    }
    for (const id of Object.keys(this.overlays) as Overlay[]) {
      const want = p.overlays?.[id];
      if (typeof want === 'boolean' && want !== this.overlays[id]) {
        this.overlays[id] = want;
        changed = true;
      }
    }
    if (changed) this.emitter.emit('display');
  }

  setPrefs(next: Partial<NavPrefs>): void {
    const merged: NavPrefs = { ...this.prefs_, ...next };
    merged.orbitSpeed = Math.min(ORBIT_SPEED_MAX, Math.max(ORBIT_SPEED_MIN, Number(merged.orbitSpeed) || 1));
    this.prefs_ = merged;
    try {
      localStorage.setItem(NAV_STORAGE_KEY, JSON.stringify(merged));
    } catch {
      return void this.emitter.emit('prefs');
    }
    this.emitter.emit('prefs');
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(NAV_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as Partial<NavPrefs>;
      this.prefs_ = {
        invertZoom: saved.invertZoom === true,
        orbitSpeed: Math.min(ORBIT_SPEED_MAX, Math.max(ORBIT_SPEED_MIN, Number(saved.orbitSpeed) || 1)),
        trackpad: typeof saved.trackpad === 'boolean' ? saved.trackpad : this.prefs_.trackpad,
      };
    } catch {
      return;
    }
  }
}
