import { FORM3D_GAME, FORM3D_MHR, FORM3D_MPFB2 } from '../rig/names';

export type Side = 'Left' | 'Right';

export interface Part {
  part: string;
  side: Side | null;
}

const FINGERS: Record<string, string> = { thumb: 'Thumb', index: 'Index', middle: 'Middle', ring: 'Ring', pinky: 'Pinky', pinkie: 'Pinky', little: 'Pinky' };
const SEGMENTS: Record<string, number> = { proximal: 1, intermediate: 2, distal: 3, metacarpal: 0 };
const SKIP = /twist|roll|pole|target|helper|slot|socket|attach|corrective|ctrl|control|physics|nub|cloth|skirt|cape|cloak|helmet|weapon|tongue|teeth|breast|hair|tail/;
const SKIP_TOKENS: ReadonlySet<string> = new Set(['end', 'tip', 'ik', 'ear', 'eye', 'eyes', 'jaw', 'hat', 'prop', 'root', 'armature', 'scene', 'bind', 'offset', 'dyn', 'bust', 'handslot', 'rig']);

function tokens(raw: string): string[] {
  const tail = raw.slice(Math.max(raw.lastIndexOf(':'), raw.lastIndexOf('|')) + 1);
  const spaced = tail
    .replace(/mixamorig/gi, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .replace(/(\d)([A-Za-z])/g, '$1 $2')
    .replace(/[^A-Za-z0-9]+/g, ' ')
    .trim()
    .toLowerCase();
  return spaced ? spaced.split(' ') : [];
}

function sideOf(tok: string[], whole: string): Side | null {
  if (tok.includes('left') || tok[0] === 'l' || tok[tok.length - 1] === 'l' || tok.includes('l')) return 'Left';
  if (tok.includes('right') || tok[0] === 'r' || tok[tok.length - 1] === 'r' || tok.includes('r')) return 'Right';
  if (/^(left|l_|l\.)/i.test(whole)) return 'Left';
  if (/^(right|r_|r\.)/i.test(whole)) return 'Right';
  return null;
}

export function classify(name: string): Part | null {
  const all = tokens(name);
  const last = all[all.length - 1] ?? '';
  const glued = /^(.*?(?:arm|leg|foot|hand|toes?|shoulder|clavicle|wrist|thigh|calf|shin|\d))([lr])$/.exec(last);
  if (glued && !all.includes('left') && !all.includes('right')) all.splice(all.length - 1, 1, glued[1], glued[2]);
  const joined = all.join('');
  if (SKIP.test(joined) || all.some((x) => SKIP_TOKENS.has(x))) return null;
  const tok = all.filter((t) => t !== 'bip01' && t !== 'cc' && t !== 'base' && t !== 'def' && t !== 'org' && t !== 'j' && t !== 'bip');
  const has = (w: string): boolean => tok.includes(w) || joined.includes(w);
  const side = sideOf(tok, name.replace(/^.*[:|]/, ''));
  const num = [...tok].reverse().find((t) => /^\d+$/.test(t));
  const nth = num !== undefined ? Number(num) : null;

  const finger = Object.keys(FINGERS).find((f) => has(f));
  if (finger && side) {
    let seg = nth;
    const named = Object.keys(SEGMENTS).find((s) => has(s));
    if (named) seg = SEGMENTS[named];
    if (seg === null || seg === undefined) seg = 1;
    if (seg < 1 || seg > 2) return null;
    return { part: `Hand${FINGERS[finger]}${seg}`, side };
  }
  if (has('hips') || has('pelvis') || /^hip$/.test(joined) || tok.join('') === 'hip') return { part: 'Hips', side: null };
  if (has('upperchest')) return { part: 'spine:chest:9', side: null };
  if (has('chest') || has('torso') || has('abdomen') || has('spine')) {
    const level = nth ?? 0;
    const label = has('chest') ? 'chest' : 'spine';
    return { part: `spine:${label}:${level}`, side: null };
  }
  if (has('neck') && !has('headtop')) return { part: 'Neck', side: null };
  if (has('head') && !has('top')) return { part: 'Head', side: null };
  if (!side) return null;
  if (has('forearm') || has('lowerarm') || (has('lower') && has('arm')) || has('elbow')) return { part: 'ForeArm', side };
  if (has('upperarm') || (has('upper') && has('arm')) || has('uparm') || has('arm')) return { part: 'Arm', side };
  if (has('shoulder') || has('clavicle') || has('collar')) return { part: 'Shoulder', side };
  if (has('hand')) return { part: 'Hand', side };
  if (has('wrist')) return { part: 'Hand~', side };
  if (has('thigh') || has('upperleg') || (has('upper') && has('leg')) || has('upleg') || has('femur')) return { part: 'UpLeg', side };
  if (has('calf') || has('shin') || has('lowerleg') || (has('lower') && has('leg')) || has('knee') || has('leg')) return { part: 'Leg', side };
  if (has('toe') || has('toes') || has('toebase') || has('ball')) return { part: 'ToeBase', side };
  if (has('foot') || has('ankle')) return { part: 'Foot', side };
  return null;
}

export interface RigTable {
  id: string;
  label: string;
  overrides: Readonly<Record<string, string>>;
  hide: readonly RegExp[];
}

export const TABLES: Readonly<Record<string, RigTable>> = {
  generic: { id: 'generic', label: 'Detected from bone names', overrides: {}, hide: [] },
  kaykit: {
    id: 'kaykit',
    label: 'Lowercase bones with .l and .r sides, slot bones for held items',
    overrides: {},
    hide: [/^2H_/, /Offhand$/, /^(Badge|Round|Spike)_Shield$/, /Round_Shield$/, /^Mug$/, /^Spellbook/, /Crossbow/, /^Throwable$/],
  },
  'kaykit-medium': {
    id: 'kaykit-medium',
    label: 'Lowercase bones with .l and .r sides, no neck or fingers, slot and IK helpers skipped',
    overrides: {},
    hide: [/^2H_/, /Offhand$/, /^(Badge|Round|Spike)_Shield$/, /Round_Shield$/, /^Mug$/, /^Spellbook/, /Crossbow/, /^Throwable$/],
  },
  'mixamo-prefixed': { id: 'mixamo-prefixed', label: 'Prefixed Left and Right bones with four-joint fingers', overrides: {}, hide: [] },
  'form3d-game': { id: 'form3d-game', label: 'Form 3D game skeleton', overrides: FORM3D_GAME, hide: [] },
  'form3d-mhr': { id: 'form3d-mhr', label: 'Form 3D MHR skeleton', overrides: FORM3D_MHR, hide: [] },
  'form3d-mpfb2': { id: 'form3d-mpfb2', label: 'Form 3D MPFB2 skeleton', overrides: FORM3D_MPFB2, hide: [] },
};

const EXACT = ['form3d-game', 'form3d-mhr', 'form3d-mpfb2'] as const;
const NEEDED = ['Hips', 'Spine', 'Head', 'LeftArm', 'RightArm', 'LeftForeArm', 'RightForeArm', 'LeftHand', 'RightHand', 'LeftUpLeg', 'RightUpLeg', 'LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot'];

export function detectRig(names: Iterable<string>): RigTable | null {
  const have = new Set(names);
  const id = EXACT.find((key) => NEEDED.every((kit) => have.has(TABLES[key].overrides[kit])));
  return id ? TABLES[id] : null;
}

export const tableFor = (id: string | null): RigTable => (id ? TABLES[id] : undefined) ?? TABLES.generic;
