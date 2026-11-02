import { frameTicks, snapToFrame } from '../../../engine/edit/time';
import { currentScene } from '../../../engine/edit/tracks';
import type { Bookmark } from '../../../engine/edit/types';
import { el as html, setClass, setStyleVar, setTitle } from '../../dom';
import { patchKeyed } from './keyed';
import { t } from '../../i18n';
import { trackPointer, openPopover, anchorOf, type Core } from './core';
import { DRAG_PX, clamp } from './model';
import { placeBookmark } from './ops';
import { candidates, snapPoints } from './snapping';

export const BOOKMARK_COLOURS = ['#fb923c', '#facc15', '#4ade80', '#2dd4bf', '#60a5fa', '#a78bfa', '#f472b6', '#f87171'];

export interface BookmarkRow {
  paint(): void;
  edit(id: string, anchor: HTMLElement): void;
}

export function createBookmarks(core: Core, host: HTMLElement): BookmarkRow {
  const inner = html<HTMLElement>('<div class="fc-etl-bm-inner"></div>');
  host.appendChild(inner);
  let stamp = '';
  let last: readonly Bookmark[] | null = null;

  const paint = (): void => {
    const sc = currentScene(core.store.doc);
    const ppt = core.geo.ppt;
    const key = `${core.geo.version}|${core.scrollX()}`;
    setStyleVar(inner, 'transform', `translateX(${-core.scrollX()}px)`);
    if (stamp === key && last === sc.bookmarks) return;
    stamp = key;
    last = sc.bookmarks;
    patchKeyed(inner, sc.bookmarks, {
      key: (b) => b.id,
      create: () => html<HTMLElement>('<div class="fc-etl-bm"><i class="fc-etl-bm-band"></i><i class="fc-etl-bm-pin"></i></div>'),
      update: (node, b) => {
        setStyleVar(node, 'left', `${Math.round(b.t * ppt)}px`);
        setStyleVar(node, '--bm', b.color || 'var(--accent-color)');
        setStyleVar(node.firstElementChild as HTMLElement, 'width', `${Math.round(b.duration * ppt)}px`);
        setClass(node, 'has-band', b.duration > 0);
        setTitle(node, b.note);
      },
    });
  };

  const drag = (e: PointerEvent, b: Bookmark, node: HTMLElement): void => {
    const x0 = e.clientX;
    const sc = currentScene(core.store.doc);
    const cands = candidates(sc, core.playhead(), new Set(), b.id);
    let g: ReturnType<typeof core.store.begin> | null = null;
    let to = b.t;
    const originX = core.scrollX();
    const compute = (ev: PointerEvent): void => {
      const dx = ev.clientX - x0 + (core.scrollX() - originX);
      let t = snapToFrame(Math.max(0, b.t + dx / core.geo.ppt), core.store.doc.fps);
      if (core.store.doc.view.snapping && !ev.shiftKey) {
        const hit = snapPoints([t], cands, core.geo.ppt);
        if (hit) t = snapToFrame(Math.max(0, hit.at), core.store.doc.fps);
        core.showSnap(hit ? hit.at : null);
      } else core.showSnap(null);
      to = t;
      g?.preview((d) => placeBookmark(d, b.id, t));
    };
    trackPointer(core, e, {
      move(ev) {
        if (!g) {
          if (Math.abs(ev.clientX - x0) < DRAG_PX) return;
          g = core.store.begin('Move bookmark');
          node.classList.add('is-dragging');
        }
        compute(ev);
      },
      end() {
        core.showSnap(null);
        node.classList.remove('is-dragging');
        if (!g) {
          core.seek(b.t);
          return;
        }
        g.abort();
        if (to !== b.t) core.store.moveBookmark(b.id, to);
      },
      cancel() {
        core.showSnap(null);
        node.classList.remove('is-dragging');
        g?.abort();
      },
    });
  };

  inner.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const node = (e.target as HTMLElement).closest<HTMLElement>('.fc-etl-bm');
    if (!node) return;
    const id = node.dataset.key as string;
    const b = currentScene(core.store.doc).bookmarks.find((x) => x.id === id);
    if (!b) return;
    e.preventDefault();
    e.stopPropagation();
    drag(e, b, node);
  });
  inner.addEventListener('dblclick', (e) => {
    const node = (e.target as HTMLElement).closest<HTMLElement>('.fc-etl-bm');
    if (node) edit(node.dataset.key as string, node);
  });
  host.addEventListener('pointerdown', (e) => {
    if (e.button === 0 && e.target === host) {
      const x = core.point(e).x;
      core.seek(snapToFrame(clamp(core.geo.t(x), 0, Math.max(0, core.store.duration())), core.store.doc.fps));
    }
  });

  function edit(id: string, anchor: HTMLElement): void {
    const b = currentScene(core.store.doc).bookmarks.find((x) => x.id === id);
    if (!b) return;
    const fps = core.store.doc.fps;
    const ft = frameTicks(fps);
    const pop = html<HTMLElement>(
      `<div class="fc-etl-bme"><label>${t('Note')}<textarea rows="3" maxlength="400"></textarea></label><div class="fc-etl-bme-row"><span>${t('Colour')}</span><div class="fc-etl-bme-sw"></div><button type="button" class="fc-etl-link" data-act="reset">${t('Reset')}</button></div><label class="fc-etl-bme-row">${t('Length in frames')}<input type="number" min="0" step="1"></label><div class="fc-etl-bme-foot"><button type="button" class="fc-etl-link is-danger" data-act="delete">${t('Delete')}</button></div></div>`,
    );
    const note = pop.querySelector('textarea') as HTMLTextAreaElement;
    const frames = pop.querySelector('input') as HTMLInputElement;
    const sw = pop.querySelector('.fc-etl-bme-sw') as HTMLElement;
    note.value = b.note;
    frames.value = String(Math.round(b.duration / ft));
    for (const c of BOOKMARK_COLOURS) {
      const s = html<HTMLButtonElement>(`<button type="button" class="fc-etl-swatch" data-c="${c}" aria-label="${c}"></button>`);
      s.style.setProperty('--sw', c);
      sw.appendChild(s);
    }
    const mark = (): void => {
      const cur = currentScene(core.store.doc).bookmarks.find((x) => x.id === id);
      for (const s of Array.from(sw.children) as HTMLElement[]) setClass(s, 'is-on', !!cur && cur.color === s.dataset.c);
    };
    mark();
    note.addEventListener('change', () => core.store.patchBookmark(id, { note: note.value }));
    frames.addEventListener('change', () => {
      const n = Math.max(0, Math.round(Number(frames.value) || 0));
      frames.value = String(n);
      core.store.patchBookmark(id, { duration: n * ft });
    });
    pop.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const s = target.closest<HTMLElement>('.fc-etl-swatch');
      if (s) {
        core.store.patchBookmark(id, { color: s.dataset.c as string });
        mark();
        return;
      }
      const act = target.closest<HTMLElement>('[data-act]')?.dataset.act;
      if (act === 'reset') {
        core.store.patchBookmark(id, { color: '' });
        mark();
      } else if (act === 'delete') {
        core.store.removeBookmark(id);
        handle.close();
      }
    });
    pop.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && e.target === frames) (e.target as HTMLElement).blur();
    });
    const handle = openPopover(pop, anchorOf(anchor.getBoundingClientRect()), () => {
      const cur = currentScene(core.store.doc).bookmarks.find((x) => x.id === id);
      if (cur && cur.note !== note.value) core.store.patchBookmark(id, { note: note.value });
    });
    note.focus();
  }

  return { paint, edit };
}
