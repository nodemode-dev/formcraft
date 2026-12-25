import * as THREE from 'three';
import type { SparkRenderer } from '@sparkjsdev/spark';
import { commands } from '../../../engine/commands';
import { Emitter } from '../../../engine/emitter';
import { defaultViewPose } from '../../../engine/scene/doc';
import { VIEW_PRESETS, type ViewPreset } from '../../../engine/scene/viewport';
import { shortcuts } from '../../../engine/shortcuts';
import { studios } from '../../../engine/studios';
import type { EditorState } from '../../../engine/scene/editor-state';
import { OUTPUT_SIZES, isPackSky, type SceneObject, type SceneSource } from '../../../engine/scene/types';
import { anyDialogOpen } from '../../dialogs';
import { el } from '../../dom';
import { t } from '../../i18n';
import { toast } from '../../toasts';
import { rootZoom } from '../../viewers/stage';
import { EDITOR_LAYER, type Built, type Builder, type KitApi } from '../contract';
import { MESSAGES, SELECTION_ONLY, isAbort } from '../objects/common';
import { ContactShadows } from './contact';
import { Display } from './display';
import { NavUi } from './navui';
import { Environment, configureRenderer } from './environment';
import { Floor } from './floor';
import { FrameOverlay } from './frame-overlay';
import { Keys, WHEEL_UNIT, typing } from './fly';
import type { Rect } from './framing';
import { Gizmo } from './gizmo';
import { Grab, type GrabState } from './grab';
import { ObjectSync, type OptionalBuilt } from './objects';
import { Outline } from './outline';
import { OutputSession, type OutputFrame, type OutputHost, type PassKind } from './output';
import { Picker, type Hit } from './pick';
import type { ViewPort } from './port';
import { CameraRig, ZOOM_STEP, docWorld, type Beside } from './rig';
import { Stats } from './stats';
import { readTheme, watchTheme, type SceneTheme } from './theme';

export interface SceneViewOptions {
  stage: HTMLElement;
  frame: HTMLElement;
  overlay: HTMLElement;
  top: HTMLElement | null;
  source: SceneSource;
  editor: EditorState;
  port: ViewPort;
  builders: readonly Builder[];
  kit: KitApi;
  mediaUrl(id: string): string;
}

export type ViewEvents = {
  frame: [dt: number, time: number];
  size: [width: number, height: number];
  built: [id: string, built: Built];
  gone: [id: string];
  settled: [];
  grab: [state: GrabState & { active: boolean }];
  output: [active: boolean];
};

const FRAME_MS = 1000 / 60;
const CLICK_PX = 4;
const TOP_GAP = 16;
const PULSE_MS = 50;
const IDLE_GAP_MS = 250;
const MAX_NOTCHES = 3;
const LINE_PX = 16;

const PINCH_PER_DELTA = 0.035;
const FRONT_REACH = 8;
const FIGURE_POINTS = 1500;

type PressKind = 'orbit' | 'pan' | 'look' | 'zoom' | 'box';

interface Press {
  id: number;
  button: number;
  kind: PressKind;
  x: number;
  y: number;
  startX: number;
  startY: number;
  travel: number;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => window.setTimeout(resolve, ms));

function capture(canvas: HTMLElement, id: number, on: boolean): void {
  try {
    if (on) canvas.setPointerCapture(id);
    else canvas.releasePointerCapture(id);
  } catch {
    return;
  }
}

function reducedQuery(): MediaQueryList | null {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)');
  } catch {
    return null;
  }
}

export class SceneView {
  readonly canvas: HTMLCanvasElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly events = new Emitter<ViewEvents>();
  readonly rig: CameraRig;
  readonly sync: ObjectSync;
  readonly source: SceneSource;
  readonly editor: EditorState;
  readonly stats: Stats;

  private readonly stage: HTMLElement;
  private readonly top: HTMLElement | null;
  private readonly port: ViewPort;
  private readonly still: MediaQueryList | null;
  private pulseTimer = 0;
  private pulsing = false;
  private readonly env: Environment;
  private readonly contact: ContactShadows;
  private readonly floor: Floor;
  private readonly outline = new Outline();
  private readonly gizmo: Gizmo;
  private readonly grabber: Grab;
  private readonly picker: Picker;
  private readonly keys: Keys;
  private readonly frameBox: FrameOverlay;
  private readonly display: Display;
  readonly nav: NavUi;
  private hover = false;
  private spaceHeld = false;
  private spaceDragged = false;
  private readonly watchers: ResizeObserver[] = [];
  private readonly offs: Array<() => void> = [];
  private readonly holds = new Set<symbol>();
  private theme: SceneTheme;
  private raf = 0;
  private lastAt = 0;
  private flowing = false;
  private dirty = true;
  private visible = false;
  private active = false;
  private sizeW = 0;
  private sizeH = 0;
  private pixelRatio = 0;
  private press: Press | null = null;
  private pointer: { x: number; y: number } | null = null;
  private grabState: GrabState = { axis: null, exclude: false };
  private session: OutputSession | null = null;
  private spark: SparkRenderer | null = null;
  private sparkReady: Promise<void> | null = null;
  private sparkDirty = 0;
  private paused = 0;
  private selectedShown: string | null = null;
  private disposed = false;
  private revealed = false;

  constructor(opts: SceneViewOptions) {
    this.stage = opts.stage;
    this.top = opts.top;
    this.still = reducedQuery();
    this.source = opts.source;
    this.editor = opts.editor;
    this.port = opts.port;
    this.canvas = el<HTMLCanvasElement>('<canvas class="fc-sc-canvas" tabindex="-1"></canvas>');
    this.stage.prepend(this.canvas);
    try {
      this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch (err) {
      this.canvas.remove();
      throw err;
    }
    this.renderer.setClearColor(0x000000, 1);
    configureRenderer(this.renderer);
    this.canvas.addEventListener('webglcontextlost', this.onLost);
    this.canvas.addEventListener('webglcontextrestored', this.onRestored);

    this.theme = readTheme(this.stage);
    this.env = new Environment(this.scene, this.renderer);
    this.floor = new Floor(this.scene);
    this.frameBox = new FrameOverlay(opts.frame);
    this.stats = new Stats(opts.overlay);
    opts.overlay.append(this.marquee);

    this.sync = new ObjectSync({
      source: this.source,
      builders: opts.builders,
      kit: opts.kit,
      mediaUrl: opts.mediaUrl,
      requestRender: () => this.requestRender(),
      failed: (obj, err) => this.failed(obj, err),
      shown: (obj) => obj.visible && !(this.rig.inCameraView && obj.id === this.source.doc.activeCamera && obj.kind === 'camera'),
      prepare: (obj) => (obj.kind === 'splat' ? this.ensureSpark() : undefined),
    });
    this.scene.add(this.sync.content);
    this.contact = new ContactShadows(this.scene, this.renderer, this.sync, this.source, () => this.worldSplats, (x, y, z) => this.picker.floorBelow(x, y, z)?.y ?? null);
    this.display = new Display(this.scene, this.sync, this.source, this.editor.viewport);
    this.display.setTheme(this.theme);

    this.rig = new CameraRig({
      source: this.source,
      editor: this.editor,
      sync: this.sync,
      gestures: this.port,
      persistView: (pose) => this.port.persistView(pose),
      size: () => ({ width: this.stage.clientWidth, height: this.stage.clientHeight }),
    });
    this.rig.loadView(this.source.doc.view);
    this.nav = new NavUi(opts.overlay, {
      viewport: this.editor.viewport,
      grid: () => this.editor.grid,
      selected: () => this.source.selected,
      ortho: () => this.rig.ortho,
    });

    this.keys = new Keys(
      {
        allowed: (e) => this.keysOpen(e),
        looks: () => !this.editor.timelineOpen,
      },
      () => this.requestRender(),
    );

    this.gizmo = new Gizmo(this.rig.camera, this.canvas, this.scene, {
      gestures: this.port,
      grab: (id) => this.sync.hold(id),
      changed: () => this.requestRender(),
      dragging: (on) => {
        this.canvas.classList.toggle('is-gizmo', on);
        this.requestRender();
      },
    });
    this.picker = new Picker(this.rig.camera, this.canvas, this.sync, this.source, this.floor.ground);
    this.grabber = new Grab({
      canvas: this.canvas,
      camera: this.rig.camera,
      gestures: this.port,
      snapping: () => this.editor.snapping,
      nodeOf: (id) => this.sync.rootOf(id),
      transformOf: (id) => {
        const node = this.sync.rootOf(id);
        const obj = this.source.object(id);
        return node && obj ? { position: [node.position.x, node.position.y, node.position.z], rotation: obj.transform.rotation, scale: obj.transform.scale } : null;
      },
      hold: (id) => this.sync.hold(id),
      changed: () => this.requestRender(),
      active: (on) => {
        this.canvas.classList.toggle('is-grab', on);
        if (on) this.gizmo.detach();
        else this.refreshGizmo();
        this.events.emit('grab', { ...this.grabState, active: on });
      },
      state: (state) => {
        this.grabState = state;
        this.events.emit('grab', { ...state, active: this.grabber.running });
      },
    });

    this.wire();
    this.applyEnvironment();
    this.paintLook();
    this.syncGizmo();
    this.refreshGizmo();
    if (this.editor.cameraView) this.applyCameraView(true);
    this.stats.set(this.editor.stats);
    this.evaluate();
    this.measure();
    this.resize();
    this.requestRender();
  }

  private wire(): void {
    const canvas = this.canvas;
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onCancel);
    canvas.addEventListener('dblclick', this.onDouble);
    canvas.addEventListener('wheel', this.onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this.onMenu);
    canvas.addEventListener('pointerenter', this.onEnter);
    canvas.addEventListener('pointerleave', this.onLeave);
    window.addEventListener('pointermove', this.onTrack, true);
    window.addEventListener('keydown', this.onSpaceDown, true);
    window.addEventListener('keyup', this.onSpaceUp, true);
    window.addEventListener('blur', this.onSpaceReset);

    const size = new ResizeObserver(() => this.resize());
    size.observe(this.stage);
    this.watchers.push(size);

    const on = this.offs;
    const source = this.source;
    const editor = this.editor;
    on.push(
      source.on('reset', () => this.onReset()),
      source.on('selection', () => this.onSelection()),
      source.on('changed', (id, keys) => this.onChanged(id, keys)),
      source.on('env', (keys) => this.onEnv(keys)),
      source.on('added', () => this.requestRender()),
      source.on('removed', () => this.onRemoved()),
      source.on('order', () => this.requestRender()),
      editor.on('cameraView', (on) => this.applyCameraView(on)),
      editor.on('mode', (mode) => this.onMode(mode)),
      editor.on('grid', () => {
        this.paintLook();
        this.nav.paintState();
      }),
      editor.viewport.on('display', () => {
        this.rig.setOrtho(editor.viewport.ortho);
        this.nav.paintState();
        this.requestRender();
      }),
      editor.on('gizmo', () => {
        this.syncGizmo();
        this.refreshGizmo();
      }),
      editor.on('pose', () => this.refreshGizmo()),
      editor.on('busy', () => this.refreshGizmo()),
      editor.on('playhead', () => this.requestRender()),
      editor.on('playing', () => this.requestRender()),
      editor.on('panels', () => {
        this.syncStats();
        this.rig.reserve({});
        this.requestRender();
      }),
      this.sync.events.on('built', (id, built) => this.onBuilt(id, built)),
      this.sync.events.on('gone', (id) => this.events.emit('gone', id)),
      this.sync.events.on('settled', () => this.events.emit('settled')),
      studios.on('active', () => this.evaluate()),
    );
    const theme = watchTheme(this.stage, (next) => {
      this.theme = next;
      this.outline.pale.copy(next.outline);
      this.outline.deep.copy(next.outlineDeep);
      this.display.setTheme(next);
      this.paintLook();
    });
    this.offs.push(theme);
    document.addEventListener('visibilitychange', this.evaluate);
    this.offs.push(() => document.removeEventListener('visibilitychange', this.evaluate));
  }

  private measure(): void {
    const top = this.top;
    if (!top) return;
    const watcher = new ResizeObserver(() => this.reserveTop());
    watcher.observe(top);
    this.watchers.push(watcher);
    this.reserveTop();
  }

  private reserveTop(): void {
    const top = this.top;
    if (!top) return;
    const bar = top.getBoundingClientRect();
    const overlap = top.offsetHeight > 0 ? bar.bottom - this.stage.getBoundingClientRect().top : 0;
    const used = overlap > 0 ? overlap + TOP_GAP : 0;
    this.rig.reserve({ top: used });
    this.nav.setTop(used);
    this.requestRender();
  }

  get camera(): THREE.PerspectiveCamera {
    return this.rig.camera;
  }

  get content(): THREE.Group {
    return this.sync.content;
  }

  get running(): boolean {
    return this.active && this.visible && !this.disposed;
  }

  get grabbing(): boolean {
    return this.grabber.running;
  }

  get gizmoDragging(): boolean {
    return this.gizmo.dragging;
  }

  get inCameraView(): boolean {
    return this.rig.inCameraView;
  }

  get frameRect(): Rect | null {
    return this.rig.frame;
  }

  get outputActive(): boolean {
    return this.session !== null;
  }

  get pointerAt(): { x: number; y: number } | null {
    return this.pointer;
  }

  private readonly evaluate = (): void => {
    const was = this.active;
    this.active = studios.activeRoot === 'scene' && document.visibilityState === 'visible';
    if (this.active && !was) {
      this.lastAt = 0;
      this.requestRender();
    }
    if (!this.active) this.keys.clear();
  };

  requestRender(): void {
    this.dirty = true;
    this.schedule();
  }

  private schedule(): void {
    if (this.raf || !this.running || this.paused > 0) return;
    this.raf = requestAnimationFrame(this.tick);
  }

  hold(): () => void {
    const token = Symbol('hold');
    this.holds.add(token);
    this.schedule();
    return () => {
      this.holds.delete(token);
    };
  }

  onFrame(fn: (dt: number, time: number) => void): () => void {
    return this.events.on('frame', fn);
  }

  private readonly tick = (now: number): void => {
    this.raf = 0;
    if (!this.running || this.paused > 0) return;
    if (this.lastAt !== 0 && now - this.lastAt < FRAME_MS - 1.5) {
      this.schedule();
      return;
    }
    const gap = this.lastAt === 0 ? 0 : now - this.lastAt;
    const dt = gap === 0 || (gap > IDLE_GAP_MS && !this.flowing) ? 1 / 60 : Math.min(0.1, gap / 1000);
    this.lastAt = now;
    this.dirty = false;
    const started = performance.now();
    const more = this.step(dt);
    this.paint();
    this.stats.sample(now, performance.now() - started);
    this.flowing = more;
    if (more || this.dirty || this.holds.size > 0 || this.stats.on) this.schedule();
    else {
      this.lastAt = 0;
      if (this.pulsing) this.armPulse();
    }
  };

  private step(dt: number): boolean {
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (ratio !== this.pixelRatio && this.sizeW > 0) this.resize();
    let more = this.rig.update(dt, this.keys, this.editor.mode !== 'record' && !this.grabber.running);
    if (this.keys.any || this.editor.playing) more = true;
    this.events.emit('frame', dt, this.editor.playhead);
    if (this.sync.tick(dt, this.editor.playhead)) more = true;
    return more;
  }

  private paint(): void {
    const rig = this.rig;
    rig.project();
    this.frameBox.setRecord(this.editor.mode === 'record');
    this.frameBox.show(rig.inCameraView ? rig.frame : null, rig.focal);
    this.contact.update();
    const shaded = this.editor.mode === 'build';
    if (shaded) this.display.begin(this.editor.grid);
    try {
      this.renderer.render(this.scene, rig.camera);
      if (shaded && this.display.wantsWirePass) this.display.wirePass(this.renderer, () => this.renderer.render(this.scene, rig.camera));
      if (!this.revealed) {
        this.revealed = true;
        this.stage.classList.add('is-ready');
      }
      const id = this.source.selected;
      const marked = !!id && !rig.inCameraView && shaded && this.editor.viewport.overlay('outline') && this.outlined(id);
      this.pulsing = marked;
      if (marked && id) {
        const seconds = this.still?.matches ? 0 : performance.now() / 1000;
        this.outline.render(this.renderer, this.scene, rig.camera, this.sync.rootOf(id), this.sync.content, this.sync.version, seconds);
      } else {
        this.outline.release();
      }
    } finally {
      if (shaded) this.display.end();
    }
    this.nav.orient(rig.camera.quaternion);
  }

  private armPulse(): void {
    if (this.pulseTimer || this.still?.matches) return;
    this.pulseTimer = window.setTimeout(() => {
      this.pulseTimer = 0;
      if (this.pulsing) this.requestRender();
    }, PULSE_MS);
  }

  private outlined(id: string | null): boolean {
    if (!id) return false;
    const obj = this.source.object(id);
    return !!obj && obj.kind !== 'camera' && obj.kind !== 'splat' && obj.visible;
  }

  private resize(): void {
    const z = rootZoom();
    const w = Math.round(this.stage.clientWidth * z);
    const h = Math.round(this.stage.clientHeight * z);
    const shown = w > 1 && h > 1;
    if (shown !== this.visible) {
      this.visible = shown;
      this.evaluate();
      if (shown) this.requestRender();
    }
    if (!shown) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    if (w === this.sizeW && h === this.sizeH && ratio === this.pixelRatio) return;
    this.sizeW = w;
    this.sizeH = h;
    this.pixelRatio = ratio;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(w, h, false);
    this.rig.project();
    this.nav.setRoom(this.stage.clientHeight - this.rig.insets().top - 2 * TOP_GAP);
    this.events.emit('size', this.stage.clientWidth, this.stage.clientHeight);
    if (this.paused === 0 && !this.disposed) {
      this.paint();
      this.requestRender();
    }
  }

  private keysOpen(e: KeyboardEvent): boolean {
    if (!this.running || studios.activeRoot !== 'scene') return false;
    if (this.editor.mode === 'record' || this.grabber.running) return false;
    if (typing(e.target) || anyDialogOpen()) return false;
    if (e.code.startsWith('Arrow') && e.target instanceof HTMLInputElement && e.target.type === 'range') return false;
    if (document.querySelector('.cv-home:not([hidden])')) return false;
    return true;
  }

  private canMouse(): boolean {
    return this.running && this.editor.mode !== 'record' && !this.grabber.running;
  }

  private readonly onTrack = (e: PointerEvent): void => {
    this.pointer = { x: e.clientX, y: e.clientY };
  };

  private readonly onDown = (e: PointerEvent): void => {
    if (this.canvas !== document.activeElement) {
      const active = document.activeElement;
      if (active instanceof HTMLElement && active !== document.body) active.blur();
      this.canvas.focus({ preventScroll: true });
    }
    if (!this.canMouse() || this.gizmo.dragging) return;
    if (e.pointerType === 'touch') {
      this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.fingers.size > 1) {
        this.press = null;
        this.marquee.hidden = true;
        this.squeeze = this.span();
        this.rig.setPivot(this.pivotAt(this.squeeze.x, this.squeeze.y));
        return;
      }
    }
    if (this.press) return;
    if (this.gizmo.hovering && e.button === 0 && !e.altKey && !this.spaceHeld) return;
    if (e.button > 2) return;
    let kind: PressKind;
    if (e.button === 2) kind = 'look';
    else if (e.button === 0 && e.shiftKey && !this.spaceHeld && this.editor.mode === 'build' && !this.rig.inCameraView) kind = 'box';
    else if (this.spaceHeld || (e.button === 1 && e.shiftKey)) kind = 'pan';
    else if (e.button === 1 && (e.ctrlKey || e.metaKey)) kind = 'zoom';
    else kind = 'orbit';
    if (this.spaceHeld) this.spaceDragged = true;
    if (e.button === 1) e.preventDefault();
    if (kind === 'orbit' || kind === 'pan' || kind === 'zoom') this.rig.setPivot(this.pivotAt(e.clientX, e.clientY));
    this.press = { id: e.pointerId, button: e.button, kind, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, travel: 0 };
    capture(this.canvas, e.pointerId, true);
  };

  private readonly fingers = new Map<number, { x: number; y: number }>();
  private squeeze: { x: number; y: number; far: number } | null = null;

  private span(): { x: number; y: number; far: number } {
    const [a, b] = Array.from(this.fingers.values());
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, far: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
  }

  private twoFingers(e: PointerEvent): boolean {
    const at = this.fingers.get(e.pointerId);
    if (at) {
      at.x = e.clientX;
      at.y = e.clientY;
    }
    const from = this.squeeze;
    if (!from || this.fingers.size < 2) return from !== null;
    const to = this.span();
    this.squeeze = to;
    if (to.x !== from.x || to.y !== from.y) this.rig.panPixels(to.x - from.x, to.y - from.y);
    if (to.far !== from.far) {
      const [nx, ny] = this.ndc(to.x, to.y);
      this.rig.zoomAt(Math.log(from.far / to.far) / Math.log(ZOOM_STEP), nx, ny, null);
    }
    this.requestRender();
    return true;
  }

  private lift(e: PointerEvent): boolean {
    this.fingers.delete(e.pointerId);
    if (!this.squeeze) return false;
    if (this.fingers.size < 2) this.squeeze = null;
    return true;
  }

  private pivotAt(clientX: number, clientY: number): THREE.Vector3 {
    this.rig.project();
    const hit = this.picker.hitAt(clientX, clientY);
    if (hit.kind === 'object') return hit.point.clone();
    const sel = this.source.selected;
    const box = sel ? this.sync.boundsOf(sel) : null;
    if (box) return box.getCenter(new THREE.Vector3());
    if (hit.kind === 'ground' && hit.distance < FRONT_REACH * 12) return hit.point.clone();
    return this.picker.lookPoint(Math.max(1, this.rig.camera.position.distanceTo(this.rig.pivot) || FRONT_REACH));
  }

  private ndc(clientX: number, clientY: number): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return [0, 0];
    return [((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1];
  }

  private reachAt(clientX: number, clientY: number): number | null {
    this.rig.project();
    const hit = this.picker.hitAt(clientX, clientY);
    return hit.kind === 'origin' || !Number.isFinite(hit.distance) ? null : hit.distance;
  }

  private readonly onEnter = (): void => {
    this.hover = true;
  };

  private readonly onLeave = (): void => {
    this.hover = false;
  };

  private readonly onSpaceDown = (e: KeyboardEvent): void => {
    if (e.code !== 'Space' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if (this.spaceHeld) {
      e.preventDefault();
      return;
    }
    if (e.repeat || e.isComposing || !this.hover || !this.canMouse() || typing(e.target) || anyDialogOpen()) return;
    this.spaceHeld = true;
    this.spaceDragged = !!this.press;
    this.canvas.classList.add('is-pan-ready');
    e.preventDefault();
  };

  private readonly onSpaceUp = (e: KeyboardEvent): void => {
    if (e.code !== 'Space' || !this.spaceHeld) return;
    const dragged = this.spaceDragged;
    this.onSpaceReset();
    if (dragged) return;
    const action = shortcuts.resolve(e, 'scene', {
      enabled: (id) => {
        const c = commands.get(id);
        return !!c && commands.enabled(c);
      },
    });
    if (action) void commands.run(action);
  };

  private readonly onSpaceReset = (): void => {
    this.spaceHeld = false;
    this.spaceDragged = false;
    this.canvas.classList.remove('is-pan-ready');
  };

  private readonly onMove = (e: PointerEvent): void => {
    if (this.twoFingers(e)) return;
    const press = this.press;
    if (!press || press.id !== e.pointerId) {
      this.canvas.classList.toggle('is-over-gizmo', this.gizmo.hovering);
      return;
    }
    const dx = e.clientX - press.x;
    const dy = e.clientY - press.y;
    press.x = e.clientX;
    press.y = e.clientY;
    press.travel = Math.hypot(e.clientX - press.startX, e.clientY - press.startY);
    if (press.travel < CLICK_PX && press.button !== 2) return;
    if (press.kind === 'box') {
      this.drawMarquee(press.startX, press.startY, e.clientX, e.clientY);
      return;
    }
    this.canvas.classList.add('is-drag');
    if (press.kind === 'look') this.rig.look(dx, dy);
    else if (press.kind === 'pan') this.rig.panPixels(dx, dy);
    else if (press.kind === 'zoom') {
      const [nx, ny] = this.ndc(press.startX, press.startY);
      this.rig.zoomAt((-dy / WHEEL_UNIT) * 4 * (this.editor.viewport.prefs.invertZoom ? -1 : 1), nx, ny, null);
    } else this.rig.orbit(dx, dy, this.editor.viewport.prefs.orbitSpeed);
    this.requestRender();
  };

  private readonly onUp = (e: PointerEvent): void => {
    if (this.lift(e)) {
      this.canvas.classList.remove('is-drag');
      return;
    }
    const press = this.press;
    if (!press || press.id !== e.pointerId) return;
    this.press = null;
    this.canvas.classList.remove('is-drag');
    capture(this.canvas, e.pointerId, false);
    this.marquee.hidden = true;
    if (press.kind === 'box' && press.travel >= CLICK_PX) {
      this.boxSelect(press.startX, press.startY, e.clientX, e.clientY);
      return;
    }
    if (press.button !== 0 || press.travel >= CLICK_PX) return;
    if (this.rig.inCameraView || this.editor.mode !== 'build') return;
    const id = this.picker.pick(e.clientX, e.clientY);
    const now = this.picked();
    if ((e.shiftKey || e.metaKey || e.ctrlKey) && this.port.setSelection) {
      if (!id) return;
      this.port.setSelection(now.includes(id) ? now.filter((x) => x !== id) : [...now, id], now.includes(id) ? null : id);
      return;
    }
    if (id !== this.source.selected || now.length > 1) this.port.select(id);
  };

  private readonly marquee: HTMLElement = el('<div class="fc-sc-marquee" hidden aria-hidden="true"></div>');

  private drawMarquee(x0: number, y0: number, x1: number, y1: number): void {
    const host = this.marquee.parentElement;
    if (!host) return;
    const r = host.getBoundingClientRect();
    const s = this.marquee.style;
    s.left = `${Math.min(x0, x1) - r.left}px`;
    s.top = `${Math.min(y0, y1) - r.top}px`;
    s.width = `${Math.abs(x1 - x0)}px`;
    s.height = `${Math.abs(y1 - y0)}px`;
    this.marquee.hidden = false;
  }

  private boxSelect(x0: number, y0: number, x1: number, y1: number): void {
    if (!this.port.setSelection) return;
    const rect = this.canvas.getBoundingClientRect();
    const minX = Math.min(x0, x1);
    const maxX = Math.max(x0, x1);
    const minY = Math.min(y0, y1);
    const maxY = Math.max(y0, y1);
    this.rig.project();
    const cam = this.rig.camera;
    const at = new THREE.Vector3();
    const hits: string[] = [];
    for (const o of this.source.doc.objects) {
      if (o.parent || !o.visible) continue;
      const box = this.sync.boundsOf(o.id);
      const root = this.sync.rootOf(o.id);
      if (box && !box.isEmpty()) box.getCenter(at);
      else if (root) root.getWorldPosition(at);
      else continue;
      at.project(cam);
      if (at.z < -1 || at.z > 1) continue;
      const sx = rect.left + ((at.x + 1) / 2) * rect.width;
      const sy = rect.top + ((1 - at.y) / 2) * rect.height;
      if (sx >= minX && sx <= maxX && sy >= minY && sy <= maxY) hits.push(o.id);
    }
    const now = this.picked();
    this.port.setSelection([...now, ...hits.filter((h) => !now.includes(h))], hits[hits.length - 1] ?? this.source.selected);
  }

  private readonly onCancel = (e: PointerEvent): void => {
    this.lift(e);
    if (this.press && this.press.id === e.pointerId) this.press = null;
    this.marquee.hidden = true;
    this.canvas.classList.remove('is-drag');
  };

  private readonly onDouble = (e: MouseEvent): void => {
    if (!this.canMouse()) return;
    if (this.rig.inCameraView) {
      this.port.cameraView(false);
      return;
    }
    const id = this.picker.pick(e.clientX, e.clientY);
    if (!id) return;
    if (this.source.object(id)?.kind === 'camera') {
      if (this.source.selected !== id) this.port.select(id);
      this.port.cameraView(true);
      return;
    }
    if (this.source.selected !== id) this.port.select(id);
    this.focus(id);
  };

  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (!this.canMouse()) return;
    const unit = e.deltaMode === 1 ? LINE_PX : e.deltaMode === 2 ? 400 : 1;
    if (this.press) {
      if (this.press.kind === 'look' && e.deltaY !== 0) this.rig.setFlySpeed(e.deltaY < 0 ? 1 : -1);
      return;
    }
    const prefs = this.editor.viewport.prefs;
    const sign = prefs.invertZoom ? -1 : 1;
    const [nx, ny] = this.ndc(e.clientX, e.clientY);
    if (e.ctrlKey) {
      const notches = Math.max(-MAX_NOTCHES, Math.min(MAX_NOTCHES, -e.deltaY * unit * PINCH_PER_DELTA)) * sign;
      if (notches !== 0) this.rig.zoomAt(notches, nx, ny, this.reachAt(e.clientX, e.clientY));
    } else if (prefs.trackpad && e.deltaMode === 0 && !(e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 50)) {
      if (e.altKey) {
        this.rig.setPivot(this.pivotAt(e.clientX, e.clientY));
        this.rig.orbit(-e.deltaX, -e.deltaY, prefs.orbitSpeed);
      } else this.rig.panPixels(-e.deltaX, -e.deltaY);
    } else {
      const notches = Math.max(-MAX_NOTCHES, Math.min(MAX_NOTCHES, (-e.deltaY * unit) / WHEEL_UNIT)) * sign;
      if (notches === 0) return;
      this.rig.zoomAt(notches, nx, ny, this.reachAt(e.clientX, e.clientY));
    }
    this.requestRender();
  };

  private readonly onMenu = (e: Event): void => {
    e.preventDefault();
  };

  private readonly onLost = (e: Event): void => {
    e.preventDefault();
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.paused++;
  };

  private readonly onRestored = (): void => {
    this.paused = Math.max(0, this.paused - 1);
    this.env.refresh();
    this.contact.update(true);
    this.requestRender();
  };

  private onReset(): void {
    this.selectedShown = null;
    if (this.editor.cameraView) this.port.cameraView(false);
    this.applyEnvironment();
    this.refreshGizmo();
    this.requestRender();
  }

  private onRemoved(): void {
    this.refreshGizmo();
    this.requestRender();
  }

  private onBuilt(id: string, built: Built): void {
    if (this.source.selected === id) this.paintSelection(id);
    this.events.emit('built', id, built);
    if (this.source.selected === id) this.refreshGizmo();
  }

  private readonly boxes = new Map<string, THREE.BoxHelper>();

  private paintExtras(): void {
    const all = this.picked();
    const want = new Set(all.length > 1 ? all.filter((id) => id !== this.source.selected) : []);
    for (const [id, box] of this.boxes) {
      if (want.has(id)) continue;
      box.removeFromParent();
      box.dispose();
      this.boxes.delete(id);
    }
    for (const id of want) {
      const root = this.sync.rootOf(id);
      if (!root) continue;
      let box = this.boxes.get(id);
      if (!box) {
        box = new THREE.BoxHelper(root, this.outline.pale.getHex());
        box.layers.set(EDITOR_LAYER);
        box.name = 'selection-box';
        this.scene.add(box);
        this.boxes.set(id, box);
      }
      box.setFromObject(root);
    }
  }

  private onSelection(): void {
    this.paintExtras();
    this.paintSelection(this.source.selected);
    this.nav.paintState();
    this.refreshGizmo();
    this.requestRender();
  }

  private paintSelection(next: string | null): void {
    const mark = (id: string | null, on: boolean): void => {
      if (!id) return;
      const root = this.sync.rootOf(id);
      root?.traverse((node) => {
        if (node.userData[SELECTION_ONLY] === true) node.visible = on;
      });
    };
    if (this.selectedShown && this.selectedShown !== next) mark(this.selectedShown, false);
    mark(next, true);
    this.selectedShown = next;
  }

  private onChanged(id: string, keys: readonly (keyof SceneObject)[]): void {
    if (this.source.selected === id && keys.some((k) => k === 'locked' || k === 'visible' || k === 'parent')) this.refreshGizmo();
    else if (!this.gizmo.dragging && this.picked().length > 1 && this.picked().includes(id)) this.refreshGizmo();
    const box = this.boxes.get(id);
    const root = box ? this.sync.rootOf(id) : null;
    if (box && root) box.setFromObject(root);
    if (id === this.source.doc.activeCamera && keys.some((k) => k === 'camera' || k === 'transform')) this.rig.reserve({});
    this.requestRender();
  }

  private onEnv(keys: readonly string[]): void {
    const has = (k: string): boolean => keys.includes(k);
    if (has('skybox') || has('sun')) this.applyEnvironment();
    if (has('view')) this.rig.loadView(this.source.doc.view);
    if (has('activeCamera')) {
      this.sync.setActiveCamera(this.source.doc.activeCamera);
      this.sync.refreshVisibility();
      this.rig.reserve({});
    }
    if (has('aspect')) this.rig.reserve({});
    this.requestRender();
  }

  private applyEnvironment(): void {
    const doc = this.source.doc;
    this.env.setSky(isPackSky(doc.skybox) ? 'empty' : doc.skybox);
    this.env.setSun(doc.sun);
    this.sync.setActiveCamera(doc.activeCamera);
    this.rig.loadView(doc.view);
    this.paintLook();
  }

  private lookLight(): boolean {
    return this.theme.light && !this.rig.inCameraView && this.editor.mode !== 'record' && this.session === null;
  }

  private paintLook(): void {
    const light = this.lookLight();
    this.env.setEditorLook(light, this.theme.lightSky);
    this.floor.setLook(light && this.source.doc.skybox === 'empty');
    this.floor.setVisible(this.editor.grid && this.editor.mode !== 'record');
    this.requestRender();
  }

  private syncGizmo(): void {
    this.gizmo.setMode(this.editor.gizmoMode, this.editor.gizmoSpace);
    this.gizmo.setSnapping(this.editor.snapping, this.editor.snapSteps);
  }

  private picked(): readonly string[] {
    return this.port.selection?.() ?? (this.source.selected ? [this.source.selected] : []);
  }

  private refreshGizmo(): void {
    const id = this.source.selected;
    const obj = id ? this.source.object(id) : undefined;
    const node = id ? this.sync.rootOf(id) : null;
    const free =
      this.editor.mode === 'build' &&
      !this.rig.inCameraView &&
      !this.grabber.running &&
      this.editor.poseTarget === null &&
      !this.editor.busy;
    const all = this.picked();
    if (id && all.length > 1 && free) {
      const ids = new Set(all);
      const movable: Array<{ id: string; node: THREE.Object3D }> = [];
      for (const each of all) {
        const o = this.source.object(each);
        const n = this.sync.rootOf(each);
        let up = o?.parent ?? null;
        let nested = false;
        while (up) {
          if (ids.has(up)) nested = true;
          up = this.source.object(up)?.parent ?? null;
        }
        if (!o || !n || nested || !o.visible || o.locked || (o.kind === 'camera' && this.editor.gizmoMode === 'scale')) continue;
        movable.push({ id: each, node: n });
      }
      if (movable.length > 1) {
        this.gizmo.attachMany(id, movable, this.scene);
        this.requestRender();
        return;
      }
      if (movable.length === 1) {
        this.gizmo.attach(movable[0].id, movable[0].node);
        this.requestRender();
        return;
      }
    }
    const ok =
      !!id &&
      !!obj &&
      !!node &&
      obj.visible &&
      !obj.locked &&
      this.editor.mode === 'build' &&
      !this.rig.inCameraView &&
      !this.grabber.running &&
      this.editor.poseTarget === null &&
      !this.editor.busy &&
      !(obj.kind === 'camera' && this.editor.gizmoMode === 'scale');
    if (ok && id && node) this.gizmo.attach(id, node);
    else this.gizmo.detach();
    this.requestRender();
  }

  private onMode(mode: 'build' | 'record'): void {
    if (mode === 'record') {
      this.grabber.finish(false);
      this.gizmo.detach();
    }
    this.rig.reserve({});
    this.paintLook();
    this.refreshGizmo();
  }

  private lookFrom: { id: string | null; cam: string } | null = null;

  private applyCameraView(on: boolean): void {
    if (on) {
      this.grabber.finish(false);
      if (!this.rig.enter()) {
        this.port.cameraView(false);
        return;
      }
      this.gizmo.detach();
      const cam = this.source.doc.activeCamera;
      if (this.editor.mode === 'build' && this.source.selected !== cam) {
        this.lookFrom = { id: this.source.selected, cam };
        this.port.select(cam);
      }
    } else {
      this.rig.exit();
      const back = this.lookFrom;
      this.lookFrom = null;
      if (back && this.source.selected === back.cam && (back.id === null || this.source.object(back.id))) this.port.select(back.id);
    }
    this.sync.refreshVisibility();
    this.paintLook();
    this.refreshGizmo();
    this.requestRender();
  }

  enterCameraView(): void {
    if (!this.editor.cameraView) this.port.cameraView(true);
  }

  exitCameraView(): void {
    if (this.editor.cameraView && this.editor.mode !== 'record') this.port.cameraView(false);
  }

  alignCameraToView(): boolean {
    const cam = this.source.doc.activeCamera;
    if (!cam || this.rig.inCameraView || this.editor.mode !== 'build' || this.source.object(cam)?.kind !== 'camera') return false;
    this.rig.project();
    const c = this.rig.camera;
    c.updateMatrixWorld(true);
    const p = new THREE.Vector3();
    const q = new THREE.Quaternion();
    c.getWorldPosition(p);
    c.getWorldQuaternion(q);
    const e = new THREE.Euler().setFromQuaternion(q);
    this.port.begin(t('Align camera to view'));
    this.port.preview(cam, { position: [p.x, p.y, p.z], rotation: [e.x, e.y, e.z], scale: [1, 1, 1] });
    this.port.commit();
    return true;
  }

  toggleCameraView(): void {
    if (this.editor.cameraView) this.exitCameraView();
    else this.enterCameraView();
  }

  setInsets(next: { top?: number; right?: number; bottom?: number; left?: number } | null): void {
    this.rig.reserve(next);
    this.requestRender();
  }

  focus(id?: string | null): boolean {
    const target = id ?? this.source.selected;
    if (!target || this.editor.mode === 'record') return false;
    const box = this.sync.boundsOf(target);
    const at = new THREE.Vector3().setFromMatrixPosition(docWorld(this.source, target));
    const ok = this.rig.focus(box, at);
    if (ok) this.requestRender();
    return ok;
  }

  frameAll(): boolean {
    if (this.editor.mode === 'record' || this.rig.inCameraView) return false;
    const all = new THREE.Box3();
    for (const obj of this.source.doc.objects) {
      if (!obj.visible || obj.kind === 'camera' || obj.kind === 'light') continue;
      const box = this.sync.boundsOf(obj.id);
      if (box && box.max.distanceTo(box.min) < 2000) all.union(box);
    }
    const ok = all.isEmpty() ? this.rig.home(defaultViewPose()) : this.rig.focus(all, null);
    if (ok) this.requestRender();
    return ok;
  }

  viewPreset(name: ViewPreset): boolean {
    const preset = VIEW_PRESETS[name];
    if (!preset || this.editor.mode === 'record') return false;
    const sel = this.source.selected;
    const box = sel ? this.sync.boundsOf(sel) : null;
    const ok = this.rig.view(preset.yaw, preset.pitch, box ? box.getCenter(new THREE.Vector3()) : null);
    if (ok) this.requestRender();
    return ok;
  }

  resetView(): boolean {
    if (this.editor.mode === 'record') return false;
    this.editor.viewport.setOrtho(false);
    const ok = this.rig.home(defaultViewPose());
    if (ok) this.requestRender();
    return ok;
  }

  toggleOrtho(): boolean {
    if (this.rig.inCameraView) return false;
    const sel = this.source.selected;
    const box = sel ? this.sync.boundsOf(sel) : null;
    if (box && !this.editor.viewport.ortho) this.rig.setPivot(box.getCenter(new THREE.Vector3()));
    this.editor.viewport.setOrtho(!this.editor.viewport.ortho);
    return this.editor.viewport.ortho;
  }

  /** Set by the pose panels: how far they reach over the view from its left edge. */
  panelReach: () => number = () => 0;

  private beside(): Beside {
    const stage = this.stage.getBoundingClientRect();
    const scale = stage.width > 0 ? this.stage.clientWidth / stage.width : 1;
    return { left: this.panelReach(), right: Math.max(0, stage.right - this.nav.root.getBoundingClientRect().left) * scale };
  }

  /** The skin of a posed figure, a point here and there; the corners of its box for anything else. */
  private figureOf(id: string): THREE.Vector3[] {
    const out: THREE.Vector3[] = [];
    const root = this.sync.rootOf(id);
    root?.updateMatrixWorld(true);
    const arrived = new THREE.Matrix4();
    if (root?.children[0]) arrived.multiplyMatrices(root.matrixWorld, new THREE.Matrix4().copy(root.children[0].matrixWorld).invert());
    root?.traverseVisible((node) => {
      const mesh = node as THREE.SkinnedMesh;
      if (!mesh.isSkinnedMesh) return;
      const { count } = mesh.geometry.getAttribute('position');
      const step = Math.ceil(count / FIGURE_POINTS);
      for (let i = 0; i < count; i += step) out.push(mesh.getVertexPosition(i, new THREE.Vector3()).applyMatrix4(mesh.matrixWorld).applyMatrix4(arrived));
    });
    const box = out.length ? null : this.sync.boundsOf(id);
    if (box) for (let i = 0; i < 8; i++) out.push(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
    return out;
  }

  frameClear(id: string): boolean {
    if (this.editor.mode === 'record') return false;
    const ok = this.rig.frameClear(this.figureOf(id), this.beside());
    if (ok) this.requestRender();
    return ok;
  }

  /** Frames a figure again when a panel that has just opened covers part of it. */
  uncover(id: string): void {
    if (this.panelReach() > 0 && this.rig.sight(this.figureOf(id), { left: this.panelReach(), right: 0 }).covered) this.frameClear(id);
  }

  /** Changes a figure's pose; one that was all in sight is framed again when the new pose is not. */
  keepInSight(id: string, change: () => void): void {
    const beside = { left: this.panelReach(), right: 0 };
    const clear = (): boolean => {
      const { whole, covered } = this.rig.sight(this.figureOf(id), beside);
      return whole && !covered;
    };
    const was = this.editor.mode !== 'record' && clear();
    change();
    if (was && !clear()) this.frameClear(id);
  }

  beginGrab(): boolean {
    const id = this.source.selected;
    const obj = id ? this.source.object(id) : undefined;
    if (!id || !obj || obj.locked || !obj.visible || this.editor.mode !== 'build' || this.rig.inCameraView) return false;
    this.gizmo.detach();
    const ok = this.grabber.begin(id);
    if (!ok) this.refreshGizmo();
    return ok;
  }

  cancelGrab(): void {
    this.grabber.finish(false);
  }

  confirmGrab(): void {
    this.grabber.finish(true);
  }

  objectFor(id: string): THREE.Object3D | null {
    return this.sync.rootOf(id);
  }

  builtFor(id: string): OptionalBuilt | null {
    return this.sync.builtOf(id);
  }

  boundsOf(id: string): THREE.Box3 | null {
    return this.sync.boundsOf(id);
  }

  get pending(): ReadonlySet<string> {
    return this.sync.pending;
  }

  whenBuilt(id: string, limitMs = 30000): Promise<OptionalBuilt | null> {
    const have = this.sync.builtOf(id);
    if (have) return Promise.resolve(have);
    return new Promise((resolve) => {
      const done = (value: OptionalBuilt | null): void => {
        offBuilt();
        offGone();
        window.clearTimeout(timer);
        resolve(value);
      };
      const offBuilt = this.sync.events.on('built', (builtId) => {
        if (builtId === id) done(this.sync.builtOf(id));
      });
      const offGone = this.sync.events.on('gone', (goneId) => {
        if (goneId === id) done(null);
      });
      const timer = window.setTimeout(() => done(this.sync.builtOf(id)), limitMs);
    });
  }

  seek(time: number): void {
    this.sync.seek(time);
    this.requestRender();
  }

  settled(): Promise<void> {
    return this.sync.settled();
  }

  pickAt(clientX: number, clientY: number): string | null {
    return this.picker.pick(clientX, clientY);
  }

  hitAt(clientX: number, clientY: number): Hit {
    this.rig.project();
    return this.picker.hitAt(clientX, clientY);
  }

  addSurface(node: THREE.Object3D): void {
    this.picker.surfaces.add(node);
  }

  removeSurface(node: THREE.Object3D): void {
    this.picker.surfaces.delete(node);
  }

  setPanorama(background: THREE.Texture | null, light: THREE.Texture | null): void {
    this.env.setPanorama(background, light);
    this.requestRender();
  }

  prepareSplats(): Promise<void> {
    return this.ensureSpark();
  }

  worldSplats = false;

  floorInFront(distance = 4): THREE.Vector3 {
    this.rig.camera.updateMatrixWorld();
    return this.picker.lookPoint(distance);
  }

  toggleStats(): boolean {
    this.editor.setStats(!this.editor.stats);
    return this.editor.stats;
  }

  private syncStats(): void {
    if (this.stats.on === this.editor.stats) return;
    this.stats.set(this.editor.stats);
    this.requestRender();
  }

  stillSize(): readonly [number, number] {
    return OUTPUT_SIZES[this.source.doc.aspect].still;
  }

  videoSize(): readonly [number, number] {
    return OUTPUT_SIZES[this.source.doc.aspect].video;
  }

  coverSize(long = 512): readonly [number, number] {
    const [w, h] = this.stillSize();
    const scale = long / Math.max(w, h);
    return [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
  }

  private ensureSpark(): Promise<void> {
    if (this.sparkReady) return this.sparkReady;
    this.sparkReady = import('@sparkjsdev/spark').then(
      (mod) => {
        if (this.disposed) return;
        const spark = new mod.SparkRenderer({
          renderer: this.renderer,
          onDirty: () => {
            this.sparkDirty++;
            this.requestRender();
          },
        });
        spark.name = 'spark';
        this.scene.add(spark);
        this.spark = spark;
        this.requestRender();
      },
      (err: unknown) => {
        console.error('[scene] spark', err);
        this.sparkReady = null;
        throw new Error(MESSAGES.world);
      },
    );
    return this.sparkReady;
  }

  private hostFor(): OutputHost {
    return {
      renderer: this.renderer,
      scene: this.scene,
      source: this.source,
      sync: this.sync,
      enter: () => {
        this.paused++;
        if (this.raf) {
          cancelAnimationFrame(this.raf);
          this.raf = 0;
        }
        this.events.emit('output', true);
        let ended = false;
        return () => {
          if (ended) return;
          ended = true;
          this.paused = Math.max(0, this.paused - 1);
          this.session = null;
          this.paintLook();
          this.events.emit('output', false);
          this.requestRender();
        };
      },
      around: (draw) => {
        const grid = this.floor.grid.visible;
        const gizmoShown = this.gizmo.helper.visible;
        this.floor.grid.visible = false;
        this.gizmo.helper.visible = false;
        this.env.setEditorLook(false, this.theme.lightSky);
        const unhide = this.display.hideForRender();
        try {
          draw();
        } finally {
          unhide();
          this.floor.grid.visible = grid;
          this.gizmo.helper.visible = gizmoShown;
          this.env.setEditorLook(this.lookLight(), this.theme.lightSky);
        }
      },
      bare: (draw) => {
        const dome = this.env.dome;
        const domeShown = dome.visible;
        const background = this.scene.background;
        const shadow = this.contact.plane;
        const shadowShown = shadow.visible;
        dome.visible = false;
        shadow.visible = false;
        this.scene.background = null;
        try {
          draw();
        } finally {
          dome.visible = domeShown;
          shadow.visible = shadowShown;
          this.scene.background = background;
        }
      },
      prepare: () => this.contact.update(),
      hasSplats: () => this.spark !== null && (this.worldSplats || this.source.doc.objects.some((o) => o.kind === 'splat' && o.visible)),
      settleSplats: async (draw, limitMs) => {
        const spark = this.spark;
        if (!spark) return;
        const until = performance.now() + limitMs;
        let quiet = 0;
        let seen = this.sparkDirty;
        while (performance.now() < until && quiet < 4) {
          await sleep(60);
          draw();
          if (this.sparkDirty !== seen) {
            seen = this.sparkDirty;
            quiet = 0;
          } else if (!spark.sorting && spark.activeSplats > 0) {
            quiet++;
          }
        }
      },
    };
  }

  beginOutput(width: number, height: number): OutputSession {
    if (this.session) throw new Error('Another capture is running.');
    const w = Math.max(2, Math.round(width));
    const h = Math.max(2, Math.round(height));
    this.grabber.finish(false);
    this.finishEntrances();
    const session = new OutputSession(this.hostFor(), w, h);
    this.session = session;
    return session;
  }

  private finishEntrances(): void {
    for (let n = 0; n < 48; n++) if (!this.sync.tick(0.1, this.editor.playhead)) break;
  }

  async renderFrame(time?: number): Promise<OutputFrame> {
    if (!this.session) throw new Error('No capture is running.');
    this.finishEntrances();
    if (time !== undefined) this.sync.seek(time);
    return await this.session.renderFrame();
  }

  endOutput(): void {
    this.session?.end();
  }

  async renderStill(width: number, height: number): Promise<Blob> {
    await this.sync.settled();
    const session = this.beginOutput(width, height);
    try {
      this.sync.seek(this.editor.playhead);
      await session.renderFrame(true);
      return await session.blob();
    } finally {
      session.end();
    }
  }

  async renderDepth(width: number, height: number): Promise<Blob> {
    return await this.renderPass('depth', width, height);
  }

  async renderMask(width: number, height: number): Promise<Blob> {
    return await this.renderPass('mask', width, height);
  }

  private async renderPass(kind: PassKind, width: number, height: number): Promise<Blob> {
    await this.sync.settled();
    const session = this.beginOutput(width, height);
    try {
      this.sync.seek(this.editor.playhead);
      return await session.passBlob(kind);
    } finally {
      session.end();
    }
  }

  private failed(obj: Readonly<SceneObject>, err: unknown): void {
    if (isAbort(err)) return;
    const message = err instanceof Error && err.message && !/^no builder/.test(err.message) ? err.message : t('Could not load this object.');
    console.error('[scene] build', obj.id, err);
    toast(message, 'error', { key: `scene-load:${obj.id}` });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    window.clearTimeout(this.pulseTimer);
    this.pulseTimer = 0;
    this.session?.end();
    for (const off of this.offs) off();
    this.offs.length = 0;
    for (const w of this.watchers) w.disconnect();
    const canvas = this.canvas;
    canvas.removeEventListener('pointerdown', this.onDown);
    canvas.removeEventListener('pointermove', this.onMove);
    canvas.removeEventListener('pointerup', this.onUp);
    canvas.removeEventListener('pointercancel', this.onCancel);
    canvas.removeEventListener('dblclick', this.onDouble);
    canvas.removeEventListener('wheel', this.onWheel);
    canvas.removeEventListener('contextmenu', this.onMenu);
    canvas.removeEventListener('pointerenter', this.onEnter);
    canvas.removeEventListener('pointerleave', this.onLeave);
    window.removeEventListener('keydown', this.onSpaceDown, true);
    window.removeEventListener('keyup', this.onSpaceUp, true);
    window.removeEventListener('blur', this.onSpaceReset);
    this.display.dispose();
    this.nav.dispose();
    canvas.removeEventListener('webglcontextlost', this.onLost);
    canvas.removeEventListener('webglcontextrestored', this.onRestored);
    window.removeEventListener('pointermove', this.onTrack, true);
    this.grabber.dispose();
    this.gizmo.dispose();
    this.keys.dispose();
    this.rig.dispose();
    this.sync.dispose();
    this.outline.dispose();
    this.floor.dispose();
    this.contact.dispose();
    this.env.dispose();
    this.frameBox.dispose();
    this.stats.dispose();
    const spark = this.spark;
    this.spark = null;
    if (spark) {
      this.scene.remove(spark);
      spark.dispose();
    }
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    canvas.remove();
  }
}
