import '../../../styles/scene-motion.css';
import type { SceneObject } from '../../../engine/scene/types';
import { makeMotion, readMotions, type Motion } from '../../../io/api-bodies';
import { el, escapeHtml, patchList, q, setClass, setHidden, setHtml, setText } from '../../dom';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { wantedCharacter } from '../figure/bake';
import { BodyPackRow } from '../figure/pack-row';
import { figureStore } from '../figure/state';
import { addClip } from '../timeline';

const ORDER = ['idle', 'stand', 'walk', 'run', 'turn', 'sit', 'talk', 'gesture', 'pick', 'react', 'other'];
const CATEGORY: Readonly<Record<string, string>> = { idle: 'Idle', stand: 'Standing', walk: 'Walking', run: 'Running', turn: 'Turning', sit: 'Sitting', talk: 'Talking', gesture: 'Gestures', pick: 'Picking up', react: 'Reacting', other: 'Other' };
const PERFORMER: Readonly<Record<string, string>> = { female: 'Woman', male: 'Man' };

const rank = (category: string): number => {
  const at = ORDER.indexOf(category);
  return at < 0 ? ORDER.length : at;
};

export async function addMotion(ctx: SceneContext, o: Readonly<SceneObject>, motion: string, inPlace: boolean, opts: { start?: number } = {}): Promise<{ id: string | null; name: string; error: string | null }> {
  const now = wantedCharacter(ctx, o.id);
  if (!now) return { id: null, name: '', error: t('Library motions are made for characters made in formcraft. Select one of those.') };
  const made = await makeMotion({ base: now.base, sliders: now.sliders, motion, inPlace });
  if (!ctx.store.has(o.id)) return { id: null, name: made.name, error: null };
  const done = await addClip(ctx, o.id, { $media: made.media.id, clip: 0 }, made.name, opts);
  return done.ok ? { id: done.id ?? null, name: made.name, error: null } : { id: null, name: made.name, error: t(done.reason) };
}

export class MotionLibrary {
  readonly root: HTMLElement;
  private readonly tools: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly pick: HTMLSelectElement;
  private readonly still: HTMLInputElement;
  private readonly list: HTMLElement;
  private readonly note: HTMLElement;
  private readonly pack: BodyPackRow;
  private motions: Motion[] = [];
  private loaded = '';
  private busy = false;
  private asked = false;

  constructor(private readonly ctx: SceneContext) {
    this.root = el(
      `<div class="fc-an-block" data-block="motions" hidden><h4 class="fc-an-sub">${t('Motion library')}</h4>` +
        `<div class="fc-mo-pack"></div>` +
        `<div class="fc-mo-tools"><input class="fc-sp-search" type="text" spellcheck="false" autocomplete="off" placeholder="${t('Search motions')}" aria-label="${t('Search motions')}">` +
        `<select class="fc-select" aria-label="${t('Category')}"></select>` +
        `<label class="fc-mo-still" title="${t('Keep the character on the spot instead of travelling')}"><input type="checkbox">${t('In place')}</label></div>` +
        `<div class="fc-an-scroll"><div class="fc-mo-list"></div><p class="fc-an-empty"></p></div></div>`,
    );
    this.tools = q(this.root, '.fc-mo-tools');
    this.search = q<HTMLInputElement>(this.root, '.fc-sp-search');
    this.pick = q<HTMLSelectElement>(this.root, 'select');
    this.still = q<HTMLInputElement>(this.root, 'input[type="checkbox"]');
    this.list = q(this.root, '.fc-mo-list');
    this.note = q(this.root, '.fc-an-empty');
    this.pack = new BodyPackRow('motion');
    q(this.root, '.fc-mo-pack').append(this.pack.root);
    this.search.addEventListener('input', () => this.paint());
    this.search.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !this.search.value) return;
      e.stopPropagation();
      this.search.value = '';
      this.paint();
    });
    this.pick.addEventListener('change', () => this.paint());
    this.list.addEventListener('click', (e) => {
      const row = (e.target instanceof Element ? e.target : null)?.closest<HTMLElement>('.fc-mo-row');
      if (row?.dataset.key) void this.add(row, row.dataset.key);
    });
    figureStore.on(() => {
      if (this.asked) void this.load();
    });
  }

  open(): void {
    this.asked = true;
    figureStore.start();
    void this.load();
  }

  private async load(): Promise<void> {
    const { status } = figureStore.snapshot;
    setHidden(this.root, !status?.available);
    if (!status?.available) return;
    const installed = status.packs.find((p) => p.id === 'motion')?.installed === true;
    setHidden(q(this.root, '.fc-mo-pack'), installed);
    const key = `${status.engine?.version}:${installed}`;
    if (key === this.loaded) return;
    this.loaded = key;
    try {
      this.motions = (await readMotions()).motions.sort((a, b) => Number(b.made) - Number(a.made) || rank(a.category) - rank(b.category) || a.name.localeCompare(b.name));
    } catch (err) {
      this.loaded = '';
      setClass(this.note, 'is-shown', true);
      setText(this.note, err instanceof Error ? err.message : '');
      return;
    }
    const have = Array.from(new Set(this.motions.map((m) => m.category)));
    const kept = this.pick.value;
    setHtml(this.pick, `<option value="">${escapeHtml(t('All motions'))}</option>` + have.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(t(CATEGORY[c] ?? c))}</option>`).join(''), `${document.documentElement.lang}:${have.join('|')}`);
    this.pick.value = have.includes(kept) ? kept : '';
    setClass(this.tools, 'is-lone', !installed);
    this.paint();
  }

  private paint(): void {
    const text = this.search.value.trim().toLowerCase();
    const rows = this.motions.filter((m) => (!this.pick.value || m.category === this.pick.value) && (!text || `${m.name} ${CATEGORY[m.category] ?? ''}`.toLowerCase().includes(text)));
    patchList(this.list, rows, {
      key: (m) => m.id,
      create: (m) => {
        const row = el(`<button type="button" class="fc-mo-row" title="${escapeHtml(t('Add to character'))}"><span class="fc-mo-name"></span><span class="fc-mo-meta"></span></button>`);
        row.dataset.key = m.id;
        setText(q(row, '.fc-mo-name'), t(m.name));
        setText(q(row, '.fc-mo-meta'), [PERFORMER[m.performer] ? t(PERFORMER[m.performer]) : '', `${m.seconds < 10 ? m.seconds.toFixed(1) : Math.round(m.seconds)} s`].filter(Boolean).join(' · '));
        return row;
      },
      update: () => undefined,
    });
    setClass(this.note, 'is-shown', rows.length === 0);
    setText(this.note, rows.length ? '' : t('No motion matches.'));
  }

  private async add(row: HTMLElement, id: string): Promise<void> {
    if (this.busy) return;
    const { ctx } = this;
    const o = ctx.store.selected ? ctx.store.object(ctx.store.selected) : undefined;
    if (!o) {
      ctx.toast(t('Select a character made in formcraft, then click a motion to add it.'), 'info', { key: 'anim-select' });
      return;
    }
    if (o.locked) {
      ctx.toast(t('This character is locked.'), 'warning', { key: 'anim-select' });
      return;
    }
    this.busy = true;
    setClass(row, 'is-busy', true);
    try {
      const { error } = await addMotion(ctx, o, id, this.still.checked);
      if (error) ctx.toast(error, 'info', { key: 'anim-select' });
    } catch (err) {
      ctx.toast(err instanceof Error ? err.message : t('The motion could not be made.'), 'error', { key: 'anim-read' });
    } finally {
      this.busy = false;
      setClass(row, 'is-busy', false);
      row.blur();
    }
  }
}
