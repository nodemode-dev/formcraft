import { makeText } from '../../../engine/edit/elements';
import type { TextStyle } from '../../../engine/edit/types';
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

export const buildText: TabBuild = (page, ctx) => {
  page.innerHTML =
    `<div class="fc-ea-scroll"><div class="fc-ep-section" data-en="Text styles">${t('Text styles')}</div><div class="fc-ea-grid"></div></div>`;
  const grid = page.querySelector('.fc-ea-grid') as HTMLElement;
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
