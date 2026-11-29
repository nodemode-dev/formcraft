import * as THREE from 'three';

export interface SceneTheme {
  light: boolean;
  outline: THREE.Color;
  outlineDeep: THREE.Color;
  lightSky: THREE.Color;
  axisX: THREE.Color;
  axisY: THREE.Color;
  axisZ: THREE.Color;
  solid: THREE.Color;
  wire: THREE.Color;
}

const FALLBACK = { outline: 0xfdba74, outlineDeep: 0xc2410c, lightSky: 0xf5f6f8, axisX: 0xf05a6a, axisY: 0x8bd450, axisZ: 0x4f9cf7, solid: 0xb8bcc4, wire: 0xe6e8ec };

let probe: CanvasRenderingContext2D | null | undefined;

function parse(css: string, fallback: number): THREE.Color {
  const color = new THREE.Color(fallback);
  if (!css) return color;
  if (probe === undefined) probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  if (!probe) return color;
  probe.fillStyle = '#010203';
  probe.fillStyle = css;
  if (probe.fillStyle === '#010203') return color;
  probe.clearRect(0, 0, 1, 1);
  probe.fillRect(0, 0, 1, 1);
  const d = probe.getImageData(0, 0, 1, 1).data;
  return color.setRGB(d[0] / 255, d[1] / 255, d[2] / 255, THREE.SRGBColorSpace);
}

export function readTheme(node: HTMLElement): SceneTheme {
  const style = getComputedStyle(node);
  const pick = (name: string, fallback: number): THREE.Color => parse(style.getPropertyValue(name).trim(), fallback);
  return {
    light: document.body.classList.contains('theme-light'),
    outline: pick('--scene-outline', FALLBACK.outline),
    outlineDeep: pick('--scene-outline-deep', FALLBACK.outlineDeep),
    lightSky: pick('--scene-light-sky', FALLBACK.lightSky),
    axisX: pick('--scene-axis-x', FALLBACK.axisX),
    axisY: pick('--scene-axis-y', FALLBACK.axisY),
    axisZ: pick('--scene-axis-z', FALLBACK.axisZ),
    solid: pick('--scene-solid', FALLBACK.solid),
    wire: pick('--scene-wire', FALLBACK.wire),
  };
}

export function watchTheme(node: HTMLElement, apply: (theme: SceneTheme) => void): () => void {
  let last = '';
  const read = (): void => {
    const sig = `${document.body.className}|${document.documentElement.className}`;
    if (sig === last) return;
    last = sig;
    apply(readTheme(node));
  };
  read();
  const watcher = new MutationObserver(read);
  watcher.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
  watcher.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style'] });
  return () => watcher.disconnect();
}
