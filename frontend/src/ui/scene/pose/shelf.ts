import type { StrikeData } from '../../../engine/scene/character';
import type { LibraryPose } from '../../../io/api-bodies';
import { el, escapeHtml, q, setAttr, setDisabled, setHidden, setHtml, setText } from '../../dom';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { BodyPackRow } from '../figure/pack-row';
import { figureStore } from '../figure/state';
import { CATEGORIES, categoriesFor, libraryPoses, strike, watchStrikes } from './strike';
import type { Rigs } from './rigs';

export class PoseShelf {
  readonly root: HTMLElement;
  private readonly pack = new BodyPackRow('poses');
  private readonly tabs: HTMLElement;
  private readonly grid: HTMLElement;
  private readonly dials: HTMLElement;
  private readonly amount: HTMLInputElement;
  private readonly told: HTMLElement;
  private readonly mirror: HTMLInputElement;
  private readonly hands: HTMLSelectElement;
  private readonly credit: HTMLElement;
  private poses: LibraryPose[] = [];
  private category: LibraryPose['category'] = 'full';
  private last: LibraryPose['id'] = '';
  private lastFor = '';
  private asked = false;

  constructor(
    private readonly ctx: SceneContext,
    private readonly rigs: Rigs,
    private readonly target: () => string | null,
  ) {
    this.root = el(
      `<div class="fc-pz-shelf"><h4 class="fc-pz-sub">${t('Pose library')}</h4>` +
        `<div class="fc-pz-tabs" role="group" aria-label="${escapeHtml(t('Pose categories'))}">${CATEGORIES.map(([id, name]) => `<button type="button" class="fc-pz-btn" data-cat="${id}">${escapeHtml(t(name))}</button>`).join('')}</div>` +
        `<div class="fc-pz-dials"><label class="fc-pz-dial"><span>${t('Amount')}</span><input type="range" min="0" max="100" step="5" value="100"><output>100 %</output></label>` +
        `<label class="fc-pz-dial fc-pz-mirror"><input type="checkbox"><span>${t('Mirrored')}</span></label>` +
        `<label class="fc-pz-dial fc-pz-hands"><span>${t('Hand')}</span><select class="cv-select"><option value="both">${t('Both')}</option><option value="left">${t('Left')}</option><option value="right">${t('Right')}</option></select></label></div>` +
        '<div class="fc-pz-list"></div><p class="fc-pz-empty"></p></div>',
    );
    this.tabs = q(this.root, '.fc-pz-tabs');
    this.grid = q(this.root, '.fc-pz-list');
    this.dials = q(this.root, '.fc-pz-dials');
    this.amount = q<HTMLInputElement>(this.root, 'input[type="range"]');
    this.told = q(this.root, 'output');
    this.mirror = q<HTMLInputElement>(this.root, 'input[type="checkbox"]');
    this.hands = q<HTMLSelectElement>(this.root, 'select');
    this.credit = q(this.root, '.fc-pz-empty');
    this.root.insertBefore(this.pack.root, this.tabs);
    this.tabs.addEventListener('click', (e) => {
      const cat = (e.target instanceof Element ? e.target : null)?.closest<HTMLElement>('[data-cat]')?.dataset.cat;
      if (!cat) return;
      this.category = cat as LibraryPose['category'];
      this.refresh();
    });
    this.grid.addEventListener('click', (e) => {
      const id = (e.target instanceof Element ? e.target : null)?.closest<HTMLElement>('[data-pose]')?.dataset.pose;
      if (id) void this.put(id);
    });
    this.amount.addEventListener('input', () => setText(this.told, `${this.amount.value} %`));
    const again = (): void => {
      if (this.last && this.lastFor === this.target() && this.poses.find((p) => p.id === this.last)?.category === this.category) void this.put(this.last);
    };
    this.amount.addEventListener('change', again);
    this.mirror.addEventListener('change', again);
    this.hands.addEventListener('change', again);
    figureStore.on(() => {
      if (!this.asked) return;
      void this.read();
    });
    watchStrikes(ctx);
  }

  open(): void {
    this.asked = true;
    figureStore.start();
    void this.read();
  }

  private async read(): Promise<void> {
    const found = await libraryPoses().catch(() => null);
    this.poses = found?.poses ?? [];
    setHtml(this.credit, found ? `${escapeHtml(found.credit.split(',')[0])}. <a href="${escapeHtml(found.licenceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(t('Licence'))}</a>` : '', found ? 'credit' : 'none');
    this.refresh();
  }

  private async put(id: string): Promise<void> {
    const on = this.target();
    if (!on) return;
    this.last = id;
    this.lastFor = on;
    const want: StrikeData = { id, amount: Number(this.amount.value) / 100, mirrored: this.mirror.checked, hands: this.hands.value as StrikeData['hands'] };
    const error = await strike(this.ctx, this.rigs, on, want);
    if (error) this.ctx.toast(error, 'warning', { key: 'pose-library' });
    this.refresh();
  }

  refresh(): void {
    const on = this.target();
    const open = categoriesFor(this.ctx, on);
    const locked = !!on && this.ctx.store.object(on)?.locked === true;
    setHidden(this.root, open.length === 0);
    if (!open.length) return;
    if (!open.includes(this.category)) this.category = 'full';
    const have = this.poses.length > 0;
    setHidden(this.pack.root, have);
    for (const node of [this.tabs, this.dials, this.grid, this.credit]) setHidden(node, !have);
    for (const tab of this.tabs.querySelectorAll<HTMLButtonElement>('[data-cat]')) {
      const cat = tab.dataset.cat as LibraryPose['category'];
      setHidden(tab, !open.includes(cat));
      setAttr(tab, 'aria-pressed', String(cat === this.category));
      tab.classList.toggle('is-on', cat === this.category);
    }
    const hands = this.category === 'hands';
    setHidden(q(this.root, '.fc-pz-hands'), !hands);
    setHidden(q(this.root, '.fc-pz-mirror'), hands);
    const rows = this.poses.filter((p) => p.category === this.category);
    setHtml(this.grid, rows.map((p) => `<button type="button" class="fc-pz-apply" data-pose="${escapeHtml(p.id)}">${escapeHtml(t(p.name))}</button>`).join(''), `${this.category}:${rows.length}:${document.documentElement.lang}`);
    for (const row of this.grid.querySelectorAll<HTMLButtonElement>('[data-pose]')) {
      setAttr(row, 'aria-pressed', String(row.dataset.pose === this.last && this.lastFor === on));
      setDisabled(row, locked);
    }
  }
}
