import * as THREE from 'three';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { Emitter } from '../../../engine/emitter';
import { anyDialogOpen } from '../../dialogs';
import type { SceneContext } from '../context';
import { EDITOR_LAYER } from '../contract';
import { reach } from '../../finger';
import { SNAP_STEP, fitFinger } from '../view/gizmo';
import { readTheme } from '../view/theme';
import { BoneLines, mainPairs } from './lines';
import { boneLabel, mainBones } from './main-bones';
import type { RigInfo, Rigs } from './rigs';

const MARKER_PX = 4.5;
const ACTIVE_PX = 6;
const HIT_PX = 11;
const CLICK_PX = 4;
const DIM = 0.2;
const MARKER_ORDER = 997;
const GIZMO_SIZE = 0.6;

interface Marker {
  bone: THREE.Bone;
  mesh: THREE.Mesh;
}

interface Session {
  id: string;
  rig: RigInfo;
  group: THREE.Group;
  markers: Marker[];
  lines: BoneLines;
  controls: TransformControls;
  helper: THREE.Object3D;
  geometry: THREE.SphereGeometry;
  base: THREE.MeshBasicMaterial;
  dim: THREE.MeshBasicMaterial;
  active: THREE.MeshBasicMaterial;
  selected: Marker | null;
  hovered: Marker | null;
  release: (() => void) | null;
  offs: Array<() => void>;
}

type ModeEvents = { bone: [label: string | null] };

function capture(canvas: HTMLElement, id: number, on: boolean): void {
  try {
    if (on) canvas.setPointerCapture(id);
    else canvas.releasePointerCapture(id);
  } catch {
    return;
  }
}

type TcPointer = Parameters<TransformControls['pointerDown']>[0];

const ndcOf = (canvas: HTMLElement, e: PointerEvent, button: number): TcPointer => {
  const r = canvas.getBoundingClientRect();
  return { x: ((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1, y: -((e.clientY - r.top) / Math.max(1, r.height)) * 2 + 1, button } as unknown as TcPointer;
};

export class PoseMode {
  readonly events = new Emitter<ModeEvents>();

  private session: Session | null = null;
  private dragPointer = -1;
  private sweep: { id: number; x: number; y: number } | null = null;
  private readonly tmp = new THREE.Vector3();
  private readonly eye = new THREE.Vector3();

  constructor(private readonly ctx: SceneContext, private readonly rigs: Rigs) {
    ctx.editor.on('pose', (id) => (id ? this.start(id) : this.stop()));
    ctx.store.on('changed', (id, keys) => {
      if (this.session?.id === id && (keys.includes('locked') || keys.includes('visible'))) {
        const o = ctx.store.object(id);
        if (o && (o.locked || !o.visible)) ctx.editor.setPoseTarget(null);
      }
    });
  }

  get target(): string | null {
    return this.session?.id ?? null;
  }

  get label(): string | null {
    const m = this.session?.selected;
    return m ? boneLabel(m.bone.name) : null;
  }

  private start(id: string): void {
    this.stop();
    const { view, editor } = this.ctx;
    const rig = this.rigs.get(id);
    if (!rig) {
      editor.setPoseTarget(null);
      return;
    }
    if (editor.playing) editor.setPlaying(false);
    const theme = readTheme(this.ctx.host);
    const mk = (color: THREE.Color, opacity: number): THREE.MeshBasicMaterial =>
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthTest: false, depthWrite: false, toneMapped: false });
    const geometry = new THREE.SphereGeometry(1, 14, 10);
    const base = mk(theme.outline, 1);
    const dim = mk(theme.outline, DIM);
    const active = mk(theme.outlineDeep, 1);
    const main = mainBones(rig.bones);
    const group = new THREE.Group();
    group.name = 'pose-markers';
    const markers: Marker[] = main.map((bone) => {
      const mesh = new THREE.Mesh(geometry, base);
      mesh.renderOrder = MARKER_ORDER;
      mesh.frustumCulled = false;
      mesh.layers.set(EDITOR_LAYER);
      group.add(mesh);
      return { bone, mesh };
    });
    group.layers.set(EDITOR_LAYER);
    const lines = new BoneLines(rig.root, mainPairs(main), theme.outline, 0.75);
    view.scene.add(group, lines.object);

    const controls = new TransformControls(view.camera, view.canvas);
    controls.disconnect();
    fitFinger(controls, view.canvas);
    controls.size = GIZMO_SIZE;
    controls.setMode('rotate');
    controls.setSpace('local');
    controls.setRotationSnap(editor.snapping ? SNAP_STEP : null);
    controls.getRaycaster().layers.enable(EDITOR_LAYER);
    const helper = controls.getHelper();
    helper.traverse((node) => node.layers.set(EDITOR_LAYER));
    view.scene.add(helper);

    const s: Session = { id, rig, group, markers, lines, controls, helper, geometry, base, dim, active, selected: null, hovered: null, release: null, offs: [] };
    this.session = s;
    controls.addEventListener('change', this.onChange);
    controls.addEventListener('mouseDown', this.onGrab);
    controls.addEventListener('mouseUp', this.onLetGo);
    s.offs.push(
      view.onFrame(() => this.update()),
      editor.on('gizmo', () => controls.setRotationSnap(editor.snapping ? SNAP_STEP : null)),
    );
    window.addEventListener('pointerdown', this.onDown, true);
    window.addEventListener('pointermove', this.onMove, true);
    window.addEventListener('pointerup', this.onUp, true);
    window.addEventListener('pointercancel', this.onUp, true);
    this.paint();
    this.events.emit('bone', null);
    view.frameClear(id);
    view.requestRender();
  }

  stop(): void {
    const s = this.session;
    if (!s) return;
    this.session = null;
    window.removeEventListener('pointerdown', this.onDown, true);
    window.removeEventListener('pointermove', this.onMove, true);
    window.removeEventListener('pointerup', this.onUp, true);
    window.removeEventListener('pointercancel', this.onUp, true);
    const wasDragging = s.controls.dragging;
    s.controls.dragging = false;
    s.controls.removeEventListener('change', this.onChange);
    s.controls.removeEventListener('mouseDown', this.onGrab);
    s.controls.removeEventListener('mouseUp', this.onLetGo);
    s.release?.();
    for (const off of s.offs) off();
    s.controls.detach();
    s.helper.removeFromParent();
    s.controls.dispose();
    s.group.removeFromParent();
    s.lines.dispose();
    s.geometry.dispose();
    s.base.dispose();
    s.dim.dispose();
    s.active.dispose();
    this.dragPointer = -1;
    this.sweep = null;
    this.ctx.view.canvas.classList.remove('is-pose-hot', 'is-gizmo');
    if (wasDragging) this.rigs.save(s.id);
    this.events.emit('bone', null);
    this.ctx.view.requestRender();
  }

  private readonly onChange = (): void => this.ctx.view.requestRender();

  private readonly onGrab = (): void => {
    const s = this.session;
    if (!s) return;
    s.release?.();
    s.release = this.ctx.view.hold();
    this.ctx.view.canvas.classList.add('is-gizmo');
  };

  private readonly onLetGo = (): void => {
    const s = this.session;
    if (!s) return;
    s.release?.();
    s.release = null;
    this.ctx.view.canvas.classList.remove('is-gizmo');
    this.rigs.save(s.id);
  };

  private update(): void {
    const s = this.session;
    if (!s) return;
    const { view } = this.ctx;
    s.lines.update();
    const cam = view.camera;
    cam.getWorldPosition(this.eye);
    const perPixel = (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2))) / Math.max(1, view.canvas.clientHeight);
    for (const m of s.markers) {
      this.tmp.setFromMatrixPosition(m.bone.matrixWorld);
      m.mesh.position.copy(this.tmp);
      const px = m === s.selected || m === s.hovered ? ACTIVE_PX : MARKER_PX;
      m.mesh.scale.setScalar(Math.max(1e-4, this.tmp.distanceTo(this.eye) * perPixel * px));
    }
  }

  private paint(): void {
    const s = this.session;
    if (!s) return;
    for (const m of s.markers) m.mesh.material = m === s.selected ? s.active : s.selected ? s.dim : s.base;
  }

  private choose(m: Marker | null): void {
    const s = this.session;
    if (!s || s.selected === m) return;
    s.selected = m;
    if (m) s.controls.attach(m.bone);
    else s.controls.detach();
    this.paint();
    this.events.emit('bone', this.label);
    this.ctx.view.requestRender();
  }

  private markerAt(x: number, y: number): Marker | null {
    const s = this.session;
    if (!s) return null;
    const { view } = this.ctx;
    const rect = view.canvas.getBoundingClientRect();
    const cam = view.camera;
    cam.updateMatrixWorld();
    let best: Marker | null = null;
    let near = reach(HIT_PX);
    for (const m of s.markers) {
      this.tmp.copy(m.mesh.position).project(cam);
      if (this.tmp.z < -1 || this.tmp.z > 1) continue;
      const sx = rect.left + ((this.tmp.x + 1) / 2) * rect.width;
      const sy = rect.top + ((1 - this.tmp.y) / 2) * rect.height;
      const d = Math.hypot(sx - x, sy - y);
      if (d <= near) {
        near = d;
        best = m;
      }
    }
    return best;
  }

  private focusCanvas(): void {
    const canvas = this.ctx.view.canvas;
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body && active !== canvas) active.blur();
    canvas.focus({ preventScroll: true });
  }

  private readonly onDown = (e: PointerEvent): void => {
    const s = this.session;
    const { view } = this.ctx;
    if (!s || e.target !== view.canvas || e.button !== 0 || view.grabbing || anyDialogOpen()) return;
    const ndc = ndcOf(view.canvas, e, e.button);
    if (s.selected) s.controls.pointerHover(ndc);
    if (s.selected && s.controls.axis !== null) {
      this.focusCanvas();
      capture(view.canvas, e.pointerId, true);
      this.dragPointer = e.pointerId;
      s.controls.pointerDown(ndc);
      e.stopImmediatePropagation();
      e.preventDefault();
      return;
    }
    const hit = this.markerAt(e.clientX, e.clientY);
    if (hit) {
      this.focusCanvas();
      this.choose(hit);
      e.stopImmediatePropagation();
      e.preventDefault();
      return;
    }
    this.sweep = { id: e.pointerId, x: e.clientX, y: e.clientY };
  };

  private readonly onMove = (e: PointerEvent): void => {
    const s = this.session;
    const { view } = this.ctx;
    if (!s) return;
    if (s.controls.dragging && e.pointerId === this.dragPointer) {
      s.controls.pointerMove(ndcOf(view.canvas, e, -1));
      return;
    }
    if (e.target !== view.canvas || e.buttons !== 0) return;
    const before = s.controls.axis;
    if (s.selected) s.controls.pointerHover(ndcOf(view.canvas, e, -1));
    const hit = s.controls.axis === null ? this.markerAt(e.clientX, e.clientY) : null;
    let redraw = before !== s.controls.axis;
    if (hit !== s.hovered) {
      s.hovered = hit;
      redraw = true;
    }
    view.canvas.classList.toggle('is-pose-hot', hit !== null || s.controls.axis !== null);
    if (redraw) view.requestRender();
  };

  private readonly onUp = (e: PointerEvent): void => {
    const s = this.session;
    const { view } = this.ctx;
    if (!s) return;
    if (s.controls.dragging && e.pointerId === this.dragPointer) {
      this.dragPointer = -1;
      capture(view.canvas, e.pointerId, false);
      s.controls.pointerUp(ndcOf(view.canvas, e, 0));
      return;
    }
    const press = this.sweep;
    this.sweep = null;
    if (press && press.id === e.pointerId && e.type === 'pointerup' && s.selected && Math.hypot(e.clientX - press.x, e.clientY - press.y) < CLICK_PX) this.choose(null);
  };
}
