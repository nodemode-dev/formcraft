import * as THREE from 'three';
import { EDITOR_LAYER, type Built } from '../contract';

export interface ObjectBuilt extends Built {
  localBounds?(): THREE.Box3;
  whenSeeked?(): Promise<void>;
  setActive?(on: boolean): void;
}

export const SELECTION_ONLY = 'selectionOnly';

export const MESSAGES = {
  model: 'Could not load this 3D model.',
  world: 'Could not load this world.',
  image: 'Could not load this image.',
  video: 'Could not load this video.',
} as const;

export function abortError(): Error {
  const err = new Error('Cancelled.');
  err.name = 'AbortError';
  return err;
}

export function isAbort(err: unknown): boolean {
  return typeof err === 'object' && err !== null && (err as { name?: unknown }).name === 'AbortError';
}

export function loadError(signal: AbortSignal, message: string): Error {
  return signal.aborted ? abortError() : new Error(message);
}

export function checkAbort(signal: AbortSignal): void {
  if (signal.aborted) throw abortError();
}

export function once(fn: () => void): () => void {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    fn();
  };
}

export function reducedMotion(): boolean {
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

function sixDigits(text: string): string | null {
  const m = HEX.exec(text.trim());
  if (!m) return null;
  const h = m[1];
  if (h.length === 3) return h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  return h.slice(0, 6);
}

export function parseColor(value: unknown, fallback: string): THREE.Color {
  const digits = (typeof value === 'string' ? sixDigits(value) : null) ?? sixDigits(fallback) ?? 'ffffff';
  return new THREE.Color(`#${digits}`);
}

export function markEditor(node: THREE.Object3D): void {
  node.traverse((n) => n.layers.set(EDITOR_LAYER));
}

export function hitMesh(geometry: THREE.BufferGeometry, side: THREE.Side = THREE.DoubleSide): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ visible: false, side }));
  mesh.layers.set(EDITOR_LAYER);
  return mesh;
}

export function unpickable(node: THREE.Object3D): void {
  node.raycast = () => undefined;
}

export function releaseTexture(tex: THREE.Texture): void {
  const data = (tex.source as { data?: unknown } | undefined)?.data;
  tex.dispose();
  if (typeof ImageBitmap !== 'undefined' && data instanceof ImageBitmap) data.close();
}

export function boundsOf(root: THREE.Object3D, local: THREE.Box3): () => THREE.Box3 {
  return () => {
    root.updateWorldMatrix(true, false);
    return local.clone().applyMatrix4(root.matrixWorld);
  };
}

export function localBox(root: THREE.Object3D, precise = false): THREE.Box3 {
  root.updateWorldMatrix(true, true);
  const box = new THREE.Box3().setFromObject(root, precise);
  if (box.isEmpty()) box.set(new THREE.Vector3(-0.05, -0.05, -0.05), new THREE.Vector3(0.05, 0.05, 0.05));
  return box;
}
