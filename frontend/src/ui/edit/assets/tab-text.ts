import { makeText } from '../../../engine/edit/elements';
import { TICKS_PER_SECOND, type TextStyle } from '../../../engine/edit/types';
import { el } from '../../dom';
import { t } from '../../i18n';
import type { TabBuild } from './util';

interface Preset {
  id: string;
  name: string;
  content: string;
  style: Partial<TextStyle>;
}

const PRESETS: readonly Preset[] = [
  { id: 'plain', name: 'Plain title', content: 'Your title', style: { fontSize: 7, fontWeight: 600 } },
  { id: 'headline', name: 'Big headline', content: 'HEADLINE', style: { fontSize: 11, fontWeight: 900, letterSpacing: 2 } },
  { id: 'lower', name: 'Lower line', content: 'Name, role', style: { fontSize: 4, fontWeight: 500, align: 'left', plate: true, plateColor: '#000000cc', plateRadius: 6 } },
  { id: 'caption', name: 'Caption bar', content: 'A short caption', style: { fontSize: 4.5, fontWeight: 600, plate: true, plateColor: '#000000b3', plateRadius: 4 } },
  { id: 'outline', name: 'Outlined', content: 'Outlined', style: { fontSize: 9, fontWeight: 800, color: '#ffffff', strokeWidth: 6, strokeColor: '#111111' } },
  { id: 'shadow', name: 'Soft shadow', content: 'Soft shadow', style: { fontSize: 7, fontWeight: 700, shadow: true } },
  { id: 'warm', name: 'Warm label', content: 'Warm label', style: { fontSize: 5, fontWeight: 700, color: '#2b1a05', plate: true, plateColor: '#ffc766', plateRadius: 12 } },
  { id: 'mono', name: 'Typewriter', content: 'typed note', style: { fontFamily: 'JetBrains Mono', fontSize: 5, fontWeight: 500, letterSpacing: 1, color: '#9cf0b4' } },
];

interface Template {
  id: string;
  name: string;
  content: string;
  style: Partial<TextStyle>;
  x: number;
  y: number;
  fade: number;
  atEnd?: boolean;
}

const TEMPLATES: readonly Template[] = [
  { id: 'lower-third', name: 'Lower third', content: 'Your Name\nTitle or role', style: { fontSize: 4, fontWeight: 600, align: 'left', plate: true, plateColor: '#000000b3', plateRadius: 6 }, x: -0.28, y: 0.32, fade: 0.3 },
  { id: 'centred-title', name: 'Centred title', content: 'Your title', style: { fontSize: 10, fontWeight: 800, shadow: true }, x: 0, y: 0, fade: 0.5 },
  { id: 'end-card', name: 'End card', content: 'Thanks for watching\nSee you next time', style: { fontSize: 6, fontWeight: 700, lineHeight: 1.3, shadow: true }, x: 0, y: 0, fade: 0.5, atEnd: true },
];

const CARD_SECONDS = 5;

export const buildText: TabBuild = (page, ctx) => {
  page.innerHTML =
    `<div class="fc-ea-scroll"><div class="fc-ep-section" data-en="Title templates">${t('Title templates')}</div><div class="fc-ea-grid" data-grid="templates"></div><div class="fc-ep-section" data-en="Text styles">${t('Text styles')}</div><div class="fc-ea-grid" data-grid="styles"></div></div>`;
  const grid = page.querySelector('[data-grid="styles"]') as HTMLElement;
  const tgrid = page.querySelector('[data-grid="templates"]') as HTMLElement;
  for (const p of TEMPLATES) {
    const tile = el<HTMLButtonElement>(
      `<button class="fc-ea-tile" type="button" data-id="${p.id}" title="${p.atEnd ? t('Add at the end of the edit') : t('Add at the playhead')}"><span class="fc-ea-tile-art fc-ea-tpl" data-tpl="${p.id}"><span class="fc-ea-textart"></span></span><span class="fc-ea-tile-name"></span></button>`,
    );
    const sample = tile.querySelector('.fc-ea-textart') as HTMLElement;
    sample.textContent = p.content.split('\n')[0];
    sample.style.fontWeight = String(p.style.fontWeight ?? 600);
    if (p.style.plate) {
      sample.style.background = p.style.plateColor ?? '#000';
      sample.style.borderRadius = '4px';
    }
    (tile.querySelector('.fc-ea-tile-name') as HTMLElement).textContent = t(p.name);
    tgrid.appendChild(tile);
  }
  tgrid.addEventListener('click', (e) => {
    const tile = (e.target as Element).closest<HTMLElement>('.fc-ea-tile');
    const p = TEMPLATES.find((x) => x.id === tile?.dataset.id);
    if (!p) return;
    const { store, transport } = ctx;
    const len = CARD_SECONDS * TICKS_PER_SECOND;
    const clip = makeText(p.content, len);
    const fade = Math.round(p.fade * TICKS_PER_SECOND);
    clip.name = t(p.name);
    clip.text = { ...clip.text, ...p.style };
    clip.transform = { ...clip.transform, x: Math.round(p.x * store.doc.canvas.width), y: Math.round(p.y * store.doc.canvas.height) };
    clip.fadeIn = fade;
    clip.fadeOut = fade;
    const at = p.atEnd && store.duration() > 0 ? Math.max(0, store.duration() - len) : transport.playhead;
    const id = store.addElement(clip, at, 'first-available');
    store.select([id]);
  });
  for (const p of PRESETS) {
    const tile = el<HTMLButtonElement>(
      `<button class="fc-ea-tile" type="button" data-id="${p.id}" title="${t('Add at the playhead')}"><span class="fc-ea-tile-art"><span class="fc-ea-textart"></span></span><span class="fc-ea-tile-name"></span></button>`,
    );
    const sample = tile.querySelector('.fc-ea-textart') as HTMLElement;
    sample.textContent = p.content;
    sample.style.fontFamily = `"${p.style.fontFamily ?? 'Inter'}", sans-serif`;
    sample.style.fontWeight = String(p.style.fontWeight ?? 600);
    sample.style.color = p.style.color ?? '#ffffff';
    if (p.style.plate) {
      sample.style.background = p.style.plateColor ?? '#000';
      sample.style.borderRadius = '4px';
    }
    if (p.style.shadow) sample.style.textShadow = '0 2px 4px rgba(0,0,0,0.8)';
    if (p.style.strokeWidth) sample.style.webkitTextStroke = `1px ${p.style.strokeColor ?? '#000'}`;
    (tile.querySelector('.fc-ea-tile-name') as HTMLElement).textContent = t(p.name);
    grid.appendChild(tile);
  }
  grid.addEventListener('click', (e) => {
    const tile = (e.target as Element).closest<HTMLElement>('.fc-ea-tile');
    const p = PRESETS.find((x) => x.id === tile?.dataset.id);
    if (!p) return;
    const clip = makeText(p.content);
    clip.text = { ...clip.text, ...p.style };
    const id = ctx.store.addElement(clip, ctx.transport.playhead, 'first-available');
    ctx.store.select([id]);
  });
};
