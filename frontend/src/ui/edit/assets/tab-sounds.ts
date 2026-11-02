import { importSound, listSounds, soundFileUrl, type Sound, type SoundCategory } from '../../../io/api-edit';
import { confirmAction } from '../../dialogs';
import { el, patchList, q, setAttr, setClass, setDisabled, setHidden, setText } from '../../dom';
import { t, tn } from '../../i18n';
import { toast } from '../../toasts';
import { eaIcon } from './icons';
import { clockText, debounce, readJson, writeJson, type TabBuild } from './util';

const SAVED_KEY = 'formcraft.edit.sounds.saved';
const PAGE = 40;

export const buildSounds: TabBuild = (page, ctx) => {
  page.innerHTML =
    `<div class="fc-ea-bar"><label class="fc-ea-find">${eaIcon('search', 14)}<input type="search" placeholder="${t('Search sounds')}" aria-label="${t('Search sounds')}" autocomplete="off" spellcheck="false"></label></div>` +
    `<div class="fc-ea-chips" data-k="view"><button class="fc-ea-chip is-on" type="button" data-view="browse">${t('Browse')}</button><button class="fc-ea-chip" type="button" data-view="saved">${t('Saved')}</button></div>` +
    `<div class="fc-ea-chips" data-k="cats"></div>` +
    `<div class="fc-ea-scroll"><div class="fc-ea-list"></div><div class="fc-ea-status" hidden></div></div>` +
    `<div class="fc-ea-foot"><span class="fc-ea-count"></span><button class="fc-ep-btn" type="button" data-act="clear" hidden>${t('Clear all')}</button></div>`;
  const find = q<HTMLInputElement>(page, 'input');
  const cats = q(page, '[data-k="cats"]');
  const viewChips = q(page, '[data-k="view"]');
  const scroll = q(page, '.fc-ea-scroll');
  const list = q(page, '.fc-ea-list');
  const status = q(page, '.fc-ea-status');
  const count = q(page, '.fc-ea-count');
  const clear = q<HTMLButtonElement>(page, '[data-act="clear"]');

  let view: 'browse' | 'saved' = 'browse';
  let category = '';
  let term = '';
  let items: Sound[] = [];
  let total = 0;
  let loading = false;
  let failed = false;
  let run = 0;
  let loaded = false;
  let saved: Sound[] = readJson<Sound[]>(SAVED_KEY, []);
  let playing = '';
  let busy = '';
  const known = new Map<string, Sound>();
  const audio = new Audio();
  audio.preload = 'none';

  const stop = (): void => {
    audio.pause();
    playing = '';
    paintRows();
  };
  audio.addEventListener('ended', stop);
  audio.addEventListener('error', () => {
    if (playing) toast(t('This sound could not be played.'), 'warning', { key: 'edit-sound-play' });
    stop();
  });

  const isSaved = (id: string): boolean => saved.some((s) => s.id === id);

  const visible = (): Sound[] => {
    if (view === 'browse') return items;
    const low = term.toLowerCase();
    return saved.filter((s) => (!low || s.name.toLowerCase().includes(low)) && (!category || s.category === category));
  };

  const createRow = (s: Sound): HTMLElement => {
    const node = el<HTMLElement>(
      `<div class="fc-ea-sound"><button class="fc-ea-round" type="button" data-act="play">${eaIcon('play', 12)}</button>` +
        `<span class="fc-ea-meta"><span class="fc-ea-name"></span><span class="fc-ea-sub"></span></span><span class="fc-ea-time"></span>` +
        `<button class="fc-ep-iconbtn fc-ea-heart" type="button" data-act="save">${eaIcon('heart', 14)}</button>` +
        `<button class="fc-ea-round is-solid" type="button" data-act="add">${eaIcon('plus', 12)}</button></div>`,
    );
    paintRow(node, s);
    return node;
  };

  function paintRow(node: HTMLElement, s: Sound): void {
    setText(q(node, '.fc-ea-name'), s.name);
    setText(q(node, '.fc-ea-sub'), s.category);
    setText(q(node, '.fc-ea-time'), clockText(s.durationSec));
    const on = playing === s.id;
    setClass(node, 'is-playing', on);
    const playBtn = q(node, '[data-act="play"]');
    const glyph = on ? 'pause' : 'play';
    if (playBtn.dataset.glyph !== glyph) {
      playBtn.dataset.glyph = glyph;
      playBtn.innerHTML = eaIcon(glyph, 12);
    }
    setAttr(playBtn, 'aria-label', on ? t('Stop preview') : t('Preview'));
    const heart = q(node, '[data-act="save"]');
    setClass(heart, 'is-on', isSaved(s.id));
    setAttr(heart, 'aria-pressed', String(isSaved(s.id)));
    setAttr(heart, 'aria-label', isSaved(s.id) ? t('Remove from saved') : t('Save'));
    const add = q<HTMLButtonElement>(node, '[data-act="add"]');
    setDisabled(add, busy === s.id);
    setAttr(add, 'aria-label', t('Add at the playhead'));
    setAttr(add, 'title', t('Add at the playhead'));
  }

  function paintRows(): void {
    const rows = visible();
    patchList(list, rows, { key: (s) => s.id, create: createRow, update: paintRow });
    let msg = '';
    if (failed) msg = t('Sounds could not be loaded.');
    else if (loading && !rows.length) msg = t('Loading');
    else if (!rows.length && loaded) msg = view === 'saved' ? t('No saved sounds yet.') : t('No sounds found.');
    setText(status, msg);
    setHidden(status, !msg);
    setText(count, view === 'saved' ? tn(saved.length, '{n} saved', '{n} saved') : total ? tn(total, '{n} sound', '{n} sounds') : '');
    setHidden(clear, view !== 'saved' || saved.length === 0);
  }

  function paintCats(list2: SoundCategory[]): void {
    if (cats.dataset.ready === '1') return;
    cats.dataset.ready = '1';
    cats.innerHTML =
      `<button class="fc-ea-chip is-on" type="button" data-cat="">${t('All')}</button>` +
      list2.map((c) => `<button class="fc-ea-chip" type="button" data-cat="${c.id}">${c.name}</button>`).join('');
  }

  async function fetchPage(reset: boolean): Promise<void> {
    if (loading && !reset) return;
    const mine = ++run;
    if (reset) {
      items = [];
      total = 0;
    }
    loading = true;
    failed = false;
    paintRows();
    try {
      const res = await listSounds({ query: term || undefined, category: category || undefined, offset: items.length, limit: PAGE });
      if (mine !== run) return;
      items = reset ? res.items : [...items, ...res.items];
      total = res.total;
      for (const s of res.items) known.set(s.id, s);
      paintCats(res.categories);
      loaded = true;
    } catch {
      if (mine !== run) return;
      failed = true;
    }
    loading = false;
    paintRows();
    if (!failed && view === 'browse' && items.length < total && scroll.scrollHeight <= scroll.clientHeight + 4) void fetchPage(false);
  }

  const search = debounce(() => {
    term = find.value.trim();
    if (view === 'browse') void fetchPage(true);
    else paintRows();
  }, 300);
  find.addEventListener('input', () => search.call());

  scroll.addEventListener('scroll', () => {
    if (view !== 'browse' || loading || failed || items.length >= total) return;
    if (scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 120) void fetchPage(false);
  });

  viewChips.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-view]');
    if (!b) return;
    view = b.dataset.view === 'saved' ? 'saved' : 'browse';
    for (const c of Array.from(viewChips.children) as HTMLElement[]) setClass(c, 'is-on', c === b);
    scroll.scrollTop = 0;
    if (view === 'browse' && !loaded) void fetchPage(true);
    else if (view === 'browse') void fetchPage(true);
    else paintRows();
  });

  cats.addEventListener('click', (e) => {
    const b = (e.target as Element).closest<HTMLElement>('[data-cat]');
    if (!b) return;
    category = b.dataset.cat ?? '';
    for (const c of Array.from(cats.children) as HTMLElement[]) setClass(c, 'is-on', c === b);
    scroll.scrollTop = 0;
    if (view === 'browse') void fetchPage(true);
    else paintRows();
  });

  const persist = (): void => writeJson(SAVED_KEY, saved);

  list.addEventListener('click', (e) => {
    const btn = (e.target as Element).closest<HTMLElement>('[data-act]');
    const row = btn?.closest<HTMLElement>('.fc-ea-sound');
    const id = row?.dataset.key;
    const sound = id ? (known.get(id) ?? saved.find((s) => s.id === id)) : undefined;
    if (!btn || !sound) return;
    const act = btn.dataset.act;
    if (act === 'play') {
      if (playing === sound.id) {
        stop();
        return;
      }
      audio.src = soundFileUrl(sound.id);
      playing = sound.id;
      void audio.play().catch(() => stop());
      paintRows();
    } else if (act === 'save') {
      if (isSaved(sound.id)) saved = saved.filter((s) => s.id !== sound.id);
      else saved = [sound, ...saved];
      persist();
      paintRows();
    } else if (act === 'add') {
      busy = sound.id;
      paintRows();
      importSound(sound.id)
        .then((media) => ctx.addMedia([media.id]))
        .catch(() => toast(t('The sound could not be added.'), 'error', { key: 'edit-sound-add' }))
        .finally(() => {
          busy = '';
          paintRows();
        });
    }
  });

  clear.addEventListener('click', () => {
    void confirmAction('Clear all saved sounds?', t('Your saved list will be emptied. The sounds stay available to browse.'), 'Clear all', true).then((ok) => {
      if (!ok) return;
      saved = [];
      persist();
      paintRows();
    });
  });

  paintRows();
  return {
    show: () => {
      if (!loaded && !loading) void fetchPage(true);
    },
    hide: stop,
    dispose: stop,
  };
};
