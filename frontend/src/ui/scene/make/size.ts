export const DEFAULT_OBJECT_SIZE = 1;
export const DEFAULT_HEIGHT = 1.75;
export const MIN_SIZE = 0.02;
export const MAX_SIZE = 200;

type Row = readonly [string, number];

const OBJECTS: readonly Row[] = [
  ['skyscraper', 150], ['airplane', 35], ['aeroplane', 35], ['jet', 20], ['helicopter', 12], ['bus', 11], ['train', 20], ['locomotive', 20], ['boat', 6], ['ship', 40], ['yacht', 12],
  ['truck', 6.5], ['van', 5], ['limousine', 6], ['car', 4.5], ['sedan', 4.6], ['taxi', 4.5], ['jeep', 4], ['tractor', 4], ['tank', 7], ['motorcycle', 2.1], ['motorbike', 2.1],
  ['scooter', 1.8], ['bicycle', 1.7], ['bike', 1.7], ['canoe', 4], ['kayak', 3], ['rocket', 20], ['spaceship', 25], ['castle', 40], ['cathedral', 60], ['church', 25], ['temple', 20],
  ['house', 9], ['cabin', 6], ['cottage', 7], ['hut', 4], ['shed', 3], ['barn', 14], ['lighthouse', 20], ['windmill', 15], ['tower', 25], ['bridge', 30], ['tent', 3], ['gazebo', 3.5],
  ['tree', 6], ['pine', 8], ['oak', 9], ['palm', 7], ['bush', 1.2], ['shrub', 1.1], ['hedge', 1.6], ['flower', 0.4], ['cactus', 1.2], ['mushroom', 0.2], ['boulder', 1.6], ['rock', 0.8], ['stone', 0.4],
  ['dragon', 7], ['dinosaur', 8], ['elephant', 5.5], ['giraffe', 4.5], ['whale', 14], ['shark', 4], ['horse', 2.4], ['cow', 2.4], ['bull', 2.5], ['camel', 3], ['bear', 2], ['lion', 2.2], ['tiger', 2.4],
  ['wolf', 1.4], ['deer', 1.9], ['pig', 1.5], ['sheep', 1.3], ['goat', 1.2], ['dog', 0.9], ['cat', 0.5], ['rabbit', 0.4], ['fox', 0.9], ['monkey', 0.8], ['owl', 0.4], ['eagle', 0.8], ['duck', 0.4], ['chicken', 0.45], ['bird', 0.3],
  ['frog', 0.12], ['fish', 0.35], ['snake', 1.5], ['turtle', 0.4], ['butterfly', 0.08], ['bee', 0.02], ['spider', 0.05],
  ['statue', 2.2], ['monument', 6], ['fountain', 3], ['totem', 3.5], ['gravestone', 0.9], ['tombstone', 0.9], ['obelisk', 6], ['pillar', 3], ['column', 3.5], ['arch', 4], ['gate', 3], ['fence', 2], ['wall', 3],
  ['door', 2.1], ['window', 1.2], ['stairs', 3], ['staircase', 3.5], ['ladder', 2.5], ['elevator', 2.4], ['mirror', 1.5], ['painting', 0.8], ['picture frame', 0.5], ['frame', 0.5], ['rug', 2.2], ['carpet', 2.5], ['curtain', 2.4],
  ['sofa', 2], ['couch', 2], ['loveseat', 1.5], ['armchair', 0.9], ['recliner', 1], ['throne', 1.8], ['bench', 1.6], ['stool', 0.55], ['chair', 0.9], ['bed', 2.1], ['crib', 1.3], ['hammock', 2.5],
  ['dining table', 1.8], ['coffee table', 1.1], ['desk', 1.5], ['table', 1.5], ['nightstand', 0.55], ['wardrobe', 2], ['bookshelf', 1.9], ['bookcase', 1.9], ['shelf', 1.5], ['cabinet', 1.4], ['dresser', 1.2],
  ['drawer', 0.5], ['counter', 2.4], ['bar', 2.5], ['workbench', 1.8], ['chest', 0.9], ['trunk', 0.9], ['crate', 0.6], ['box', 0.5], ['barrel', 0.9], ['bucket', 0.35], ['basket', 0.45], ['sack', 0.7], ['suitcase', 0.7],
  ['backpack', 0.5], ['bag', 0.4], ['handbag', 0.3], ['purse', 0.25], ['wheelbarrow', 1.5], ['cart', 2], ['wagon', 2.5], ['stroller', 1, ], ['wheelchair', 1],
  ['fridge', 1.8], ['refrigerator', 1.8], ['oven', 0.9], ['stove', 0.9], ['microwave', 0.5], ['dishwasher', 0.85], ['washing machine', 0.85], ['toaster', 0.3], ['kettle', 0.25], ['blender', 0.4], ['coffee machine', 0.4],
  ['sink', 0.7], ['bathtub', 1.7], ['toilet', 0.75], ['shower', 2.1], ['television', 1.1], ['tv', 1.1], ['monitor', 0.6], ['computer', 0.5], ['laptop', 0.35], ['keyboard', 0.45], ['mouse', 0.11], ['printer', 0.45],
  ['speaker', 0.35], ['radio', 0.3], ['piano', 1.5], ['grand piano', 2.2], ['drum', 0.5], ['guitar', 1], ['violin', 0.6], ['cello', 1.2], ['trumpet', 0.5], ['saxophone', 0.8], ['harp', 1.7], ['microphone', 0.2],
  ['lamp', 1.5], ['floor lamp', 1.6], ['table lamp', 0.5], ['lantern', 0.35], ['chandelier', 1], ['candle', 0.2], ['torch', 0.6], ['campfire', 1], ['fireplace', 1.2], ['clock', 0.4], ['grandfather clock', 2], ['vase', 0.35], ['pot', 0.3], ['planter', 0.4],
  ['bottle', 0.28], ['wine bottle', 0.3], ['glass', 0.12], ['cup', 0.09], ['mug', 0.1], ['teapot', 0.25], ['bowl', 0.18], ['plate', 0.26], ['pan', 0.35], ['knife', 0.25], ['fork', 0.2], ['spoon', 0.18], ['cake', 0.25], ['pizza', 0.35], ['bread', 0.3], ['apple', 0.08], ['orange', 0.08], ['banana', 0.2], ['pumpkin', 0.35], ['watermelon', 0.3],
  ['book', 0.25], ['notebook', 0.25], ['newspaper', 0.4], ['scroll', 0.4], ['map', 0.6], ['envelope', 0.2], ['phone', 0.15], ['smartphone', 0.15], ['camera', 0.15], ['tripod', 1.5], ['binoculars', 0.18], ['telescope', 1.2], ['globe', 0.4], ['trophy', 0.35], ['medal', 0.07], ['crown', 0.2], ['key', 0.07], ['coin', 0.03], ['ring', 0.02], ['watch', 0.05],
  ['sword', 1], ['longsword', 1.2], ['dagger', 0.35], ['axe', 0.9], ['hammer', 0.45], ['mace', 0.8], ['spear', 2], ['staff', 1.8], ['wand', 0.35], ['bow', 1.4], ['arrow', 0.8], ['shield', 0.9], ['helmet', 0.3], ['armor', 1.7], ['armour', 1.7], ['pistol', 0.22], ['revolver', 0.25], ['rifle', 1.1], ['shotgun', 1.1], ['cannon', 2.2], ['grenade', 0.12],
  ['umbrella', 0.9], ['hat', 0.3], ['shoe', 0.3], ['boot', 0.3], ['sneaker', 0.3], ['glove', 0.25], ['scarf', 1.5], ['jacket', 0.7], ['coat', 1], ['dress', 1.2], ['mannequin', 1.8],
  ['robot', 1.8], ['droid', 1.4], ['drone', 0.4], ['satellite', 3], ['antenna', 3], ['server', 2], ['generator', 1.2], ['crane', 20], ['excavator', 8], ['forklift', 3], ['container', 6], ['pallet', 1.2], ['traffic light', 3.5], ['street lamp', 5], ['lamp post', 5], ['signpost', 2.4], ['mailbox', 1], ['hydrant', 0.8], ['bin', 0.9], ['trash can', 0.8], ['dumpster', 2],
  ['toy', 0.25], ['teddy bear', 0.4], ['doll', 0.35], ['ball', 0.22], ['football', 0.22], ['basketball', 0.24], ['skateboard', 0.8], ['surfboard', 2.1], ['snowboard', 1.5], ['ski', 1.7], ['dumbbell', 0.4], ['kite', 1],
];

const SORTED: readonly Row[] = [...OBJECTS].sort((a, b) => b[0].length - a[0].length);

const SCALE_WORDS: ReadonlyArray<readonly [RegExp, number]> = [
  [/\b(tiny|miniature|mini|little|small|toy)\b/, 0.5],
  [/\b(huge|giant|enormous|massive|colossal)\b/, 2.2],
  [/\b(large|big|tall)\b/, 1.4],
];

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function spoken(text: string): { value: number; unit: string } | null {
  const hit = /(\d+(?:[.,]\d+)?)\s*(m|meters?|metres?|cm|centimeters?|centimetres?|mm|ft|feet|foot|in|inch|inches)\b/.exec(text);
  if (!hit) return null;
  const value = Number(hit[1].replace(',', '.'));
  return Number.isFinite(value) && value > 0 ? { value, unit: hit[2] } : null;
}

function metres(v: { value: number; unit: string }): number {
  const u = v.unit;
  if (u.startsWith('cm') || u.startsWith('centi')) return v.value / 100;
  if (u === 'mm') return v.value / 1000;
  if (u === 'ft' || u === 'feet' || u === 'foot') return v.value * 0.3048;
  if (u === 'in' || u.startsWith('inch')) return v.value * 0.0254;
  return v.value;
}

const clampSize = (n: number): number => Math.min(MAX_SIZE, Math.max(MIN_SIZE, n));

export interface SizeGuess {
  metres: number;
  basis: 'stated' | 'known' | 'default';
  word: string | null;
}

export function estimateSize(text: string): SizeGuess {
  const low = ` ${text.toLowerCase().replace(/[^a-z0-9., ]+/g, ' ')} `;
  const stated = spoken(low);
  if (stated) return { metres: clampSize(metres(stated)), basis: 'stated', word: null };
  for (const [word, size] of SORTED) {
    if (!new RegExp(`\\b${escape(word)}s?\\b`).test(low)) continue;
    let factor = 1;
    for (const [re, f] of SCALE_WORDS) {
      if (re.test(low)) {
        factor = f;
        break;
      }
    }
    return { metres: clampSize(size * factor), basis: 'known', word };
  }
  return { metres: DEFAULT_OBJECT_SIZE, basis: 'default', word: null };
}

const HEIGHTS: ReadonlyArray<readonly [RegExp, number]> = [
  [/\b(toddler|baby)\b/, 0.85],
  [/\b(child|kid|boy|girl|little)\b/, 1.2],
  [/\b(teen|teenager)\b/, 1.62],
  [/\b(dwarf|gnome|goblin|hobbit|halfling|imp)\b/, 1.2],
  [/\b(giant|ogre|troll|titan)\b/, 3.2],
  [/\b(robot|android|mech)\b/, 1.9],
  [/\b(basketball player|tall)\b/, 1.98],
  [/\b(short)\b/, 1.55],
];

export function estimateHeight(text: string): SizeGuess {
  const low = ` ${text.toLowerCase().replace(/[^a-z0-9., ]+/g, ' ')} `;
  const stated = spoken(low);
  if (stated) {
    const m = metres(stated);
    if (m >= 0.3 && m <= 40) return { metres: m, basis: 'stated', word: null };
  }
  for (const [re, h] of HEIGHTS) {
    const hit = re.exec(low);
    if (hit) return { metres: h, basis: 'known', word: hit[1] };
  }
  return { metres: DEFAULT_HEIGHT, basis: 'default', word: null };
}
