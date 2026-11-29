import * as THREE from 'three';
import type { SceneSource } from '../../../engine/scene/types';
import type { ObjectDisplay, ViewportState } from '../../../engine/scene/viewport';
import { CONTENT_LAYER, EDITOR_LAYER } from '../contract';
import type { ObjectSync } from './objects';
import type { SceneTheme } from './theme';

type Look = 'keep' | 'solid' | 'wire' | 'hide';

interface Swap {
  mesh: THREE.Mesh;
  material: THREE.Material | THREE.Material[];
  visible: boolean;
  look: Look;
  sides: Array<[THREE.Material, THREE.Side]>;
}

const AXIS_REACH = 900;
const NO_BOX = new Set(['camera', 'light', 'group']);

function drawable(mesh: THREE.Mesh): boolean {
  if (!mesh.layers.isEnabled(CONTENT_LAYER)) return false;
  const m = mesh.material;
  const list = Array.isArray(m) ? m : [m];
  return list.length > 0 && list.every((x) => !(x instanceof THREE.ShaderMaterial) && x.visible !== false);
}

function lineSegments(from: THREE.Vector3, to: THREE.Vector3, color: THREE.Color): THREE.Line {
  const geo = new THREE.BufferGeometry().setFromPoints([from, to]);
  const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.75, depthWrite: false }));
  line.layers.set(EDITOR_LAYER);
  line.renderOrder = -1;
  line.raycast = () => undefined;
  return line;
}

export class Display {
  readonly group = new THREE.Group();
  private readonly solid = new THREE.MeshStandardMaterial({ roughness: 0.75, metalness: 0, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  private readonly wire = new THREE.MeshBasicMaterial({ wireframe: true, side: THREE.DoubleSide });
  private readonly overlay = new THREE.MeshBasicMaterial({ wireframe: true, transparent: true, opacity: 0.55, depthWrite: false, side: THREE.DoubleSide });
  private readonly boxes: THREE.Box3Helper[] = [];
  private readonly axes = new THREE.Group();
  private swaps: Swap[] = [];
  private helpers: Array<[THREE.Object3D, boolean]> = [];
  private wirePassWanted = false;
  private boxColor = new THREE.Color(0xffffff);

  constructor(private readonly scene: THREE.Scene, private readonly sync: ObjectSync, private readonly source: SceneSource, private readonly state: ViewportState) {
    this.group.name = 'display';
    this.group.visible = false;
    this.axes.name = 'axes';
    this.group.add(this.axes);
    scene.add(this.group);
  }

  setTheme(theme: SceneTheme): void {
    this.solid.color.copy(theme.solid);
    this.wire.color.copy(theme.wire);
    this.overlay.color.copy(theme.solid).multiplyScalar(0.3);
    this.boxColor.copy(theme.wire);
    for (const b of this.boxes) (b.material as THREE.LineBasicMaterial).color.copy(theme.wire);
    for (const child of [...this.axes.children]) {
      this.axes.remove(child);
      const line = child as THREE.Line;
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    }
    const y = 0.001;
    this.axes.add(lineSegments(new THREE.Vector3(-AXIS_REACH, y, 0), new THREE.Vector3(AXIS_REACH, y, 0), theme.axisX));
    this.axes.add(lineSegments(new THREE.Vector3(0, y, -AXIS_REACH), new THREE.Vector3(0, y, AXIS_REACH), theme.axisZ));
  }

  private lookFor(display: ObjectDisplay): Look {
    if (display === 'wire') return 'wire';
    if (display === 'bounds') return 'hide';
    const mode = this.state.mode;
    if (mode === 'solid' || mode === 'solid-wire') return 'solid';
    if (mode === 'wire') return 'wire';
    if (mode === 'bounds') return 'hide';
    return 'keep';
  }

  begin(grid: boolean): void {
    const st = this.state;
    const cull = st.overlay('backface');
    this.solid.side = cull ? THREE.FrontSide : THREE.DoubleSide;
    this.wire.side = this.solid.side;
    this.overlay.side = this.solid.side;
    const boxed = new Set<string>();
    const cache = new Map<string, ObjectDisplay>();
    this.sync.content.traverse((node) => {
      const mesh = node as THREE.Mesh;
      if (!mesh.isMesh || !drawable(mesh)) return;
      const id = this.sync.idOf(mesh);
      let display: ObjectDisplay = 'inherit';
      if (id) {
        const hit = cache.get(id);
        display = hit ?? st.objectDisplay(id);
        if (!hit) cache.set(id, display);
      }
      const look = this.lookFor(display);
      if (look === 'hide' && id) boxed.add(id);
      if (look === 'keep' && !cull) return;
      const swap: Swap = { mesh, material: mesh.material, visible: mesh.visible, look, sides: [] };
      if (look === 'keep') {
        for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
          swap.sides.push([m, m.side]);
          m.side = THREE.FrontSide;
        }
      } else if (look === 'hide') mesh.visible = false;
      else mesh.material = look === 'solid' ? this.solid : this.wire;
      this.swaps.push(swap);
    });
    this.wirePassWanted = st.mode === 'solid-wire' && this.swaps.some((s) => s.look === 'solid' && s.visible);
    for (const id of this.sync.ids()) {
      const built = this.sync.builtOf(id);
      const kind = this.source.object(id)?.kind;
      if (!built?.helpers) continue;
      const off = (kind === 'light' && !st.overlay('lights')) || (kind === 'camera' && !st.overlay('cameras'));
      if (!off) continue;
      for (const h of built.helpers) {
        this.helpers.push([h, h.visible]);
        h.visible = false;
      }
    }
    let used = 0;
    for (const id of boxed) {
      const obj = this.source.object(id);
      if (!obj || !obj.visible || NO_BOX.has(obj.kind)) continue;
      const root = this.sync.rootOf(id);
      if (!root) continue;
      root.updateWorldMatrix(true, true);
      const box = this.sync.boundsOf(id);
      if (!box) continue;
      let helper = this.boxes[used];
      if (!helper) {
        helper = new THREE.Box3Helper(new THREE.Box3(), this.boxColor.clone());
        helper.layers.set(EDITOR_LAYER);
        helper.raycast = () => undefined;
        this.boxes.push(helper);
        this.group.add(helper);
      }
      helper.box.copy(box);
      helper.visible = true;
      used++;
    }
    for (let i = used; i < this.boxes.length; i++) this.boxes[i].visible = false;
    this.axes.visible = st.overlay('axes') && grid;
    this.group.visible = true;
  }

  get wantsWirePass(): boolean {
    return this.wirePassWanted;
  }

  wirePass(renderer: THREE.WebGLRenderer, draw: () => void): void {
    const hidden: THREE.Object3D[] = [];
    for (const child of this.scene.children) {
      if (child !== this.sync.content && child.visible) {
        child.visible = false;
        hidden.push(child);
      }
    }
    const shown: THREE.Mesh[] = [];
    const quiet: THREE.Object3D[] = [];
    const solid = new Set(this.swaps.filter((s) => s.look === 'solid' && s.visible).map((s) => s.mesh));
    this.sync.content.traverse((node) => {
      if (solid.has(node as THREE.Mesh)) {
        (node as THREE.Mesh).material = this.overlay;
        shown.push(node as THREE.Mesh);
      } else if (((node as THREE.Mesh).isMesh || (node as THREE.Line).isLine || (node as THREE.Points).isPoints || (node as THREE.Sprite).isSprite) && node.visible) {
        node.visible = false;
        quiet.push(node);
      }
    });
    const background = this.scene.background;
    const auto = renderer.autoClear;
    this.scene.background = null;
    renderer.autoClear = false;
    try {
      draw();
    } finally {
      renderer.autoClear = auto;
      this.scene.background = background;
      for (const m of shown) m.material = this.solid;
      for (const n of quiet) n.visible = true;
      for (const n of hidden) n.visible = true;
    }
  }

  end(): void {
    for (const s of this.swaps) {
      s.mesh.material = s.material;
      s.mesh.visible = s.visible;
      for (const [m, side] of s.sides) m.side = side;
    }
    this.swaps = [];
    for (const [h, v] of this.helpers) h.visible = v;
    this.helpers = [];
    this.group.visible = false;
    this.wirePassWanted = false;
  }

  hideForRender(): () => void {
    const hidden: THREE.Object3D[] = [];
    for (const [id, display] of this.state.objectEntries()) {
      if (display !== 'no-render') continue;
      const root = this.sync.rootOf(id);
      if (root && root.visible) {
        root.visible = false;
        hidden.push(root);
      }
    }
    return () => {
      for (const n of hidden) n.visible = true;
    };
  }

  dispose(): void {
    this.end();
    this.scene.remove(this.group);
    this.solid.dispose();
    this.wire.dispose();
    this.overlay.dispose();
    for (const b of this.boxes) {
      b.geometry.dispose();
      (b.material as THREE.Material).dispose();
    }
    for (const child of this.axes.children) {
      const line = child as THREE.Line;
      line.geometry.dispose();
      (line.material as THREE.Material).dispose();
    }
  }
}
