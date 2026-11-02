import * as THREE from 'three';
import { lookAtEuler } from '../../../engine/scene/matrix';
import type { SceneEnvironment, Vec3 } from '../../../engine/scene/types';
import { delayedIndicator } from '../../dom';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { CONTENT_LAYER } from '../contract';
import { disposeLoaded, loadWorld, type Loaded } from './load';

export const EYE_HEIGHT = 1.6;
const NEAR_CENTRE = 0.5;

export interface Runtime {
  ctx: SceneContext;
  key: string;
  run: number;
  abort: AbortController | null;
  loaded: Loaded | null;
  ready: Promise<boolean>;
}

const runtimes = new WeakMap<object, Runtime>();

export const runtimeOf = (ctx: Pick<SceneContext, 'store'>): Runtime | undefined => runtimes.get(ctx.store);

export function createRuntime(ctx: SceneContext): Runtime {
  const rt: Runtime = { ctx, key: 'null', run: 0, abort: null, loaded: null, ready: Promise.resolve(true) };
  runtimes.set(ctx.store, rt);
  return rt;
}

function release(rt: Runtime): void {
  rt.abort?.abort();
  rt.abort = null;
  const had = rt.loaded;
  rt.loaded = null;
  if (!had) return;
  const { view } = rt.ctx;
  if (had.collider) view.removeSurface(had.collider);
  view.setPanorama(null, null);
  view.worldSplats = false;
  disposeLoaded(had);
}

async function build(rt: Runtime, env: SceneEnvironment, run: number, abort: AbortController): Promise<boolean> {
  const { ctx } = rt;
  let dismiss: (() => void) | null = null;
  const stop = delayedIndicator(
    () => {
      dismiss = ctx.toast(t('Loading the world...'), 'info', { key: 'scene-world-busy', ms: 0 });
    },
    () => {
      dismiss?.();
      dismiss = null;
    },
  );
  try {
    const loaded = await loadWorld(
      env,
      { renderer: ctx.view.renderer, kit: ctx.kit, requestRender: () => ctx.view.requestRender(), prepare: () => ctx.view.prepareSplats() },
      abort.signal,
    );
    if (run !== rt.run || abort.signal.aborted) {
      disposeLoaded(loaded);
      return false;
    }
    rt.loaded = loaded;
    ctx.view.scene.add(loaded.group);
    if (loaded.collider) ctx.view.addSurface(loaded.collider);
    ctx.view.worldSplats = true;
    ctx.view.setPanorama(loaded.pano, loaded.light);
    ctx.view.requestRender();
    return true;
  } catch (err) {
    if (!abort.signal.aborted && run === rt.run) {
      console.error('[scene] world', err);
      ctx.toast(t('Could not load this world.'), 'error', { key: 'scene-world-failed' });
    }
    return false;
  } finally {
    stop();
  }
}

export function sync(rt: Runtime): Promise<boolean> {
  const want = rt.ctx.store.doc.environment;
  const key = JSON.stringify(want);
  if (key === rt.key) return rt.ready;
  rt.key = key;
  release(rt);
  const run = ++rt.run;
  if (!want) {
    rt.ready = Promise.resolve(true);
    rt.ctx.view.requestRender();
    return rt.ready;
  }
  const abort = new AbortController();
  rt.abort = abort;
  rt.ready = build(rt, want, run, abort);
  return rt.ready;
}

export function floorAt(rt: Runtime, x: number, z: number, fromY: number): number | null {
  const solid = rt.loaded?.collider;
  if (!solid) return 0;
  const ray = new THREE.Raycaster(new THREE.Vector3(x, fromY, z), new THREE.Vector3(0, -1, 0), 0, 200);
  ray.layers.set(CONTENT_LAYER);
  const hit = ray.intersectObject(solid, true)[0];
  return hit ? hit.point.y : null;
}

export function placeCameras(rt: Runtime): void {
  const { store } = rt.ctx;
  const loaded = rt.loaded;
  if (!loaded) return;
  loaded.group.updateMatrixWorld(true);
  const box = loaded.splat.bounds ? loaded.splat.bounds() : new THREE.Box3().setFromObject(loaded.group);
  const centre = box.getCenter(new THREE.Vector3());
  let x = 0;
  let z = 0;
  let floor = floorAt(rt, x, z, EYE_HEIGHT);
  if (floor === null) {
    x = centre.x;
    z = centre.z;
    floor = floorAt(rt, x, z, EYE_HEIGHT) ?? 0;
  }
  const eye: Vec3 = [x, floor + EYE_HEIGHT, z];
  const flat = Math.hypot(centre.x - x, centre.z - z);
  const target: Vec3 = flat > NEAR_CENTRE ? [centre.x, eye[1], centre.z] : [x, eye[1], z - 1];
  const rotation = lookAtEuler(eye, target);
  store.setView({ position: eye, rotation });
  const cameras = store.cameras;
  if (cameras.length === 1 && store.doc.objects.every((o) => o.kind === 'camera')) {
    store.update(cameras[0].id, { transform: { position: eye, rotation, scale: [1, 1, 1] } }, { history: false, label: 'Place camera' });
  }
}
