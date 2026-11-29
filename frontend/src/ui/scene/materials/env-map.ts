import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { cleanEnvMap, isRadianceName, type SceneEnvMap } from '../../../engine/scene/env-map';
import { isPackSky } from '../../../engine/scene/types';
import { mediaFileUrl, getMedia } from '../../../io/api';
import { t } from '../../i18n';
import type { SceneContext } from '../context';

const MAX_EDGE = 4096;
const DEG = Math.PI / 180;

interface Loaded {
  id: string;
  background: THREE.Texture;
  light: THREE.Texture;
  dispose(): void;
}

async function picture(url: string, hdr: boolean): Promise<THREE.Texture> {
  if (hdr) {
    try {
      return await new HDRLoader().loadAsync(url);
    } catch {
      return await new EXRLoader().loadAsync(url);
    }
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error('environment');
  const blob = await res.blob();
  const opts = { imageOrientation: 'flipY', premultiplyAlpha: 'none' } as const;
  let bitmap = await createImageBitmap(blob, opts);
  if (bitmap.width > MAX_EDGE) {
    const small = await createImageBitmap(blob, { ...opts, resizeWidth: MAX_EDGE, resizeHeight: Math.max(1, Math.round((bitmap.height * MAX_EDGE) / bitmap.width)), resizeQuality: 'high' });
    bitmap.close();
    bitmap = small;
  }
  const tex = new THREE.Texture(bitmap);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

async function load(map: SceneEnvMap, renderer: THREE.WebGLRenderer): Promise<Loaded> {
  const tex = await picture(mediaFileUrl(map.image.$media), map.hdr);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  const maker = new THREE.PMREMGenerator(renderer);
  const target = maker.fromEquirectangular(tex);
  maker.dispose();
  return {
    id: map.image.$media,
    background: tex,
    light: target.texture,
    dispose() {
      tex.dispose();
      target.dispose();
    },
  };
}

let quiet = false;

export function mountEnvMap(ctx: SceneContext): void {
  const scene = ctx.view.scene;
  let current: Loaded | null = null;
  let shown = false;
  let run = 0;
  let timer = 0;

  const look = (map: SceneEnvMap | null): void => {
    if (map) {
      scene.userData.envIntensity = map.intensity;
      scene.environmentRotation.set(0, map.rotation * DEG, 0);
      scene.backgroundRotation.set(0, map.rotation * DEG, 0);
    } else {
      delete scene.userData.envIntensity;
      scene.environmentRotation.set(0, 0, 0);
      scene.backgroundRotation.set(0, 0, 0);
    }
  };

  const show = (map: SceneEnvMap, loaded: Loaded): void => {
    look(map);
    ctx.view.setPanorama(map.background ? loaded.background : null, loaded.light);
    shown = true;
    ctx.view.requestRender();
  };

  const apply = (): void => {
    const map = ctx.store.doc.envMap ?? null;
    const usable = map !== null && ctx.store.doc.environment === null;
    if (!usable) {
      run++;
      if (shown && ctx.store.doc.environment === null && !isPackSky(ctx.store.doc.skybox)) ctx.view.setPanorama(null, null);
      shown = false;
      look(null);
      current?.dispose();
      current = null;
      ctx.view.requestRender();
      return;
    }
    if (current && current.id === map.image.$media) {
      show(map, current);
      return;
    }
    const mark = ++run;
    load(map, ctx.view.renderer).then(
      (loaded) => {
        const now = ctx.store.doc.envMap ?? null;
        if (mark !== run || !now || now.image.$media !== loaded.id || ctx.store.doc.environment !== null) {
          loaded.dispose();
          return;
        }
        const old = current;
        current = loaded;
        show(now, loaded);
        old?.dispose();
      },
      (err) => {
        console.error('[scene] environment map', err);
        if (mark === run) ctx.toast(t('Could not load this environment image.'), 'error', { key: 'env-map-failed' });
      },
    );
  };

  const later = (): void => {
    window.clearTimeout(timer);
    timer = window.setTimeout(apply, 0);
  };

  ctx.store.on('env', (keys) => {
    const map = ctx.store.doc.envMap;
    if (keys.includes('skybox') && !quiet && map && (map.background || isPackSky(ctx.store.doc.skybox))) ctx.store.setEnvMap(null);
    if (keys.includes('envMap') || keys.includes('environment') || keys.includes('skybox')) later();
  });
  ctx.store.on('reset', later);
  apply();
}

export async function setSceneEnvMap(ctx: SceneContext, mediaId: string, name: string, extra: Partial<SceneEnvMap> = {}): Promise<boolean> {
  let hdr = isRadianceName(name);
  if (!hdr && !/\.(jpe?g|png|webp|avif)$/i.test(name)) {
    try {
      const m = await getMedia(mediaId);
      hdr = isRadianceName(m.name) || /radiance|exr/i.test(m.mime);
    } catch {
      hdr = false;
    }
  }
  const before = ctx.store.doc.envMap;
  const map = cleanEnvMap({ intensity: before?.intensity ?? 1, rotation: before?.rotation ?? 0, background: before?.background ?? true, ...extra, image: { $media: mediaId }, name, hdr });
  if (!map) return false;
  quiet = true;
  try {
    if (isPackSky(ctx.store.doc.skybox)) ctx.store.setSkybox('empty');
  } finally {
    quiet = false;
  }
  if (ctx.store.doc.environment) ctx.toast(t('A placed world sets the light now. The environment image applies when the world is removed.'), 'info', { key: 'env-map-world' });
  ctx.store.setEnvMap(map);
  return true;
}

export function patchSceneEnvMap(ctx: SceneContext, patch: Partial<Pick<SceneEnvMap, 'intensity' | 'rotation' | 'background'>>): boolean {
  const now = ctx.store.doc.envMap;
  return !!now && ctx.store.setEnvMap({ ...now, ...patch });
}
