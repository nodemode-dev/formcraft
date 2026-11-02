import { hslToRgb, toHex } from './color';

export interface ColorPreset {
  id: string;
  name: string;
  color: string;
}

export interface GradientPreset {
  id: string;
  name: string;
  css: string;
}

const HUES: readonly [string, number][] = [
  ['Ember', 4],
  ['Tangerine', 24],
  ['Honey', 42],
  ['Citron', 62],
  ['Fern', 95],
  ['Jade', 140],
  ['Lagoon', 168],
  ['Glacier', 190],
  ['Cobalt', 214],
  ['Indigo', 240],
  ['Iris', 266],
  ['Orchid', 290],
  ['Fuchsia', 316],
  ['Rose', 340],
];

const BOLD_TONES: readonly string[] = ['Night', 'Deep', 'Rich', 'Strong', 'Bright', 'Light', 'Pastel', 'Frost'];
const SOFT_TONES: readonly string[] = ['Shade', 'Dusk', 'Smoke', 'Clay', 'Sand', 'Haze', 'Chalk', 'Cream'];
const LIGHTNESS: readonly number[] = [0.14, 0.26, 0.38, 0.5, 0.62, 0.74, 0.84, 0.92];
const GREYS: readonly string[] = [
  'Void', 'Ink', 'Soot', 'Coal', 'Slate', 'Ash', 'Smoke', 'Flint',
  'Pewter', 'Stone', 'Fog', 'Cloud', 'Pearl', 'Linen', 'Milk', 'Paper',
];

function hexOf(h: number, s: number, l: number): string {
  const [r, g, b] = hslToRgb(h, s, l);
  return toHex([r, g, b, 1]);
}

function buildColors(): ColorPreset[] {
  const out: ColorPreset[] = [];
  GREYS.forEach((name, i) => {
    out.push({ id: `grey-${i}`, name, color: hexOf(0, 0, i / (GREYS.length - 1)) });
  });
  for (const [name, hue] of HUES) {
    LIGHTNESS.forEach((l, i) => {
      out.push({ id: `${name.toLowerCase()}-bold-${i}`, name: `${name} ${BOLD_TONES[i]}`, color: hexOf(hue, 0.82, l) });
    });
    LIGHTNESS.forEach((l, i) => {
      out.push({ id: `${name.toLowerCase()}-soft-${i}`, name: `${name} ${SOFT_TONES[i]}`, color: hexOf(hue, 0.34, l) });
    });
  }
  return out;
}

export const COLOR_PRESETS: readonly ColorPreset[] = buildColors();

const hsl = (h: number, s: number, l: number): string => `hsl(${h},${s}%,${l}%)`;

const lin = (name: string, angle: number, ...stops: string[]): GradientPreset => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  name,
  css: `linear-gradient(${angle}deg, ${stops.join(', ')})`,
});

const rad = (name: string, shape: string, ...stops: string[]): GradientPreset => ({
  id: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
  name,
  css: `radial-gradient(${shape}, ${stops.join(', ')})`,
});

export const GRADIENT_PRESETS: readonly GradientPreset[] = [
  lin('Low Sun', 180, hsl(18, 92, 58), hsl(340, 78, 42)),
  lin('Harbour Dusk', 160, hsl(232, 60, 24), hsl(268, 52, 48), hsl(332, 70, 62)),
  lin('Mint Tide', 135, hsl(160, 70, 70), hsl(196, 70, 46)),
  lin('Ink Wash', 200, hsl(222, 30, 14), hsl(222, 20, 34)),
  lin('Peach Fizz', 120, hsl(34, 100, 78), hsl(8, 90, 66)),
  lin('Deep Reef', 180, hsl(190, 80, 36), hsl(220, 80, 14)),
  lin('Violet Hour', 45, hsl(270, 70, 30), hsl(300, 70, 56)),
  lin('Lemon Pith', 90, hsl(58, 92, 72), hsl(96, 62, 52)),
  lin('Rose Quartz', 150, hsl(350, 80, 86), hsl(310, 50, 72)),
  lin('Steel Morning', 170, hsl(210, 22, 78), hsl(214, 36, 38)),
  lin('Citrus Grove', 60, hsl(48, 100, 56), hsl(120, 56, 40)),
  lin('Midnight Oil', 190, hsl(250, 60, 10), hsl(190, 70, 26)),
  lin('Coral Bay', 100, hsl(14, 94, 62), hsl(176, 62, 52)),
  lin('Plum Smoke', 210, hsl(300, 30, 20), hsl(10, 40, 50)),
  lin('Glacier Edge', 0, hsl(200, 70, 90), hsl(214, 80, 56)),
  lin('Ruby Vein', 135, hsl(350, 80, 24), hsl(8, 88, 52)),
  lin('Sage Cloud', 160, hsl(100, 22, 84), hsl(150, 24, 52)),
  lin('Aurora Strip', 90, hsl(150, 86, 48), hsl(190, 86, 52), hsl(260, 80, 60)),
  lin('Gold Hour', 180, hsl(44, 100, 70), hsl(26, 96, 50), hsl(8, 80, 30)),
  lin('Neon Relay', 120, hsl(310, 100, 60), hsl(200, 100, 56)),
  lin('Dune Fade', 170, hsl(36, 60, 82), hsl(24, 50, 46)),
  lin('Cold Brew', 200, hsl(24, 34, 16), hsl(20, 30, 38)),
  rad('Spotlight', 'circle at 50% 40%', hsl(48, 100, 80), hsl(28, 80, 40) + ' 55%', hsl(20, 60, 10)),
  rad('Halo Blue', 'circle at 50% 50%', hsl(205, 90, 70), hsl(225, 80, 40) + ' 60%', hsl(235, 70, 14)),
  rad('Ember Core', 'circle at 50% 100%', hsl(14, 100, 62), hsl(350, 80, 34) + ' 50%', hsl(330, 50, 10)),
  rad('Mist Pool', 'ellipse at 30% 30%', hsl(180, 60, 84), hsl(200, 50, 60) + ' 60%', hsl(214, 40, 40)),
  rad('Candy Pop', 'circle at 70% 30%', hsl(330, 90, 74), hsl(270, 70, 56) + ' 70%', hsl(248, 60, 36)),
  {
    id: 'twin-bloom',
    name: 'Twin Bloom',
    css: `radial-gradient(circle at 20% 20%, ${hsl(320, 90, 64)}, transparent 55%), radial-gradient(circle at 80% 80%, ${hsl(200, 90, 56)}, transparent 55%), linear-gradient(${hsl(250, 40, 16)}, ${hsl(250, 40, 16)})`,
  },
  {
    id: 'dawn-haze',
    name: 'Dawn Haze',
    css: `radial-gradient(ellipse at 50% 120%, ${hsl(24, 100, 64)}, transparent 60%), linear-gradient(180deg, ${hsl(224, 56, 22)}, ${hsl(284, 44, 40)})`,
  },
  {
    id: 'pinstripe-plum',
    name: 'Pinstripe Plum',
    css: `repeating-linear-gradient(45deg, ${hsl(290, 40, 22)} 0px, ${hsl(290, 40, 22)} 12px, ${hsl(290, 40, 28)} 12px, ${hsl(290, 40, 28)} 24px)`,
  },
  {
    id: 'ripple-sea',
    name: 'Ripple Sea',
    css: `repeating-radial-gradient(circle at 50% 50%, ${hsl(196, 70, 36)} 0px, ${hsl(196, 70, 46)} 20px, ${hsl(196, 70, 36)} 40px)`,
  },
  {
    id: 'ticker-tape',
    name: 'Ticker Tape',
    css: `repeating-linear-gradient(90deg, ${hsl(48, 100, 52)} 0%, ${hsl(48, 100, 52)} 4%, ${hsl(0, 0, 8)} 4%, ${hsl(0, 0, 8)} 8%)`,
  },
  {
    id: 'glass-sheen',
    name: 'Glass Sheen',
    css: `linear-gradient(115deg, rgba(255,255,255,0.35) 0%, rgba(255,255,255,0) 40%), linear-gradient(180deg, ${hsl(214, 40, 30)}, ${hsl(214, 50, 14)})`,
  },
];

export function findColorPreset(id: string): ColorPreset | null {
  return COLOR_PRESETS.find((p) => p.id === id) ?? null;
}

export function findGradientPreset(id: string): GradientPreset | null {
  return GRADIENT_PRESETS.find((p) => p.id === id) ?? null;
}
