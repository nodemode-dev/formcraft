import { getMedia, type Media, type MediaKind } from '../../io/api';
import { el, q, setHidden } from '../dom';
import { t } from '../i18n';
import { icon } from '../icons';
import { toast } from '../toasts';
import { DROP_MIME } from '../canvas/base/place';
import { createMediaPanel } from './media-panel';

export type DrawerHost = 'canvas' | 'board' | 'scene';

interface Wiring {
  kinds: MediaKind[];
  add(items: Media[], root: HTMLElement): Promise<void>;
  drop?(items: Media[], x: number, y: number): Promise<void>;
}

const centre = (root: HTMLElement): { x: number; y: number } => {
  const r = root.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

const WIRING: Record<DrawerHost, Wiring> = {
  canvas: {
    kinds: ['image', 'model'],
    async add(items) {
      const { canvasApi } = await import('../canvas/base/bridge');
      const ctx = await canvasApi();
      if (!ctx.store.base) {
        toast(t('Start a canvas page first.'), 'info', { key: 'canvas-drawer-empty' });
        return;
      }
      const place = await import('../canvas/base/place');
      const { placeModel } = await import('../canvas/model3d/place');
      const mid = { x: ctx.store.size.width / 2, y: ctx.store.size.height / 2 };
      await place.addCentred(ctx, items);
      for (const m of items) if (m.kind === 'model') await placeModel(ctx, m, mid);
    },
  },
  board: {
    kinds: ['image', 'video'],
    async add(items, root) {
      const { dropMediaOnBoard } = await import('../board');
      const c = centre(root);
      if (!(await dropMediaOnBoard(items, c.x, c.y))) toast(t('Open a board to add files.'), 'info', { key: 'board-drawer-empty' });
    },
    async drop(items, x, y) {
      const { dropMediaOnBoard } = await import('../board');
      if (!(await dropMediaOnBoard(items, x, y))) toast(t('Open a board to add files.'), 'info', { key: 'board-drawer-empty' });
    },
  },
  scene: {
    kinds: ['model', 'splat', 'image', 'video'],
    async add(items) {
      const { sceneApi } = await import('../scene/bridge');
      const ctx = await sceneApi();
      const { addMedia } = await import('../scene/presets/sources');
      addMedia(ctx, items);
    },
    async drop(items, x, y) {
      const { sceneApi } = await import('../scene/bridge');
      const ctx = await sceneApi();
      const [{ addMedia }, { spotUnder }] = await Promise.all([import('../scene/presets/sources'), import('../scene/presets/place')]);
      addMedia(ctx, items, spotUnder(ctx, x, y));
    },
  },
};

async function resolve(raw: string): Promise<Media[]> {
  let ids: string[] = [];
  try {
    const parsed: unknown = JSON.parse(raw);
    const list = Array.isArray(parsed) ? parsed : (parsed as { ids?: unknown })?.ids;
    if (Array.isArray(list)) ids = list.filter((x): x is string => typeof x === 'string');
  } catch {
    return [];
  }
  const out: Media[] = [];
  for (const id of ids) {
    try {
      out.push(await getMedia(id));
    } catch {
      continue;
    }
  }
  return out;
}

export function mountMediaDrawer(root: HTMLElement, host: DrawerHost): void {
  if (root.querySelector('.fc-md')) return;
  const wiring = WIRING[host];
  const drawer = el<HTMLElement>(
    `<div class="fc-md"><div class="fc-md-panel" hidden></div>` +
      `<button class="fc-md-toggle" type="button" aria-expanded="false">${icon('library', 14)}<span>${t('Media')}</span></button></div>`,
  );
  const holder = q(drawer, '.fc-md-panel');
  const toggle = q<HTMLButtonElement>(drawer, '.fc-md-toggle');
  const panel = createMediaPanel({
    kinds: wiring.kinds,
    storeKey: 'shared',
    addLabel: t('Add to the page'),
    onAdd: (items) => void wiring.add(items, root).catch((err) => console.error('[media-drawer] add', err)),
  });
  holder.appendChild(panel.el);
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open));
    setHidden(holder, !open);
    if (open) panel.activate();
  });
  if (wiring.drop) {
    const drop = wiring.drop;
    root.addEventListener('dragover', (e) => {
      if (e.dataTransfer && Array.from(e.dataTransfer.types).includes(DROP_MIME)) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    });
    root.addEventListener('drop', (e) => {
      const raw = e.dataTransfer?.getData(DROP_MIME);
      if (!raw) return;
      e.preventDefault();
      const { clientX, clientY } = e;
      void resolve(raw).then((items) => (items.length ? drop(items, clientX, clientY) : undefined)).catch((err) => console.error('[media-drawer] drop', err));
    });
  }
  const dock = host === 'canvas' ? root.querySelector<HTMLElement>(':scope > [data-slot="right"]') : host === 'board' ? root.querySelector<HTMLElement>('.fc-bd-top') : null;
  if (!dock) {
    root.appendChild(drawer);
    return;
  }
  drawer.dataset.dock = host;
  dock.insertBefore(drawer, dock.querySelector('.fc-bd-present'));
}
