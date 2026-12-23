import type { ClipSource } from '../../../engine/scene/types';
import type { ClipMeta, MetaMedia } from '../../../io/api-media-meta';
import type { KitCategory, KitItem } from '../contract';

export type SectionId = 'pack' | 'characters' | 'meshes' | 'objects' | 'sets' | 'creatures' | 'animations' | 'skybox';
export type TabId = 'all' | SectionId;
export type CardKind = 'model' | 'shape' | 'water' | 'light' | 'sky' | 'clip' | 'figure' | 'mesh';

export interface TabDef {
  id: TabId;
  label: string;
  icon: string;
}

export interface PresetCard {
  key: string;
  section: SectionId;
  kind: CardKind;
  name: string;
  description: string;
  glyph: string;
  kit: KitItem | null;
  source: ClipSource | null;
  uploaded: boolean;
  haystack: string;
  picture?: string;
}

export const TABS: readonly TabDef[] = [
  { id: 'all', label: 'All', icon: 'viewGrid' },
  { id: 'pack', label: 'Starter pack', icon: 'download' },
  { id: 'characters', label: 'Characters', icon: 'spFigure' },
  { id: 'meshes', label: 'Base meshes', icon: 'eye' },
  { id: 'objects', label: 'Objects', icon: 'cube' },
  { id: 'sets', label: 'Sets', icon: 'scene' },
  { id: 'creatures', label: 'Creatures', icon: 'spPaw' },
  { id: 'animations', label: 'Animations', icon: 'play' },
  { id: 'skybox', label: 'Skybox', icon: 'sun' },
];

export const SECTIONS: readonly TabDef[] = TABS.filter((tab) => tab.id !== 'all');
export const ALL_LIMIT = 4;

const SECTION_OF: Partial<Record<KitCategory, SectionId>> = {
  characters: 'characters',
  creatures: 'creatures',
  objects: 'objects',
  shapes: 'objects',
  sets: 'sets',
  animations: 'animations',
  skybox: 'skybox',
};

const GLYPH: Record<SectionId, string> = {
  pack: 'download',
  characters: 'spFigure',
  meshes: 'spFigure',
  objects: 'cube',
  sets: 'scene',
  creatures: 'spPaw',
  animations: 'play',
  skybox: 'sun',
};

const WATER = { name: 'Water', description: 'A wide rippling water surface with a soft blue tint, for lakes, pools and seas.' };
const LIGHT = { name: 'Point light', description: 'A glowing light that shines in every direction, for lamps, candles and sparks.' };

function make(key: string, section: SectionId, kind: CardKind, name: string, description: string, glyph: string, kit: KitItem | null, source: ClipSource | null, uploaded: boolean): PresetCard {
  return { key, section, kind, name, description, glyph, kit, source, uploaded, haystack: `${name} ${description}`.toLowerCase() };
}

function fromKit(item: KitItem, section: SectionId): PresetCard {
  const kind: CardKind = item.category === 'shapes' ? 'shape' : item.category === 'skybox' ? 'sky' : item.category === 'animations' ? 'clip' : 'model';
  const glyph = kind === 'shape' ? 'cube' : GLYPH[section];
  return make(item.id, section, kind, item.name, item.description, glyph, item, kind === 'clip' ? { kit: item.id } : null, false);
}

export function packCard(item: { id: string; kind: string; name: string; description: string }, kit: KitItem | null, section: SectionId): PresetCard {
  const kind: CardKind = item.kind === 'sky' ? 'sky' : 'model';
  const glyph = item.kind === 'sky' ? 'sun' : item.kind === 'set' ? 'scene' : 'spFigure';
  const key = section === 'pack' ? `pack:${item.id}` : `pack:${item.id}#kit`;
  const card = make(key, section, kind, item.name, item.description, glyph, kit, null, true);
  card.haystack = `${item.name} ${item.description} starter pack`.toLowerCase();
  return card;
}

const FIGURE = 'figure:';

export const figureCard = (base: { id: string; name: string; description: string }): PresetCard => ({
  ...make(`${FIGURE}${base.id}`, 'characters', 'figure', base.name, base.description, 'spFigure', null, null, false),
  picture: `/characters/${encodeURIComponent(base.id)}.webp`,
});

export const figureBase = (card: PresetCard): string => card.key.slice(FIGURE.length);

const MESH = 'mesh:';

export function meshCard(mesh: { id: string; name: string; category: string }, description: string, picture: string): PresetCard {
  return { ...make(`${MESH}${mesh.id}`, 'meshes', 'mesh', mesh.name, description, 'spFigure', null, null, true), haystack: `${mesh.name} ${mesh.category} base mesh`.toLowerCase(), picture };
}

export const meshId = (card: PresetCard): string => card.key.slice(MESH.length);

export function kitCards(items: readonly KitItem[]): PresetCard[] {
  const bySection = new Map<SectionId, PresetCard[]>(SECTIONS.map((s) => [s.id as SectionId, []]));
  const shapes: PresetCard[] = [];
  for (const item of items) {
    const section = SECTION_OF[item.category];
    if (!section) continue;
    const card = fromKit(item, section);
    if (card.kind === 'shape') shapes.push(card);
    else bySection.get(section)?.push(card);
  }
  const extras = [
    make('extra.water', 'objects', 'water', WATER.name, WATER.description, 'spWaves', null, null, false),
    make('extra.light', 'objects', 'light', LIGHT.name, LIGHT.description, 'spBulb', null, null, false),
  ];
  bySection.get('objects')?.unshift(...shapes, ...extras);
  const out: PresetCard[] = [];
  for (const s of SECTIONS) out.push(...(bySection.get(s.id as SectionId) ?? []));
  return out;
}

function seconds(c: ClipMeta): string {
  return c.seconds > 0 ? ` · ${Number(c.seconds.toFixed(1))} s` : '';
}

export function uploadedCards(list: readonly MetaMedia[]): PresetCard[] {
  const out: PresetCard[] = [];
  for (const media of list) {
    const clips = Array.isArray(media.meta?.clips) ? (media.meta.clips as ClipMeta[]) : [];
    clips.forEach((clip, index) => {
      if (!clip || typeof clip.name !== 'string' || !clip.name) return;
      out.push(make(`up:${media.id}:${index}`, 'animations', 'clip', clip.name, `${media.name}${seconds(clip)}`, 'play', null, { $media: media.id, clip: index }, true));
    });
  }
  return out;
}

export function matches(card: PresetCard, query: string): boolean {
  return query === '' || card.haystack.includes(query);
}
