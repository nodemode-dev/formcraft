import '../../styles/media-panel.css';
import { ApiError, getMedia, listMedia, mediaThumbUrl, type Media, type MediaKind } from '../../io/api';
import { onLibrary, onRegained } from '../../io/events';
import { DROP_MIME } from '../canvas/base/place';
import { confirmAndDelete } from '../delete-media';
import { el, patchList, q, setAttr, setClass, setDisabled, setHidden, setText } from '../dom';
import { t, tn } from '../i18n';
import { icon } from '../icons';
import { importMediaFiles } from '../importer';
import { KIND_ICON, clock, readPref, writePref } from '../library/grid-shared';
import { toast } from '../toasts';
import { coverKey } from '../viewers/cover';

export type MediaSortKey = 'name' | 'type' | 'duration' | 'size';

export interface MediaPanelOptions {
  kinds: MediaKind[];
  onAdd(items: Media[]): void;
  addLabel?: string;
  storeKey?: string;
  emptyHint?: string;
  importFiles?(files: File[]): void | Promise<void>;
}

export interface MediaPanel {
  readonly el: HTMLElement;
  activate(): void;
  selected(): Media[];
  destroy(): void;
}

const PAGE = 200;
const CAP = 2000;
const SOLID = new Set<MediaKind>(['model', 'splat']);
const SORTS: ReadonlyArray<readonly [MediaSortKey, string]> = [
  ['name', 'Name'],
  ['type', 'Type'],
  ['duration', 'Duration'],
  ['size', 'Size'],
];
const KIND_ORDER: Record<MediaKind, number> = { image: 0, video: 1, audio: 2, model: 3, splat: 4, other: 5 };
const GROUPS: ReadonlyArray<{ id: string; label: string; kinds: MediaKind[] }> = [
  { id: 'image', label: 'Images', kinds: ['image'] },
  { id: 'video', label: 'Video', kinds: ['video'] },
  { id: 'audio', label: 'Audio', kinds: ['audio'] },
  { id: '3d', label: '3D', kinds: ['model', 'splat'] },
];

function bytesText(n: number): string {
  if (n >= 1073741824) return `${(n / 1073741824).toFixed(1)} GB`;
  if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
  if (n >= 1024) return `${Math.round(n / 1024)} KB`;
  return `${n} B`;
}

function subText(m: Media): string {
  const parts: string[] = [];
  if ((m.kind === 'video' || m.kind === 'audio') && m.durationSec && m.durationSec > 0) parts.push(clock(m.durationSec));
  if (m.width && m.height && (m.kind === 'image' || m.kind === 'video')) parts.push(`${m.width}x${m.height}`);
  if (m.kind === 'model' || m.kind === 'splat') {
    const dot = m.name.lastIndexOf('.');
    if (dot > 0 && m.name.length - dot <= 6) parts.push(m.name.slice(dot + 1).toUpperCase());
  }
  return parts.join(' · ');
}

const ITEM = (): string =>
  `<div class="fc-mp-item" draggable="true" role="option" aria-selected="false">` +
  `<span class="fc-mp-thumb"><img alt="" draggable="false" hidden><span class="fc-mp-glyph"></span><span class="fc-mp-badge" hidden></span></span>` +
  `<span class="fc-mp-meta"><span class="fc-mp-name"></span><span class="fc-mp-sub"></span></span>` +
  `<span class="fc-mp-size"></span>` +
  `<button class="fc-mp-plus" type="button" tabindex="-1">${icon('plus', 14)}</button></div>`;

export function createMediaPanel(opts: MediaPanelOptions): MediaPanel {
  const prefix = `formcraft.mediapanel.${opts.storeKey ?? 'shared'}`;
  const groups = GROUPS.filter((g) => g.kinds.some((k) => opts.kinds.includes(k)));
  const items = new Map<string, Media>();
  const selected = new Set<string>();
  let view: 'grid' | 'list' = readPref(`${prefix}.view`) === 'list' ? 'list' : 'grid';
  const savedSort = readPref(`${prefix}.sort`);
  let sortKey: MediaSortKey = SORTS.some(([k]) => k === savedSort) ? (savedSort as MediaSortKey) : 'name';
  let sortDir: 1 | -1 = readPref(`${prefix}.dir`) === 'desc' ? -1 : 1;
  let group = '';
  let term = '';
  let anchor = '';
  let loadState: 'idle' | 'loading' | 'ready' | 'failed' = 'idle';
  let run = 0;
  let offLibrary: (() => void) | null = null;
  let shown: Media[] = [];

  const root = el<HTMLElement>(
    `<div class="fc-mp" data-view="${view}">` +
      `<div class="fc-mp-bar">` +
      `<label class="fc-mp-find">${icon('search', 14)}<input type="search" placeholder="${t('Search')}" aria-label="${t('Search media')}" autocomplete="off" spellcheck="false"></label>` +
      `<button class="fc-mp-tool" type="button" data-act="view" aria-label="${t('Switch layout')}" title="${t('Switch layout')}"></button>` +
      `<button class="fc-mp-tool" type="button" data-act="import" aria-label="${t('Import files')}" title="${t('Import files')}">${icon('upload', 14)}</button>` +
      `<button class="fc-mp-tool" type="button" data-act="delete" aria-label="${t('Delete selected')}" title="${t('Delete selected')}" disabled>${icon('trash', 14)}</button></div>` +
      `<div class="fc-mp-groups" role="group" aria-label="${t('Show')}"${groups.length > 1 ? '' : ' hidden'}>` +
      `<button class="fc-mp-chip" type="button" data-group="">${t('All')}</button>` +
      groups.map((g) => `<button class="fc-mp-chip" type="button" data-group="${g.id}">${t(g.label)}</button>`).join('') +
      `</div>` +
      `<div class="fc-mp-sort" role="group" aria-label="${t('Sort by')}">` +
      SORTS.map(([k, l]) => `<button class="fc-mp-sortbtn" type="button" data-sort="${k}"><span>${t(l)}</span><span class="fc-mp-arrow" aria-hidden="true"></span></button>`).join('') +
      `</div>` +
      `<div class="fc-mp-scroll" role="listbox" aria-multiselectable="true" tabindex="0"><div class="fc-mp-list"></div>` +
      `<div class="fc-mp-note" hidden></div></div>` +
      `<div class="fc-mp-foot"><span class="fc-mp-count" aria-live="polite"></span><button class="fc-mp-retry" type="button" hidden>${t('Try again')}</button></div></div>`,
  );
  const find = q<HTMLInputElement>(root, '.fc-mp-find input');
  const viewBtn = q<HTMLButtonElement>(root, '[data-act="view"]');
  const delBtn = q<HTMLButtonElement>(root, '[data-act="delete"]');
  const scroll = q(root, '.fc-mp-scroll');
  const list = q(root, '.fc-mp-list');
  const note = q(root, '.fc-mp-note');
  const count = q(root, '.fc-mp-count');
  const retry = q<HTMLButtonElement>(root, '.fc-mp-retry');
  const chips = Array.from(root.querySelectorAll<HTMLButtonElement>('.fc-mp-chip'));
  const sortBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('.fc-mp-sortbtn'));
  const fileInput = el<HTMLInputElement>('<input type="file" multiple hidden tabindex="-1" aria-hidden="true">');
  root.appendChild(fileInput);

  const accept = (): string => {
    const out: string[] = [];
    if (opts.kinds.includes('image')) out.push('image/*');
    if (opts.kinds.includes('video')) out.push('video/*');
    if (opts.kinds.includes('audio')) out.push('audio/*');
    if (opts.kinds.includes('model')) out.push('.glb', '.gltf', '.fbx');
    if (opts.kinds.includes('splat')) out.push('.ply', '.splat', '.spz');
    return out.join(',');
  };
  fileInput.accept = accept();

  const compare = (a: Media, b: Media): number => {
    const byName = (): number => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
    if (sortKey === 'name') return byName() * sortDir;
    if (sortKey === 'type') return (KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || byName()) * sortDir;
    if (sortKey === 'size') return (a.bytes - b.bytes || byName()) * sortDir;
    const da = a.durationSec;
    const db = b.durationSec;
    if (da == null && db == null) return byName();
    if (da == null) return 1;
    if (db == null) return -1;
    return (da - db || byName()) * sortDir;
  };

  const allowed = (m: Media): boolean => {
    if (!opts.kinds.includes(m.kind) || m.hidden) return false;
    if (group) {
      const g = groups.find((x) => x.id === group);
      if (g && !g.kinds.includes(m.kind)) return false;
    }
    return !term || m.name.toLowerCase().includes(term);
  };

  const paintItem = (node: HTMLElement, m: Media): void => {
    const img = q<HTMLImageElement>(node, 'img');
    const glyph = q(node, '.fc-mp-glyph');
    const badge = q(node, '.fc-mp-badge');
    if (node.dataset.kind !== m.kind) {
      node.dataset.kind = m.kind;
      glyph.innerHTML = icon(KIND_ICON[m.kind] ?? 'newFile', 20);
    }
    const solid = SOLID.has(m.kind);
    const cover = solid ? coverKey(m) : '';
    const want = solid && !cover ? '' : cover ? `${mediaThumbUrl(m.id, 192)}&c=${encodeURIComponent(cover)}` : mediaThumbUrl(m.id, 192);
    if (img.dataset.want !== want) {
      img.dataset.want = want;
      if (!want) {
        img.removeAttribute('src');
        setHidden(img, true);
      } else {
        img.onload = () => setHidden(img, false);
        img.onerror = () => setHidden(img, true);
        img.src = want;
      }
    }
    setText(q(node, '.fc-mp-name'), m.name);
    setAttr(node, 'title', m.name);
    setText(q(node, '.fc-mp-sub'), subText(m));
    setText(q(node, '.fc-mp-size'), bytesText(m.bytes));
    const tag = (m.kind === 'video' || m.kind === 'audio') && m.durationSec ? clock(m.durationSec) : '';
    setText(badge, tag);
    setHidden(badge, !tag);
    const on = selected.has(m.id);
    setClass(node, 'is-selected', on);
    setAttr(node, 'aria-selected', String(on));
    const plus = q(node, '.fc-mp-plus');
    const label = opts.addLabel ?? t('Add');
    setAttr(plus, 'aria-label', label);
    setAttr(plus, 'title', label);
  };

  const paintFoot = (): void => {
    const chosen = selected.size;
    let text = '';
    if (loadState === 'loading') text = t('Loading');
    else if (loadState === 'failed') text = t('The library could not be read.');
    else if (chosen) text = tn(chosen, '{n} selected', '{n} selected');
    else text = tn(shown.length, '{n} item', '{n} items');
    setText(count, text);
    setHidden(retry, loadState !== 'failed');
    setDisabled(delBtn, chosen === 0);
    let msg = '';
    if (loadState === 'ready' && shown.length === 0) msg = items.size === 0 ? (opts.emptyHint ?? t('Nothing in your library yet. Import files to begin.')) : t('Nothing matches.');
    setText(note, msg);
    setHidden(note, !msg);
  };

  const paintTools = (): void => {
    root.dataset.view = view;
    viewBtn.innerHTML = icon(view === 'grid' ? 'viewList' : 'viewGrid', 14);
    for (const b of chips) setClass(b, 'is-on', (b.dataset.group ?? '') === group);
    for (const b of sortBtns) {
      const on = b.dataset.sort === sortKey;
      setClass(b, 'is-on', on);
      const arrow = q(b, '.fc-mp-arrow');
      setText(arrow, on ? (sortDir === 1 ? '↑' : '↓') : '');
      setAttr(b, 'aria-pressed', String(on));
    }
  };

  const render = (): void => {
    shown = Array.from(items.values()).filter(allowed).sort(compare);
    for (const id of Array.from(selected)) if (!items.has(id)) selected.delete(id);
    patchList(list, shown, {
      key: (m) => m.id,
      create: (m) => {
        const node = el<HTMLElement>(ITEM());
        node.dataset.id = m.id;
        paintItem(node, m);
        return node;
      },
      update: paintItem,
    });
    paintTools();
    paintFoot();
  };

  const choose = (m: Media, e: MouseEvent): void => {
    const additive = e.ctrlKey || e.metaKey;
    if (e.shiftKey && anchor) {
      const a = shown.findIndex((x) => x.id === anchor);
      const b = shown.findIndex((x) => x.id === m.id);
      if (a >= 0 && b >= 0) {
        if (!additive) selected.clear();
        for (let i = Math.min(a, b); i <= Math.max(a, b); i++) selected.add(shown[i].id);
        render();
        return;
      }
    }
    if (additive) {
      if (selected.has(m.id)) selected.delete(m.id);
      else selected.add(m.id);
    } else {
      selected.clear();
      selected.add(m.id);
    }
    anchor = m.id;
    render();
  };

  const nodeOf = (target: EventTarget | null): { node: HTMLElement; m: Media } | null => {
    const node = target instanceof Element ? target.closest<HTMLElement>('.fc-mp-item') : null;
    const m = node?.dataset.id ? items.get(node.dataset.id) : undefined;
    return node && m ? { node, m } : null;
  };

  list.addEventListener('click', (e) => {
    const hit = nodeOf(e.target);
    if (!hit) return;
    if ((e.target as Element).closest('.fc-mp-plus')) {
      opts.onAdd([hit.m]);
      return;
    }
    choose(hit.m, e);
  });
  list.addEventListener('dblclick', (e) => {
    const hit = nodeOf(e.target);
    if (hit && !(e.target as Element).closest('.fc-mp-plus')) opts.onAdd([hit.m]);
  });
  list.addEventListener('dragstart', (e) => {
    const hit = nodeOf(e.target);
    if (!hit || !e.dataTransfer) {
      e.preventDefault();
      return;
    }
    if (!selected.has(hit.m.id)) {
      selected.clear();
      selected.add(hit.m.id);
      anchor = hit.m.id;
      render();
    }
    const ids = shown.filter((m) => selected.has(m.id)).map((m) => m.id);
    e.dataTransfer.setData(DROP_MIME, JSON.stringify({ ids }));
    e.dataTransfer.setData('text/plain', ids.length === 1 ? hit.m.name : tn(ids.length, '{n} file', '{n} files'));
    e.dataTransfer.effectAllowed = 'copy';
    root.classList.add('is-dragging');
  });
  list.addEventListener('dragend', () => root.classList.remove('is-dragging'));
  scroll.addEventListener('click', (e) => {
    if (e.target === scroll || e.target === list || e.target === note) {
      if (selected.size) {
        selected.clear();
        render();
      }
    }
  });
  scroll.addEventListener('keydown', (e) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && selected.size && !e.repeat) {
      e.preventDefault();
      void removeSelected();
    } else if ((e.key === 'a' || e.key === 'A') && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      for (const m of shown) selected.add(m.id);
      render();
    } else if (e.key === 'Enter' && selected.size) {
      e.preventDefault();
      opts.onAdd(shown.filter((m) => selected.has(m.id)));
    }
  });

  async function removeSelected(): Promise<void> {
    const ids = Array.from(selected);
    const done = await confirmAndDelete(ids);
    if (!done.length) return;
    for (const id of done) {
      items.delete(id);
      selected.delete(id);
    }
    render();
  }

  let timer = 0;
  find.addEventListener('input', () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      term = find.value.trim().toLowerCase();
      render();
    }, 120);
  });

  root.addEventListener('click', (e) => {
    const target = e.target instanceof Element ? e.target : null;
    if (!target) return;
    const act = target.closest<HTMLElement>('[data-act]')?.dataset.act;
    if (act === 'view') {
      view = view === 'grid' ? 'list' : 'grid';
      writePref(`${prefix}.view`, view);
      paintTools();
    } else if (act === 'import') {
      fileInput.click();
    } else if (act === 'delete') {
      void removeSelected();
    }
    const chip = target.closest<HTMLElement>('.fc-mp-chip');
    if (chip) {
      group = chip.dataset.group ?? '';
      render();
    }
    const sort = target.closest<HTMLElement>('.fc-mp-sortbtn');
    if (sort) {
      const k = sort.dataset.sort as MediaSortKey;
      if (k === sortKey) sortDir = sortDir === 1 ? -1 : 1;
      else {
        sortKey = k;
        sortDir = 1;
      }
      writePref(`${prefix}.sort`, sortKey);
      writePref(`${prefix}.dir`, sortDir === 1 ? 'asc' : 'desc');
      render();
    }
  });
  retry.addEventListener('click', () => void load());
  fileInput.addEventListener('change', () => {
    const files = Array.from(fileInput.files ?? []);
    fileInput.value = '';
    if (!files.length) return;
    if (opts.importFiles) void opts.importFiles(files);
    else void importMediaFiles(files);
  });

  async function load(): Promise<void> {
    const mine = ++run;
    loadState = 'loading';
    paintFoot();
    try {
      const fresh = new Map<string, Media>();
      await Promise.all(
        opts.kinds.map(async (kind) => {
          let offset = 0;
          for (;;) {
            const page = await listMedia({ kind, offset, limit: PAGE, sort: 'new' });
            for (const m of page.items) fresh.set(m.id, m);
            offset += page.items.length;
            if (!page.items.length || offset >= page.total || fresh.size >= CAP) break;
          }
        }),
      );
      if (mine !== run) return;
      items.clear();
      for (const [id, m] of fresh) items.set(id, m);
      loadState = 'ready';
    } catch (err) {
      if (mine !== run) return;
      loadState = 'failed';
      if (!(err instanceof ApiError)) console.error('[media-panel] load', err);
    }
    render();
  }

  const onChange = async (op: 'added' | 'removed' | 'changed', id: string): Promise<void> => {
    if (loadState !== 'ready') return;
    if (op === 'removed') {
      if (items.delete(id)) render();
      return;
    }
    try {
      const m = await getMedia(id);
      if (opts.kinds.includes(m.kind) && !m.hidden) items.set(id, m);
      else items.delete(id);
      render();
    } catch {
      return;
    }
  };

  paintTools();
  paintFoot();

  return {
    el: root,
    activate(): void {
      if (!offLibrary) {
        const offs = [onLibrary((ev) => void onChange(ev.op, ev.id)), onRegained(() => void load())];
        offLibrary = () => { for (const off of offs) off(); };
      }
      if (loadState === 'idle' || loadState === 'failed') void load();
    },
    selected: () => shown.filter((m) => selected.has(m.id)),
    destroy(): void {
      offLibrary?.();
      offLibrary = null;
      run++;
      window.clearTimeout(timer);
      root.remove();
    },
  };
}

export function reportAddFailure(message: string): void {
  toast(message, 'warning', { key: 'media-panel-add' });
}
