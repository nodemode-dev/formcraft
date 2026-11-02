import { newId } from '../scene/ids';
import { secondsToTicks } from './time';
import {
  type AnimMap,
  type EditElement,
  type EffectElement,
  type ElementBase,
  type ElementKind,
  type GraphicElement,
  type GraphicShape,
  type GraphicStyle,
  type Mask,
  type MaskKind,
  type StickerElement,
  type TextElement,
  type TextStyle,
  type Tick,
  type Transform2D,
} from './types';

export const DEFAULT_CLIP_SECONDS = 5;

export const DEFAULT_CLIP_TICKS: Tick = secondsToTicks(DEFAULT_CLIP_SECONDS);

export const MASKABLE: readonly ElementKind[] = ['video', 'image', 'graphic'];

export const defaultTransform = (): Transform2D => ({ x: 0, y: 0, scale: 1, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 });

export const defaultText = (content = 'Text'): TextStyle => ({
  content,
  fontFamily: 'Inter',
  fontSize: 5,
  fontWeight: 600,
  italic: false,
  underline: false,
  strike: false,
  color: '#ffffff',
  align: 'center',
  letterSpacing: 0,
  lineHeight: 1.2,
  plate: false,
  plateColor: '#000000',
  plateRadius: 0,
  strokeWidth: 0,
  strokeColor: '#000000',
  shadow: false,
});

export const defaultGraphic = (shape: GraphicShape = 'rectangle'): GraphicStyle => ({
  shape,
  fill: '#ffffff',
  stroke: 0,
  strokeColor: '#000000',
  lastStroke: 2,
  sides: 5,
  points: 5,
  depth: 50,
  radius: 0,
});

export function baseElement(kind: ElementKind, name: string, duration: Tick = DEFAULT_CLIP_TICKS): ElementBase {
  return {
    id: newId(),
    kind,
    name,
    start: 0,
    duration,
    hidden: false,
    muted: false,
    transform: defaultTransform(),
    blend: 'normal',
    anim: {},
    effects: [],
    mask: null,
  };
}

export function makeText(content = 'Text', duration: Tick = DEFAULT_CLIP_TICKS): TextElement {
  return { ...baseElement('text', content, duration), kind: 'text', text: defaultText(content) };
}

export function makeGraphic(shape: GraphicShape = 'rectangle', duration: Tick = DEFAULT_CLIP_TICKS): GraphicElement {
  return { ...baseElement('graphic', shape, duration), kind: 'graphic', graphic: defaultGraphic(shape), width: 512, height: 512 };
}

export function makeSticker(key: string, name = key, duration: Tick = DEFAULT_CLIP_TICKS): StickerElement {
  return { ...baseElement('sticker', name, duration), kind: 'sticker', sticker: key, width: 512, height: 512 };
}

export function makeEffectClip(name = 'Effect', duration: Tick = DEFAULT_CLIP_TICKS): EffectElement {
  return { ...baseElement('effect', name, duration), kind: 'effect' };
}

export function defaultMask(kind: MaskKind): Mask {
  const mask: Mask = {
    kind,
    x: 0,
    y: 0,
    width: 60,
    height: 60,
    rotation: 0,
    scale: 100,
    feather: 0,
    invert: false,
    stroke: 0,
    strokeColor: '#ffffff',
    strokeAlign: 'center',
  };
  if (kind === 'star') mask.innerRatio = 0.45;
  if (kind === 'text') {
    mask.text = 'Mask';
    mask.fontFamily = 'Inter';
    mask.fontSize = 100;
  }
  if (kind === 'pen') {
    mask.points = [];
    mask.closed = false;
  }
  return mask;
}

export function cloneElement(el: EditElement): EditElement {
  const ids = new Map(el.effects.map((e) => [e.id, newId()]));
  const anim: AnimMap = {};
  for (const [prop, curve] of Object.entries(el.anim)) {
    let name = prop;
    for (const [from, to] of ids) {
      if (prop.startsWith(`fx.${from}.`)) {
        name = `fx.${to}.${prop.slice(4 + from.length)}`;
        break;
      }
    }
    anim[name] = curve;
  }
  return {
    ...el,
    id: newId(),
    effects: el.effects.map((e) => ({ ...e, id: ids.get(e.id) ?? e.id })),
    anim,
  };
}

export const EFFECT_DEFAULTS: Record<string, Record<string, number>> = {
  blur: { intensity: 15 },
};

export const effectDefaults = (type: string): Record<string, number> => ({ ...(EFFECT_DEFAULTS[type] ?? {}) });
