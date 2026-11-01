import * as THREE from 'three';
import type { KitCategory, KitItem, KitPose } from '../contract';
import type { SkyboxId } from '../../../engine/scene/types';
import { disposeTree, rng, type V3 } from './util';

export const THUMB_SIZE = 256;
const IDLE_RELEASE_MS = 1500;

export interface ThumbSource {
  byId: Map<string, KitItem>;
  template(id: string): THREE.Object3D;
  clip(id: string): THREE.AnimationClip;
  pose(id: string): (KitPose & { hips?: V3 }) | undefined;
  applyPose(root: THREE.Object3D, pose: KitPose & { hips?: V3 }): void;
}

const BACK: Record<KitCategory, [string, string]> = {
  characters: ['#566580', '#2b3446'],
  creatures: ['#76628a', '#382f48'],
  objects: ['#66707e', '#333945'],
  sets: ['#547a70', '#2a3d39'],
  shapes: ['#63697a', '#303440'],
  animations: ['#437489', '#1f3641'],
  skybox: ['#566580', '#2b3446'],
  poses: ['#7d6a56', '#3b3228'],
};

interface Framing {
  target: THREE.Vector3;
  dist: number;
  yaw: number;
  elev: number;
  shadow?: { x: number; y: number; z: number; r: number };
}

export interface ThumbsApi {
  thumb(id: string): Promise<string>;
  release(): void;
  forget(): void;
}

function canvasUrl(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(URL.createObjectURL(blob));
      else reject(new Error('kit: thumbnail encode failed'));
    }, 'image/png');
  });
}

function newCanvas(): { canvas: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = THUMB_SIZE;
  canvas.height = THUMB_SIZE;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('kit: 2d canvas unavailable');
  return { canvas, g };
}

function backdrop(g: CanvasRenderingContext2D, cat: KitCategory): void {
  const s = THUMB_SIZE;
  const [a, b] = BACK[cat];
  const grad = g.createRadialGradient(s * 0.5, s * 0.34, 8, s * 0.5, s * 0.5, s * 0.86);
  grad.addColorStop(0, a);
  grad.addColorStop(1, b);
  g.fillStyle = grad;
  g.fillRect(0, 0, s, s);
}

function skyCanvas(id: SkyboxId): HTMLCanvasElement {
  const { canvas, g } = newCanvas();
  const s = THUMB_SIZE;
  const rand = rng(99);
  const sky = (stops: [number, string][], horizon: number): void => {
    const grad = g.createLinearGradient(0, 0, 0, s * horizon);
    for (const [t, c] of stops) grad.addColorStop(t, c);
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  };
  const ground = (top: number, a: string, b: string): void => {
    const grad = g.createLinearGradient(0, s * top, 0, s);
    grad.addColorStop(0, a);
    grad.addColorStop(1, b);
    g.fillStyle = grad;
    g.fillRect(0, s * top, s, s * (1 - top));
  };
  const cloud = (x: number, y: number, w: number, color: string): void => {
    g.fillStyle = color;
    for (let i = 0; i < 5; i++) {
      g.beginPath();
      g.ellipse(x + (i - 2) * w * 0.28, y + Math.sin(i * 2.1) * w * 0.06, w * (0.3 - Math.abs(i - 2) * 0.05), w * 0.16, 0, 0, Math.PI * 2);
      g.fill();
    }
  };
  if (id === 'day') {
    sky([[0, '#3f8fe0'], [0.6, '#8ec7f2'], [1, '#dcf0fb']], 0.64);
    const sun = g.createRadialGradient(s * 0.74, s * 0.24, 2, s * 0.74, s * 0.24, 70);
    sun.addColorStop(0, 'rgba(255,250,222,1)');
    sun.addColorStop(0.22, 'rgba(255,244,190,0.9)');
    sun.addColorStop(1, 'rgba(255,244,190,0)');
    g.fillStyle = sun;
    g.fillRect(0, 0, s, s);
    cloud(s * 0.28, s * 0.3, 90, 'rgba(255,255,255,0.9)');
    cloud(s * 0.62, s * 0.5, 70, 'rgba(255,255,255,0.8)');
    ground(0.64, '#7ea35f', '#557a3f');
  } else if (id === 'night') {
    sky([[0, '#04061a'], [0.6, '#12204a'], [1, '#2a3d78']], 0.64);
    g.fillStyle = 'rgba(255,255,255,0.9)';
    for (let i = 0; i < 70; i++) {
      const r = rand() < 0.12 ? 1.8 : 1;
      g.fillRect(rand() * s, rand() * s * 0.6, r, r);
    }
    const glow = g.createRadialGradient(s * 0.3, s * 0.26, 3, s * 0.3, s * 0.26, 46);
    glow.addColorStop(0, 'rgba(240,240,225,0.55)');
    glow.addColorStop(1, 'rgba(240,240,225,0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, s, s);
    g.fillStyle = '#f1f0e4';
    g.beginPath();
    g.arc(s * 0.3, s * 0.26, 19, 0, Math.PI * 2);
    g.fill();
    ground(0.64, '#0c1220', '#05070d');
  } else if (id === 'overcast') {
    sky([[0, '#767f8a'], [0.6, '#aab2bb'], [1, '#d3d8dd']], 0.66);
    for (let i = 0; i < 9; i++) {
      const tone = 196 + Math.floor(rand() * 34);
      cloud(rand() * s, 20 + rand() * s * 0.5, 80 + rand() * 80, `rgba(${tone},${tone + 4},${tone + 10},0.55)`);
    }
    ground(0.66, '#7b8077', '#585d55');
  } else if (id === 'black') {
    g.fillStyle = '#000';
    g.fillRect(0, 0, s, s);
    const v = g.createRadialGradient(s / 2, s / 2, 20, s / 2, s / 2, s * 0.7);
    v.addColorStop(0, 'rgba(255,255,255,0.05)');
    v.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = v;
    g.fillRect(0, 0, s, s);
  } else {
    const grad = g.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0, '#d9dde3');
    grad.addColorStop(1, '#b4bac4');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
    g.strokeStyle = 'rgba(60,68,82,0.55)';
    g.lineWidth = 4;
    g.setLineDash([12, 9]);
    g.beginPath();
    g.arc(s / 2, s / 2, s * 0.26, 0, Math.PI * 2);
    g.stroke();
    g.setLineDash([]);
    g.beginPath();
    g.moveTo(s * 0.32, s * 0.68);
    g.lineTo(s * 0.68, s * 0.32);
    g.stroke();
  }
  return canvas;
}

function shapeMesh(key: string): THREE.Object3D {
  let geo: THREE.BufferGeometry;
  switch (key) {
    case 'sphere':
      geo = new THREE.SphereGeometry(0.5, 32, 20);
      break;
    case 'cylinder':
      geo = new THREE.CylinderGeometry(0.5, 0.5, 1, 32);
      break;
    case 'torus':
      geo = new THREE.TorusGeometry(0.36, 0.14, 18, 40);
      break;
    case 'cone':
      geo = new THREE.ConeGeometry(0.5, 1, 32);
      break;
    case 'capsule':
      geo = new THREE.CapsuleGeometry(0.3, 0.6, 8, 20);
      break;
    default:
      geo = new THREE.BoxGeometry(1, 1, 1);
  }
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xc9cfda, roughness: 0.6, metalness: 0.05 }));
  if (key === 'torus') mesh.rotation.x = Math.PI / 2.4;
  const holder = new THREE.Group();
  holder.add(mesh);
  return holder;
}

export function createThumbs(src: ThumbSource): ThumbsApi {
  const cache = new Map<string, Promise<string>>();
  const urls: string[] = [];
  let renderer: THREE.WebGLRenderer | null = null;
  let scene: THREE.Scene | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let queue: Promise<unknown> = Promise.resolve();
  let pending = 0;

  const ensure = (): { r: THREE.WebGLRenderer; scene: THREE.Scene } => {
    if (!renderer || !scene) {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
      renderer.setPixelRatio(1);
      renderer.setSize(THUMB_SIZE, THUMB_SIZE, false);
      renderer.setClearColor(0x000000, 0);
      scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7080, 1.6));
      const key = new THREE.DirectionalLight(0xffffff, 2.3);
      key.position.set(2.5, 4, 3);
      const rim = new THREE.DirectionalLight(0xbfd0ff, 0.9);
      rim.position.set(-3, 1.5, -2);
      scene.add(key, rim);
    }
    return { r: renderer, scene };
  };

  let releaseAsked = false;

  const release = (): void => {
    if (timer) clearTimeout(timer);
    timer = null;
    if (pending > 0) {
      releaseAsked = true;
      return;
    }
    releaseAsked = false;
    if (renderer) {
      renderer.renderLists.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer = null;
      scene = null;
    }
  };

  const schedule = (): void => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(release, IDLE_RELEASE_MS);
  };

  const compose = async (obj: THREE.Object3D, cat: KitCategory, framing: Framing): Promise<string> => {
    const { r, scene: sc } = ensure();
    const cam = new THREE.PerspectiveCamera(30, 1, 0.05, 1000);
    const dir = new THREE.Vector3(Math.sin(framing.yaw) * Math.cos(framing.elev), Math.sin(framing.elev), Math.cos(framing.yaw) * Math.cos(framing.elev));
    cam.position.copy(framing.target).addScaledVector(dir, framing.dist);
    cam.lookAt(framing.target);
    cam.updateMatrixWorld(true);
    sc.add(obj);
    r.render(sc, cam);
    const { canvas, g } = newCanvas();
    backdrop(g, cat);
    if (framing.shadow) {
      const p = new THREE.Vector3(framing.shadow.x, framing.shadow.y, framing.shadow.z).project(cam);
      const px = (p.x * 0.5 + 0.5) * THUMB_SIZE;
      const py = (-p.y * 0.5 + 0.5) * THUMB_SIZE;
      const edge = new THREE.Vector3(framing.shadow.x + framing.shadow.r, framing.shadow.y, framing.shadow.z).project(cam);
      const rad = Math.max(8, Math.abs(edge.x - p.x) * 0.5 * THUMB_SIZE * 1.2);
      g.save();
      g.translate(px, py);
      g.scale(1, 0.3);
      const sh = g.createRadialGradient(0, 0, 0, 0, 0, rad);
      sh.addColorStop(0, 'rgba(0,0,0,0.45)');
      sh.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = sh;
      g.beginPath();
      g.arc(0, 0, rad, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
    g.drawImage(r.domElement, 0, 0, THUMB_SIZE, THUMB_SIZE);
    sc.remove(obj);
    disposeTree(obj);
    r.renderLists.dispose();
    return canvasUrl(canvas);
  };

  const fit = (obj: THREE.Object3D, yaw: number, elev: number, margin: number, floor = 0): Framing => {
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(elev), Math.sin(elev), Math.cos(yaw) * Math.cos(elev));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const up = new THREE.Vector3().crossVectors(dir, right);
    const reach = Math.tan(Math.PI / 12);
    const v = new THREE.Vector3();
    let need = 0.2;
    for (let i = 0; i < 8; i++) {
      v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).sub(center);
      need = Math.max(need, v.dot(dir) + Math.max(Math.abs(v.dot(right)), Math.abs(v.dot(up))) / reach);
    }
    const dist = Math.max(need * margin, floor);
    return { target: center, dist, yaw, elev, shadow: { x: center.x, y: Math.min(box.min.y, 0), z: center.z, r: Math.max(size.x, size.z) * 0.5 } };
  };

  const render = async (item: KitItem): Promise<string> => {
    const cat = item.category;
    if (cat === 'skybox') return canvasUrl(skyCanvas(item.skybox ?? 'empty'));
    if (cat === 'shapes') {
      const obj = shapeMesh(item.shape ?? 'cube');
      return compose(obj, cat, fit(obj, 0.65, 0.4, 1.15));
    }
    if (cat === 'animations') {
      const obj = src.template('char.mannequin');
      const clip = src.clip(item.id);
      const mixer = new THREE.AnimationMixer(obj);
      mixer.clipAction(clip).play();
      const at = typeof clip.userData?.thumbAt === 'number' ? clip.userData.thumbAt : 0.3;
      mixer.setTime(at * clip.duration);
      obj.updateMatrixWorld(true);
      const url = await compose(obj, cat, fit(obj, 0.7, 0.12, 1.12, 4.5));
      mixer.stopAllAction();
      return url;
    }
    if (cat === 'poses') {
      const obj = src.template('char.wooden');
      const pose = src.pose(item.id);
      if (pose) src.applyPose(obj, pose);
      obj.updateMatrixWorld(true);
      return compose(obj, cat, fit(obj, 0.55, 0.12, 1.12, 4.1));
    }
    const obj = src.template(item.id);
    if (cat === 'characters') return compose(obj, cat, fit(obj, 0.45, 0.12, 1.12));
    if (cat === 'sets') return compose(obj, cat, fit(obj, 0.5, 0.52, 1.04));
    if (cat === 'creatures') return compose(obj, cat, fit(obj, 0.7, 0.28, 1.1));
    return compose(obj, cat, fit(obj, 0.6, 0.3, 1.1));
  };

  const thumb = (id: string): Promise<string> => {
    const hit = cache.get(id);
    if (hit) return hit;
    const item = src.byId.get(id);
    if (!item) return Promise.reject(new Error(`kit: unknown item ${id}`));
    pending++;
    const run = queue.then(() => render(item));
    queue = run
      .catch(() => undefined)
      .then(() => {
        pending--;
        if (pending !== 0) return;
        if (releaseAsked) release();
        else schedule();
      });
    const result = run.then((url) => {
      urls.push(url);
      return url;
    });
    result.catch(() => cache.delete(id));
    cache.set(id, result);
    return result;
  };

  const forget = (): void => {
    for (const u of urls) URL.revokeObjectURL(u);
    urls.length = 0;
    cache.clear();
  };

  return { thumb, release, forget };
}
