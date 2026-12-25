import { baseMeshPicture } from '../../../io/api-bodies';
import { listMediaByRole } from '../../../io/api-media-meta';
import { onLibrary, onRegained } from '../../../io/events';
import { el, escapeHtml, q, setAttr, setClass, setDisabled, setHidden, setText, setTitle } from '../../dom';
import { handTarget, holdInHand, type HandSide } from '../hand';
import { onLanguage, relabel, t } from '../../i18n';
import { icon } from '../../icons';
import { rootZoom } from '../../viewers/stage';
import { clipCardHandlers } from '../anims';
import type { SceneContext } from '../context';
import { PackSection } from '../pack/section';
import { packStore } from '../pack/state';
import { createCharacter } from '../figure/bake';
import { BodyPackRow } from '../figure/pack-row';
import { aboutMesh, baseMeshes, placeBaseMesh } from '../figure/meshes';
import { figureStore } from '../figure/state';
import { ALL_LIMIT, SECTIONS, TABS, figureBase, figureCard, kitCards, matches, meshCard, meshId, packCard, uploadedCards, type PresetCard, type SectionId, type TabId } from './catalogue';
import { cardNode, ThumbLoader } from './cards';
import { CardDrag, Ghost } from './drag';
import { addPreset, spotInFront, spotUnder, type Spot } from './place';

const KEEP_KEY = 'formcraft.scenePresetsKeep';
const WATCH_MS = 6000;
const SYNC_MS = 400;

interface Entry {
  card: PresetCard;
  node: HTMLButtonElement;
}

interface Section {
  root: HTMLElement;
  grid: HTMLElement;
  more: HTMLButtonElement;
  cards: PresetCard[];
}

function within(lo: number, hi: number, a: number, b: number): number {
  if (b - a >= hi - lo || a < lo) return lo - a;
  return b > hi ? hi - b : 0;
}

function readKeep(): boolean {
  try {
    return localStorage.getItem(KEEP_KEY) === '1';
  } catch {
    return false;
  }
}

function writeKeep(on: boolean): void {
  try {
    localStorage.setItem(KEEP_KEY, on ? '1' : '0');
  } catch {
    return;
  }
}

const word = (english: string): string => escapeHtml(t(english));

function skeleton(): string {
  const tabs = TABS.map(
    (tab) => `<button type="button" class="fc-pr-tab" role="tab" data-tab="${tab.id}" aria-selected="false" tabindex="-1">${icon(tab.icon, 16)}<span data-en="${tab.label}">${word(tab.label)}</span></button>`,
  ).join('');
  const sections = SECTIONS.map(
    (s) =>
      `<section class="fc-pr-sec" data-sec="${s.id}" hidden><header class="fc-pr-sec-head"><h3 class="fc-pr-sec-title" data-en="${s.label}">${word(s.label)}</h3>` +
      `<button type="button" class="fc-pr-more" hidden><span data-en="View all">${word('View all')}</span>${icon('chevronRight', 12)}</button></header><div class="fc-pr-grid"></div></section>`,
  ).join('');
  return (
    `<section class="fc-pr-panel" role="dialog" aria-labelledby="fc-pr-title" hidden>` +
    `<header class="fc-pr-head"><span class="fc-pr-title" id="fc-pr-title" data-en="Presets">${word('Presets')}</span>` +
    `<button type="button" class="fc-pr-x" data-en-title="Close" title="${word('Close')}" aria-label="${word('Close')}">${icon('close', 16)}</button></header>` +
    `<div class="fc-pr-rail"><div class="fc-pr-tabs" role="tablist" aria-orientation="vertical" aria-label="${word('Categories')}">${tabs}</div>` +
    `<label class="fc-pr-hand"><span data-en="Put in hand">${word('Put in hand')}</span><select class="fc-pr-handsel"><option value="">${word('Off')}</option><option value="right">${word('Right hand')}</option><option value="left">${word('Left hand')}</option></select></label>` +
    `<label class="fc-pr-keep"><input type="checkbox"><span data-en="Keep open after adding">${word('Keep open after adding')}</span></label></div>` +
    `<div class="fc-pr-main"><label class="fc-pr-find"><span class="fc-pr-find-i">${icon('search', 14)}</span>` +
    `<span class="fc-pr-sr" data-en="Search presets">${word('Search presets')}</span>` +
    `<input class="fc-pr-input" type="text" spellcheck="false" autocomplete="off" data-en-ph="Search presets" placeholder="${word('Search presets')}"></label>` +
    `<p class="fc-pr-note"></p>` +
    `<div class="fc-pr-scroll" role="tabpanel" tabindex="-1">${sections}<p class="fc-pr-none" hidden data-en="Nothing matches your search.">${word('Nothing matches your search.')}</p></div></div>` +
    `<span class="fc-pr-sr" role="status" aria-live="polite"></span></section>`
  );
}

export class PresetsPanel {
  readonly root: HTMLElement;

  private readonly head: HTMLElement;
  private readonly input: HTMLInputElement;
  private readonly keepBox: HTMLInputElement;
  private readonly handSel: HTMLSelectElement;
  private readonly note: HTMLElement;
  private readonly scroll: HTMLElement;
  private readonly none: HTMLElement;
  private readonly live: HTMLElement;
  private readonly tabs = new Map<TabId, HTMLButtonElement>();
  private readonly sections = new Map<SectionId, Section>();
  private readonly entries = new Map<string, Entry>();
  private readonly loader: ThumbLoader;
  private readonly drag: CardDrag;
  private readonly handlers = new Map<string, ReturnType<typeof clipCardHandlers>>();
  private readonly size: ResizeObserver | null;
  private tab: TabId = 'all';
  private query = '';
  private keep = readKeep();
  private offset = { x: 0, y: 0 };
  private watching: { off: () => void; release: () => void; timer: number } | null = null;
  private uploads: PresetCard[] = [];
  private fetching = false;
  private refresh = 0;
  private readonly pack = new PackSection();
  private readonly bodies = new BodyPackRow('meshes');
  private asked = '';
  private meshes = '';
  private readonly packCards = new Map<string, PresetCard>();
  private readonly kitPackCards = new Map<string, PresetCard>();

  constructor(
    private readonly ctx: SceneContext,
    private readonly toggled: () => void,
  ) {
    this.root = el(skeleton());
    this.head = q(this.root, '.fc-pr-head');
    this.input = q<HTMLInputElement>(this.root, '.fc-pr-input');
    this.keepBox = q<HTMLInputElement>(this.root, '.fc-pr-keep input');
    this.note = q(this.root, '.fc-pr-note');
    this.scroll = q(this.root, '.fc-pr-scroll');
    this.none = q(this.root, '.fc-pr-none');
    this.live = q(this.root, '[role="status"]');
    this.keepBox.checked = this.keep;
    this.handSel = q<HTMLSelectElement>(this.root, '.fc-pr-handsel');
    this.paintHand();
    ctx.store.on('selection', () => this.paintHand());
    for (const tab of TABS) this.tabs.set(tab.id, q<HTMLButtonElement>(this.root, `[data-tab="${tab.id}"]`));
    this.loader = new ThumbLoader(ctx.kit, this.scroll);

    const cards = kitCards(ctx.kit.items);
    for (const s of SECTIONS) {
      const root = q(this.root, `[data-sec="${s.id}"]`);
      this.sections.set(s.id as SectionId, { root, grid: q(root, '.fc-pr-grid'), more: q<HTMLButtonElement>(root, '.fc-pr-more'), cards: [] });
    }
    for (const card of cards) this.attach(card);
    const packSec = this.sections.get('pack');
    if (packSec) packSec.root.insertBefore(this.pack.root, packSec.grid);
    packStore.on(() => this.syncPack());
    this.syncPack();
    this.syncKitPack();
    const people = this.sections.get('characters');
    if (people) people.root.insertBefore(this.bodies.root, people.grid);
    figureStore.on(() => this.syncFigures());
    figureStore.start();
    this.syncFigures();

    const ghost = new Ghost(ctx.slots.modal);
    this.drag = new CardDrag(ctx, ghost, {
      state: (on) => setClass(this.root, 'is-dragging', on),
      drop: (card, x, y) => this.dropped(card, x, y),
    });
    this.size = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.clampOffset()) : null;

    this.wire();
    this.paint();
    ctx.slots.modal.appendChild(this.root);
    onLanguage(() => {
      relabel(this.root);
      setAttr(q(this.root, '.fc-pr-tabs'), 'aria-label', t('Categories'));
      this.paint();
    });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  private wire(): void {
    this.root.addEventListener('keydown', (e) => this.onKey(e));
    q(this.root, '.fc-pr-x').addEventListener('click', () => this.close());
    q(this.root, '.fc-pr-rail').addEventListener('click', (e) => {
      const tab = (e.target instanceof Element ? e.target : null)?.closest<HTMLElement>('[data-tab]');
      if (tab) this.setTab(tab.dataset.tab as TabId);
    });
    this.input.addEventListener('input', () => {
      this.query = this.input.value;
      if (this.query.trim() !== '') this.tab = 'all';
      this.paint();
      this.scroll.scrollTop = 0;
    });
    this.keepBox.addEventListener('change', () => {
      this.keep = this.keepBox.checked;
      writeKeep(this.keep);
    });
    this.scroll.addEventListener('click', (e) => this.onClick(e));
    this.scroll.addEventListener('pointerdown', (e) => this.onDown(e));
    for (const s of this.sections.values()) {
      s.more.addEventListener('click', () => this.setTab(s.root.dataset.sec as TabId));
    }
    this.head.addEventListener('pointerdown', (e) => this.moveStart(e));
    this.ctx.store.on('env', (keys) => {
      if (keys.includes('skybox')) this.paintSky();
    });
    this.ctx.store.on('reset', () => this.paintSky());
    const soon = (): void => {
      if (!this.isOpen) return;
      window.clearTimeout(this.refresh);
      this.refresh = window.setTimeout(() => void this.syncUploads(), SYNC_MS);
    };
    onLibrary(soon);
    onRegained(soon);
  }

  private attach(card: PresetCard, at: number | null = null): void {
    const section = this.sections.get(card.section);
    if (!section) return;
    const node = cardNode(card);
    this.entries.set(card.key, { card, node });
    if (at === null) {
      section.cards.push(card);
      section.grid.appendChild(node);
    } else {
      section.cards.splice(at, 0, card);
      section.grid.insertBefore(node, section.grid.children[at] ?? null);
    }
    this.loader.watch(card, node);
  }

  private detach(card: PresetCard): void {
    const entry = this.entries.get(card.key);
    const section = this.sections.get(card.section);
    if (!entry || !section) return;
    this.loader.forget(entry.node);
    entry.node.remove();
    this.entries.delete(card.key);
    section.cards = section.cards.filter((c) => c !== card);
  }

  private arm(card: PresetCard): void {
    const node = this.entries.get(card.key)?.node;
    if (!node) return;
    const ready = card.kit !== null;
    setAttr(node, 'aria-disabled', ready ? null : 'true');
    if (ready && node.dataset.thumb === 'none') {
      node.dataset.thumb = 'idle';
      this.loader.watch(card, node);
    }
  }

  private syncPack(): void {
    const info = packStore.snapshot.info;
    if (!info) return;
    for (const item of info.items) {
      const kit = this.ctx.kit.item(`pack:${item.id}`) ?? null;
      let card = this.packCards.get(item.id);
      if (!card) {
        card = packCard(item, kit, 'pack');
        card.description = item.credit ? `${item.description} ${item.credit}`.trim() : item.description;
        this.packCards.set(item.id, card);
        this.attach(card);
      } else if (kit && !card.kit) {
        card.kit = kit;
      }
      this.arm(card);
    }
    if (!this.isOpen) this.syncKitPack();
    this.paint();
  }

  private syncFigures(): void {
    const { status, progress } = figureStore.snapshot;
    const missing = (id: string): boolean => !!progress[id] || status?.packs.find((p) => p.id === id)?.installed === false;
    const asked = this.asked && missing(this.asked) ? this.asked : missing('meshes') ? 'meshes' : '';
    if (asked) this.bodies.follow(asked);
    setHidden(this.bodies.root, !!status?.available && !asked);
    if (status?.available && !missing('meshes')) void this.syncMeshes(status.packs.find((p) => p.id === 'meshes')?.version ?? '');
    status?.bases.forEach((base, index) => {
      const key = figureCard(base).key;
      if (!this.entries.has(key)) this.attach(figureCard(base), index);
      const node = this.entries.get(key)?.node;
      if (node) setAttr(node, 'aria-disabled', status.available && base.installed ? null : 'true');
    });
    this.paint();
  }

  private async syncMeshes(pack: string): Promise<void> {
    if (this.meshes === pack) return;
    this.meshes = pack;
    try {
      for (const mesh of await baseMeshes(pack)) {
        const card = meshCard(mesh, aboutMesh(mesh), baseMeshPicture(mesh.id));
        if (!this.entries.has(card.key)) this.attach(card);
      }
      this.paint();
    } catch {
      this.meshes = '';
    }
  }

  private async makeMesh(card: PresetCard, at: Spot): Promise<void> {
    const made = await placeBaseMesh(this.ctx, meshId(card), at);
    if (made.id) this.added(card);
  }

  private async makeFigure(card: PresetCard, at: Spot): Promise<void> {
    const needs = figureStore.base(figureBase(card))?.needs;
    if (needs) {
      this.asked = needs;
      this.syncFigures();
      this.bodies.root.scrollIntoView({ block: 'nearest' });
      this.ctx.toast(t('Install the character pack first.'), 'info', { key: 'figure-make' });
      return;
    }
    const made = await createCharacter(this.ctx, { base: figureBase(card), at });
    if (made.id) this.added(card);
  }

  private syncKitPack(): void {
    const info = packStore.snapshot.info;
    if (!info) return;
    const target: Record<string, SectionId> = { character: 'characters', set: 'sets', sky: 'skybox' };
    for (const item of info.items) {
      const kit = this.ctx.kit.item(`pack:${item.id}`);
      if (!kit || this.kitPackCards.has(item.id) || this.sections.get(target[item.kind])?.cards.some((c) => c.kit?.id === kit.id)) continue;
      const card = packCard(item, kit, target[item.kind]);
      this.kitPackCards.set(item.id, card);
      this.attach(card);
    }
  }

  private async syncUploads(): Promise<void> {
    if (this.fetching) return;
    this.fetching = true;
    let fresh: PresetCard[];
    try {
      fresh = uploadedCards((await listMediaByRole('animation', { limit: 100 })).items);
    } catch {
      return;
    } finally {
      this.fetching = false;
    }
    const want = new Set(fresh.map((c) => c.key));
    for (const old of this.uploads) if (!want.has(old.key)) this.detach(old);
    const section = this.sections.get('animations');
    if (!section) return;
    fresh.forEach((card, index) => {
      const have = this.entries.get(card.key);
      if (have) {
        const at = section.cards.indexOf(have.card);
        if (at !== index) {
          section.cards.splice(at, 1);
          section.cards.splice(index, 0, have.card);
          section.grid.insertBefore(have.node, section.grid.children[index] ?? null);
        }
        return;
      }
      this.attach(card, index);
    });
    this.uploads = fresh.map((c) => this.entries.get(c.key)?.card ?? c);
    this.paint();
  }

  private paint(): void {
    const query = this.query.trim().toLowerCase();
    const searching = query !== '';
    const capped = this.tab === 'all' && !searching;
    let any = false;
    for (const s of SECTIONS) {
      const id = s.id as SectionId;
      const section = this.sections.get(id);
      if (!section) continue;
      const open = this.tab === 'all' || this.tab === id;
      const found = open ? section.cards.filter((c) => matches(c, query)) : [];
      const shown = new Set(capped ? found.slice(0, ALL_LIMIT) : found);
      for (const card of section.cards) {
        const entry = this.entries.get(card.key);
        if (entry) setHidden(entry.node, !shown.has(card));
      }
      const lone = id === 'pack' && !searching && open;
      setHidden(section.root, shown.size === 0 && !lone);
      setHidden(section.more, !(capped && found.length > ALL_LIMIT));
      if (shown.size > 0 || lone) any = true;
    }
    setHidden(this.none, any);
    for (const [id, node] of this.tabs) {
      const on = id === this.tab;
      setAttr(node, 'aria-selected', on ? 'true' : 'false');
      setAttr(node, 'tabindex', on ? '0' : '-1');
      setClass(node, 'is-on', on);
    }
    setText(this.note, this.tab === 'animations' ? t('Click to add to the selected character, or drag onto a character.') : t('Click to add, or drag into the scene.'));
    this.paintSky();
  }

  private paintSky(): void {
    const current = this.ctx.store.doc.skybox;
    const cards = [...(this.sections.get('skybox')?.cards ?? []), ...(this.sections.get('pack')?.cards ?? []).filter((c) => c.kind === 'sky')];
    for (const card of cards) {
      const node = this.entries.get(card.key)?.node;
      if (!node) continue;
      const on = card.kit?.skybox === current || (card.kit !== null && card.kit.id === current);
      setClass(node, 'is-current', on);
      setAttr(node, 'aria-pressed', on ? 'true' : 'false');
    }
  }

  private setTab(tab: TabId): void {
    if (!this.tabs.has(tab)) return;
    this.tab = tab;
    this.query = '';
    if (this.input.value !== '') this.input.value = '';
    this.paint();
    this.scroll.scrollTop = 0;
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
      return;
    }
    const tab = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-tab]') : null;
    if (!tab || !['ArrowDown', 'ArrowUp'].includes(e.key)) return;
    e.preventDefault();
    const ids = TABS.map((x) => x.id);
    const next = ids[(ids.indexOf(tab.dataset.tab as TabId) + (e.key === 'ArrowDown' ? 1 : ids.length - 1)) % ids.length];
    this.setTab(next);
    this.tabs.get(next)?.focus();
  }

  private entryOf(target: EventTarget | null): Entry | null {
    const node = target instanceof Element ? target.closest<HTMLElement>('.fc-pr-card') : null;
    return node?.dataset.key ? (this.entries.get(node.dataset.key) ?? null) : null;
  }

  private handlersFor(card: PresetCard): ReturnType<typeof clipCardHandlers> | null {
    if (!card.source) return null;
    let h = this.handlers.get(card.key);
    if (!h) {
      h = clipCardHandlers(this.ctx, card.source, card.name);
      this.handlers.set(card.key, h);
    }
    return h;
  }

  private onDown(e: PointerEvent): void {
    const entry = this.entryOf(e.target);
    if (!entry || e.button !== 0) return;
    if (entry.card.section === 'pack' && !entry.card.kit) return;
    if (entry.card.kind === 'clip') {
      this.watchStrips(entry.card);
      this.handlersFor(entry.card)?.pointerDown(e);
    }
    this.drag.arm(entry.card, entry.node, e);
  }

  private onClick(e: MouseEvent): void {
    const entry = this.entryOf(e.target);
    if (!entry || this.drag.justDragged) return;
    const card = entry.card;
    if (card.section === 'pack' && !card.kit) {
      setText(this.live, t('Install the starter pack to use this.'));
      this.ctx.toast(t('Install the starter pack to use this.'), 'info', { key: 'pack-needed' });
      return;
    }
    if (card.kind === 'clip') {
      if (!this.watching) this.watchStrips(card);
      this.handlersFor(card)?.click();
      return;
    }
    if (card.kind === 'figure') {
      void this.makeFigure(card, spotInFront(this.ctx));
      return;
    }
    if (card.kind === 'mesh') {
      void this.makeMesh(card, spotInFront(this.ctx));
      return;
    }
    const who = this.holder(card);
    const done = addPreset(this.ctx, card, card.kind === 'sky' ? { x: 0, y: 0, z: 0 } : spotInFront(this.ctx));
    if (done.ok) {
      this.grip(done.id, who);
      this.added(card);
    }
  }

  private dropped(card: PresetCard, clientX: number, clientY: number): void {
    if (card.kind === 'figure') {
      void this.makeFigure(card, spotUnder(this.ctx, clientX, clientY));
      return;
    }
    if (card.kind === 'mesh') {
      void this.makeMesh(card, spotUnder(this.ctx, clientX, clientY));
      return;
    }
    const who = this.holder(card);
    const done = addPreset(this.ctx, card, spotUnder(this.ctx, clientX, clientY));
    if (done.ok) {
      this.grip(done.id, who);
      this.added(card);
    }
  }

  private paintHand(): void {
    const who = handTarget(this.ctx);
    setDisabled(this.handSel, !who);
    if (!who && this.handSel.value !== '') this.handSel.value = '';
    setTitle(this.handSel, who ? '' : t('Select a character first to put the object in a hand.'));
  }

  private holder(card: PresetCard): { of: string; side: HandSide } | null {
    const of = handTarget(this.ctx);
    const role = card.kit?.role;
    if (!of || !this.handSel.value || card.kind !== 'model' || (role && role !== 'object')) return null;
    return { of, side: this.handSel.value as HandSide };
  }

  private grip(id: string | null, who: { of: string; side: HandSide } | null): void {
    if (id && who) void holdInHand(this.ctx, id, who.of, who.side);
  }

  private added(card: PresetCard): void {
    this.unwatch();
    setText(this.live, t('Added {name}.').replace('{name}', card.uploaded ? card.name : t(card.name)));
    if (!this.keep) this.close();
  }

  private watchStrips(card: PresetCard): void {
    this.unwatch();
    const store = this.ctx.store;
    const before = store.timeline.strips.length;
    const off = store.on('timeline', () => {
      if (store.timeline.strips.length > before) this.added(card);
    });
    const release = (): void => {
      window.removeEventListener('pointerup', release, true);
      if (this.watching) this.watching.timer = window.setTimeout(() => this.unwatch(), WATCH_MS);
    };
    window.addEventListener('pointerup', release, true);
    this.watching = { off, release, timer: 0 };
  }

  private unwatch(): void {
    const w = this.watching;
    this.watching = null;
    if (!w) return;
    w.off();
    window.clearTimeout(w.timer);
    window.removeEventListener('pointerup', w.release, true);
  }

  private setOffset(x: number, y: number): void {
    this.offset = { x, y };
    const value = x || y ? `${Math.round(x)}px ${Math.round(y)}px` : '';
    if (this.root.style.translate !== value) this.root.style.translate = value;
  }

  private clampOffset(): void {
    if (!this.isOpen) return;
    const slot = this.ctx.slots.modal.getBoundingClientRect();
    const r = this.root.getBoundingClientRect();
    if (slot.width < 1 || r.width < 1) return;
    const dx = within(slot.left, slot.right, r.left, r.right);
    const dy = within(slot.top, slot.bottom, r.top, r.bottom);
    if (dx || dy) {
      const z = rootZoom();
      this.setOffset(this.offset.x + dx / z, this.offset.y + dy / z);
    }
  }

  private moveStart(e: PointerEvent): void {
    if (e.button !== 0 || (e.target instanceof Element && e.target.closest('button'))) return;
    const base = { ...this.offset };
    const sx = e.clientX;
    const sy = e.clientY;
    const z = rootZoom();
    this.head.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent): void => {
      this.setOffset(base.x + (ev.clientX - sx) / z, base.y + (ev.clientY - sy) / z);
      this.clampOffset();
    };
    const up = (): void => {
      this.head.removeEventListener('pointermove', move);
      this.head.removeEventListener('pointerup', up);
      this.head.removeEventListener('pointercancel', up);
      this.clampOffset();
    };
    this.head.addEventListener('pointermove', move);
    this.head.addEventListener('pointerup', up);
    this.head.addEventListener('pointercancel', up);
  }

  open(tab?: TabId): void {
    if (tab) this.setTab(tab);
    if (this.isOpen) {
      this.input.focus({ preventScroll: true });
      return;
    }
    this.syncKitPack();
    this.paint();
    this.root.hidden = false;
    this.size?.observe(this.ctx.slots.modal);
    this.clampOffset();
    void this.syncUploads();
    this.input.focus({ preventScroll: true });
    this.toggled();
  }

  close(): void {
    if (!this.isOpen) return;
    this.unwatch();
    this.root.hidden = true;
    this.size?.disconnect();
    setClass(this.root, 'is-dragging', false);
    if (this.root.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
    if (this.query !== '') {
      this.query = '';
      this.input.value = '';
      this.paint();
    }
    this.toggled();
  }
}
