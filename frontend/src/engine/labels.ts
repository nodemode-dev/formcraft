import type { Cost, ModelPrice } from '../io/api';

const OPTION_LABELS: Record<string, string> = {
  aspectRatio: 'Aspect ratio',
  resolution: 'Resolution',
  quality: 'Quality',
  count: 'Count',
  durationSec: 'Duration',
  audio: 'Sound',
  outputFormat: 'Format',
  background: 'Background',
  seed: 'Seed',
  negativePrompt: 'Negative prompt',
  safetyTolerance: 'Safety tolerance',
  promptEnhance: 'Enhance prompt',
  style: 'Style',
  lyrics: 'Lyrics',
  instrumental: 'Instrumental',
  bpm: 'BPM',
  musicalKey: 'Key',
  voice: 'Voice',
  speed: 'Speed',
  volume: 'Volume',
  pitch: 'Pitch',
  sampleRate: 'Sample rate',
  horizontalAngle: 'Horizontal angle',
  verticalAngle: 'Vertical angle',
  zoom: 'Zoom',
  guidance: 'Guidance',
  steps: 'Steps',
  strength: 'Strength',
  textured: 'Textured',
  pbr: 'PBR materials',
  faceCount: 'Face count',
  topology: 'Topology',
  outputMeshFormat: 'Mesh format',
  splatCount: 'Splat count',
  cameraFixed: 'Fixed camera',
  loop: 'Loop',
  bitrate: 'Bitrate',
};

const PRICE_UNITS: Record<string, string> = {
  image: 'image',
  video: 'video',
  second: 'second',
  megapixel: 'megapixel',
  request: 'request',
  minute: 'minute',
  '1k-characters': '1k characters',
  world: 'world',
  mesh: 'mesh',
};

const KEY_NOTE = /^([A-Ga-g][#b]?)(?:[\s_-]*(m|min|minor|maj|major))?$/;
const RATIO = /^\d+(?:\.\d+)?:\d+(?:\.\d+)?$/;

const plain = (n: number): string => String(Number(n.toFixed(2)));
const words = (s: string): string => {
  const spaced = s.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : '';
};

export function optionLabel(key: string): string {
  return OPTION_LABELS[key] ?? (words(key) || 'Option');
}

export function unsetLabel(key: string, required = false): string {
  if (required) return 'Choose';
  if (key === 'seed') return 'Random';
  if (key === 'bpm' || key === 'musicalKey' || key === 'aspectRatio' || key === 'resolution' || key === 'durationSec') return 'Auto';
  return 'Default';
}

function ratio(value: string): string {
  const v = value.trim();
  if (v.toLowerCase() === 'auto') return 'Auto';
  if (RATIO.test(v)) return v;
  const names: Record<string, string> = { square: 'Square', square_hd: 'Square HD', wide: 'Wide', tall: 'Tall' };
  return names[v.toLowerCase()] ?? v;
}

function resolution(value: string): string {
  const v = value.trim();
  if (v.toLowerCase() === 'auto') return 'Auto';
  if (/^\d+(?:\.\d+)?k$/i.test(v)) return v.toUpperCase();
  if (/^\d+p$/i.test(v)) return v.toLowerCase();
  return v;
}

function musicKey(value: string): string {
  const v = value.trim();
  if (v.toLowerCase() === 'auto') return 'Auto';
  const hit = KEY_NOTE.exec(v);
  if (!hit) return v;
  const note = hit[1].charAt(0).toUpperCase() + hit[1].slice(1);
  const mode = (hit[2] ?? '').toLowerCase();
  if (mode === 'm' || mode === 'min' || mode === 'minor') return `${note} minor`;
  return `${note} major`;
}

function quality(value: string): string {
  const v = value.trim().toLowerCase();
  if (v === 'xhigh') return 'XHigh';
  return v ? v.charAt(0).toUpperCase() + v.slice(1) : '';
}

export function valueLabel(key: string, value: unknown): string {
  if (value === null || value === undefined || value === '') return unsetLabel(key);
  if (typeof value === 'boolean') return value ? 'On' : 'Off';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return unsetLabel(key);
    switch (key) {
      case 'durationSec':
        return `${plain(value)} s`;
      case 'speed':
      case 'volume':
        return `${value.toFixed(2)}x`;
      case 'pitch':
        return `${value > 0 ? '+' : ''}${plain(value)} st`;
      case 'sampleRate':
        return value >= 1000 ? `${plain(value / 1000)} kHz` : `${plain(value)} Hz`;
      case 'horizontalAngle':
      case 'verticalAngle':
        return `${plain(value)}°`;
      case 'faceCount':
      case 'splatCount':
        return value.toLocaleString('en-US');
      case 'zoom':
        return plain(value);
      default:
        return plain(value);
    }
  }
  const text = String(value);
  switch (key) {
    case 'aspectRatio':
      return ratio(text);
    case 'resolution':
      return resolution(text);
    case 'quality':
      return quality(text);
    case 'outputFormat':
    case 'outputMeshFormat':
      return text.toUpperCase();
    case 'musicalKey':
      return musicKey(text);
    default:
      break;
  }
  if (text.toLowerCase() === 'auto') return 'Auto';
  return /^[a-z][a-z_-]*$/.test(text) ? words(text) : text;
}

const money = (usd: number): string => `$${usd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function priceText(cost: Cost | null): string {
  if (!cost) return '';
  if (cost.usd === null || cost.usd === undefined) return 'price not published';
  if (cost.usd <= 0) return 'free';
  return `about ${money(cost.usd)}`;
}

function unitMoney(usd: number): string {
  if (usd >= 1) return money(usd);
  const fixed = usd.toFixed(4);
  const trimmed = fixed.replace(/0{1,2}$/, '');
  return `$${trimmed}`;
}

export function priceSummary(price: ModelPrice): string {
  const prices = [price.usd, ...(price.by ?? []).map((r) => r.usd)].filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
  if (!prices.length) return 'price not published';
  const adds = price.add ?? [];
  const flat = adds.filter((a) => !a.when || Object.keys(a.when).length === 0).reduce((sum, a) => sum + a.usd, 0);
  const lo = Math.min(...prices) + flat;
  const hi = Math.max(...prices) + flat;
  const varies = lo !== hi || adds.some((a) => a.when && Object.keys(a.when).length > 0);
  const unit = PRICE_UNITS[price.unit] ?? price.unit;
  return `${varies ? 'from ' : ''}${unitMoney(lo)} per ${unit}`;
}
