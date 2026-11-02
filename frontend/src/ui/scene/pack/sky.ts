import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { fileUrl } from './api';
import { packStore } from './state';
import { isPackId, itemIdOf, type PackItem } from './types';

const MAX_EDGE = 4096;

export interface Sky {
  background: THREE.Texture;
  light: THREE.Texture;
  dispose(): void;
}

async function image(item: PackItem): Promise<THREE.Texture> {
  const url = fileUrl(item.id);
  const ext = item.file.slice(item.file.lastIndexOf('.') + 1).toLowerCase();
  if (ext === 'hdr') return new HDRLoader().loadAsync(url);
  if (ext === 'exr') return new EXRLoader().loadAsync(url);
  const res = await fetch(url);
  if (!res.ok) throw new Error('sky');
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

export async function loadSky(item: PackItem, renderer: THREE.WebGLRenderer): Promise<Sky> {
  const tex = await image(item);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  const maker = new THREE.PMREMGenerator(renderer);
  const target = maker.fromEquirectangular(tex);
  maker.dispose();
  return {
    background: tex,
    light: target.texture,
    dispose() {
      tex.dispose();
      target.dispose();
    },
  };
}

export function mountSky(ctx: SceneContext): void {
  let run = 0;
  let current: { id: string; sky: Sky } | null = null;

  const drop = (): void => {
    if (!current) return;
    ctx.view.setPanorama(null, null);
    current.sky.dispose();
    current = null;
    ctx.view.requestRender();
  };

  const apply = (): void => {
    const want = ctx.store.doc.skybox as string;
    const mine = isPackId(want) && ctx.store.doc.environment === null;
    if (!mine) {
      if (current) drop();
      return;
    }
    const id = itemIdOf(want);
    if (current?.id === id) return;
    const item = packStore.item(id);
    drop();
    const mark = ++run;
    if (!item || !item.installed) {
      if (packStore.snapshot.loaded) ctx.toast(t('This scene uses a sky from the starter pack. Install the starter pack to see it.'), 'warning', { key: 'pack-sky-missing' });
      return;
    }
    loadSky(item, ctx.view.renderer).then(
      (sky) => {
        if (mark !== run || ctx.store.doc.skybox !== want || ctx.store.doc.environment !== null) {
          sky.dispose();
          return;
        }
        current = { id, sky };
        ctx.view.setPanorama(sky.background, sky.light);
        ctx.view.requestRender();
      },
      (err) => {
        console.error('[pack] sky', err);
        ctx.toast(t('Could not load this sky.'), 'error', { key: 'pack-sky-failed' });
      },
    );
  };

  ctx.store.on('env', (keys) => {
    if (keys.includes('skybox') || keys.includes('environment')) queueMicrotask(apply);
  });
  ctx.store.on('reset', () => queueMicrotask(apply));
  packStore.on(() => queueMicrotask(apply));
  apply();
}
