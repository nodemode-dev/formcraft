import * as THREE from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { EXRLoader } from 'three/addons/loaders/EXRLoader.js';
import type { KitItem } from '../contract';
import { createThumbs, THUMB_SIZE } from '../kit/thumbs';
import { instantiate } from '../kit/util';
import { fileUrl } from './api';
import { packTemplate } from './model';
import { packStore } from './state';
import type { PackItem } from './types';
import { packKey } from './types';

const DB = 'formcraft-pack-thumbs';
const STORE = 'thumbs';
const loaded = new Map<string, THREE.Object3D>();
const byId = new Map<string, KitItem>();
const urls = new Map<string, Promise<string>>();
let db: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  db ??= new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return db;
}

async function recall(key: string): Promise<Blob | null> {
  const handle = await open();
  if (!handle) return null;
  return new Promise((resolve) => {
    try {
      const req = handle.transaction(STORE, 'readonly').objectStore(STORE).get(key);
      req.onsuccess = () => resolve(req.result instanceof Blob ? req.result : null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function remember(key: string, blob: Blob): Promise<void> {
  const handle = await open();
  if (!handle) return;
  try {
    handle.transaction(STORE, 'readwrite').objectStore(STORE).put(blob, key);
  } catch {
    return;
  }
}

const thumbs = createThumbs({
  byId,
  template: (id) => instantiate(loaded.get(id) as THREE.Object3D),
  clip: () => {
    throw new Error('pack: no clips');
  },
  pose: () => undefined,
  applyPose: () => undefined,
});

export function kitItemOf(item: PackItem): KitItem {
  const key = packKey(item.id);
  if (item.kind === 'character') return { id: key, category: 'characters', name: item.name, description: item.description, kind: 'model', role: 'character', rig: 'humanoid' };
  if (item.kind === 'set') return { id: key, category: 'sets', name: item.name, description: item.description, kind: 'model', role: 'set' };
  return { id: key, category: 'skybox', name: item.name, description: item.description };
}

function srgb(v: number): number {
  const m = v / (1 + v);
  return Math.round(255 * Math.pow(Math.max(0, m), 1 / 2.2));
}

async function skyCanvas(item: PackItem): Promise<HTMLCanvasElement> {
  const ext = item.file.slice(item.file.lastIndexOf('.') + 1).toLowerCase();
  const out = document.createElement('canvas');
  out.width = THUMB_SIZE;
  out.height = THUMB_SIZE;
  const g = out.getContext('2d');
  if (!g) throw new Error('pack: 2d canvas unavailable');
  const url = fileUrl(item.id);
  if (ext === 'hdr' || ext === 'exr') {
    const tex = (await (ext === 'hdr' ? new HDRLoader().loadAsync(url) : new EXRLoader().loadAsync(url))) as THREE.DataTexture;
    const { width, height, data } = tex.image as { width: number; height: number; data: ArrayLike<number> };
    const half = tex.type === THREE.HalfFloatType;
    const img = g.createImageData(THUMB_SIZE, THUMB_SIZE);
    const top = Math.floor(height * 0.18);
    const span = Math.floor(height * 0.5);
    const wide = Math.floor(width * 0.34);
    const flip = tex.flipY;
    for (let y = 0; y < THUMB_SIZE; y++) {
      for (let x = 0; x < THUMB_SIZE; x++) {
        const sx = Math.floor((x / THUMB_SIZE) * wide);
        let sy = top + Math.floor((y / THUMB_SIZE) * span);
        if (!flip) sy = height - 1 - sy;
        const at = (sy * width + sx) * 4;
        const o = (y * THUMB_SIZE + x) * 4;
        for (let c = 0; c < 3; c++) {
          const raw = data[at + c];
          img.data[o + c] = srgb(half ? THREE.DataUtils.fromHalfFloat(raw) : raw);
        }
        img.data[o + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    tex.dispose();
    return out;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error('pack: sky file');
  const bitmap = await createImageBitmap(await res.blob());
  const w = bitmap.width * 0.34;
  const h = bitmap.height * 0.5;
  g.drawImage(bitmap, bitmap.width * 0.1, bitmap.height * 0.18, w, h, 0, 0, THUMB_SIZE, THUMB_SIZE);
  bitmap.close();
  return out;
}

const blobOf = (canvas: HTMLCanvasElement): Promise<Blob> =>
  new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('pack: thumbnail encode failed'))), 'image/png'));

async function make(item: PackItem, key: string): Promise<string> {
  const saved = await recall(key);
  if (saved) return URL.createObjectURL(saved);
  if (item.kind === 'sky') {
    const blob = await blobOf(await skyCanvas(item));
    void remember(key, blob);
    return URL.createObjectURL(blob);
  }
  const id = packKey(item.id);
  loaded.set(id, await packTemplate(item));
  byId.set(id, kitItemOf(item));
  const url = await thumbs.thumb(id);
  try {
    const blob = await (await fetch(url)).blob();
    void remember(key, blob);
  } catch {
    return url;
  }
  return url;
}

export function packThumb(kitId: string): Promise<string> {
  const item = packStore.item(kitId.slice(5));
  if (!item || !item.installed) return Promise.reject(new Error('pack: not installed'));
  const key = `${packStore.snapshot.info?.version ?? '0'}:${item.id}:${item.bytes}`;
  let got = urls.get(key);
  if (!got) {
    got = make(item, key);
    urls.set(key, got);
    got.catch(() => urls.delete(key));
  }
  return got;
}
