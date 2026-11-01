import * as THREE from 'three';
import { EDITOR_LAYER } from '../contract';
import type { SceneObject } from '../../../engine/scene/types';
import { unpickable } from './common';
import { LABEL_BACK, LABEL_EDGE, LABEL_HEIGHT, LABEL_INK } from './palette';

export interface Placeholder {
  root: THREE.Object3D;
  dispose(): void;
}

const FONT = '600 40px Inter, system-ui, sans-serif';
const PAD_X = 22;
const CANVAS_H = 72;
const MAX_CHARS = 36;

export function needsPlaceholder(obj: Readonly<SceneObject>): boolean {
  return obj.asset !== null && (obj.kind === 'model' || obj.kind === 'splat' || obj.kind === 'image' || obj.kind === 'video');
}

function label(name: string): string {
  const clean = name.trim() || 'Untitled';
  const short = clean.length > MAX_CHARS ? `${clean.slice(0, MAX_CHARS - 1)}...` : clean;
  return `Loading: ${short}`;
}

function paint(text: string): HTMLCanvasElement {
  const probe = document.createElement('canvas').getContext('2d');
  let width = 160;
  if (probe) {
    probe.font = FONT;
    width = Math.ceil(probe.measureText(text).width) + PAD_X * 2;
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = CANVAS_H;
  const g = canvas.getContext('2d');
  if (!g) return canvas;
  g.fillStyle = LABEL_BACK;
  if (typeof g.roundRect === 'function') {
    g.beginPath();
    g.roundRect(1, 1, width - 2, CANVAS_H - 2, (CANVAS_H - 2) / 2);
    g.fill();
    g.strokeStyle = LABEL_EDGE;
    g.lineWidth = 2;
    g.stroke();
  } else {
    g.fillRect(0, 0, width, CANVAS_H);
  }
  g.font = FONT;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = LABEL_INK;
  g.fillText(text, width / 2, CANVAS_H / 2 + 2);
  return canvas;
}

export function createPlaceholder(obj: Readonly<SceneObject>): Placeholder {
  const canvas = paint(label(obj.name));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  const material = new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false, depthWrite: false, toneMapped: false });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set((canvas.width / canvas.height) * LABEL_HEIGHT, LABEL_HEIGHT, 1);
  sprite.renderOrder = 1000;
  sprite.layers.set(EDITOR_LAYER);
  unpickable(sprite);
  const root = new THREE.Object3D();
  root.layers.set(EDITOR_LAYER);
  root.position.fromArray(obj.transform.position);
  root.add(sprite);
  let done = false;
  return {
    root,
    dispose() {
      if (done) return;
      done = true;
      root.removeFromParent();
      root.remove(sprite);
      texture.dispose();
      material.dispose();
    },
  };
}
