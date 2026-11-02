import type { Item } from '../engine/board/doc';
import type { NewItem } from '../engine/board/store';
import { getMedia } from '../io/api';
import { itemFromMedia, parseWebUrl, hostOf } from '../ui/board/shell/media';
import { boardHandle } from './access';
import { ADDS, READ_ONLY, ToolError, arr, defineTools, int, json, obj, str } from './tool';

const MAX_ROWS = 300;

function row(i: Item): Record<string, unknown> {
  const out: Record<string, unknown> = { id: i.id, kind: i.kind };
  if (i.asset) out.media = i.asset.$media;
  if (i.kind === 'note' && i.text) out.text = i.text.slice(0, 200);
  if (i.kind === 'link') out.url = i.url;
  if (i.kind === 'colour') out.colour = i.colour;
  if (i.title) out.title = i.title;
  if (i.caption) out.caption = i.caption;
  if (i.tags.length) out.tags = i.tags;
  if (i.rating) out.rating = i.rating;
  if (i.section) out.section = i.section;
  return out;
}

export function registerBoardTools(): void {
  defineTools([
    {
      name: 'board_state',
      title: 'Read the board',
      description:
        'Summarise the open board in the Board studio: view (grid or canvas), sections, tags in use, the items (id, kind, media, note text, link, colour, tags, rating, section), the selection, the active filters and unsaved changes. Opens the Board studio when it is not open.',
      inputSchema: obj({}),
      annotations: READ_ONLY,
      studio: 'board',
      run: async () => {
        const { store } = await boardHandle();
        const items = store.items;
        return json({
          view: store.view,
          density: store.density,
          sections: store.sections.map((s) => ({ id: s.id, name: s.name, collapsed: s.collapsed })),
          tags: store.tags,
          itemCount: items.length,
          items: items.slice(0, MAX_ROWS).map(row),
          ...(items.length > MAX_ROWS ? { truncated: `Only the first ${MAX_ROWS} items are listed.` } : {}),
          selection: Array.from(store.selection),
          filters: { query: store.filters.query, tags: Array.from(store.filters.tags), minRating: store.filters.minRating },
          visible: store.visible().length,
          unsaved: store.dirty,
          canUndo: store.canUndo,
        });
      },
    },
    {
      name: 'board_add_items',
      title: 'Add items to the board',
      description:
        'Add items to the board in the grid: library pictures and clips by id, text notes, web link cards (http or https), and colour swatches. Optionally put them in a section (by id or name; a new name creates it) and tag them. Added items are selected.',
      inputSchema: obj(
        {
          mediaIds: arr(str('A library item id (image or video).'), 'Library items to add.', { maxItems: 100 }),
          notes: arr(str('Note text.', { maxLength: 20000 }), 'Text notes to add.', { maxItems: 50 }),
          links: arr(str('A web address starting with http:// or https://.'), 'Link cards to add.', { maxItems: 50 }),
          colours: arr(str('A hex colour such as #3366ff.'), 'Colour swatches to add.', { maxItems: 50 }),
          section: str('Section id or name to put the new items in. A name that does not exist creates the section.'),
          tags: arr(str('A tag.', { maxLength: 40 }), 'Tags to put on every new item.', { maxItems: 20 }),
          rating: int('Rating 0 to 5 for every new item.', { minimum: 0, maximum: 5 }),
        },
      ),
      annotations: ADDS,
      studio: 'board',
      run: async (args) => {
        const { store } = await boardHandle();
        const list: NewItem[] = [];
        const problems: string[] = [];
        for (const id of (args.mediaIds as string[] | undefined) ?? []) {
          try {
            const item = itemFromMedia(await getMedia(String(id)));
            if (item) list.push(item);
            else problems.push(`${id}: only pictures and clips can go on a board`);
          } catch {
            problems.push(`${id}: not found in the library`);
          }
        }
        for (const text of (args.notes as string[] | undefined) ?? []) list.push({ kind: 'note', text: String(text) });
        for (const url of (args.links as string[] | undefined) ?? []) {
          const u = parseWebUrl(String(url));
          if (u) list.push({ kind: 'link', url: u.href, title: hostOf(u.href) });
          else problems.push(`${url}: not an http or https address`);
        }
        for (const hex of (args.colours as string[] | undefined) ?? []) {
          if (/^#?[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(String(hex).trim())) list.push({ kind: 'colour', colour: String(hex).trim().startsWith('#') ? String(hex).trim() : `#${String(hex).trim()}` });
          else problems.push(`${hex}: not a hex colour`);
        }
        if (!list.length) throw new ToolError('nothing_added', problems.length ? `Nothing was added. ${problems.join('; ')}.` : 'Give mediaIds, notes, links or colours.');
        let section: string | null = null;
        if (typeof args.section === 'string' && args.section.trim()) {
          const wanted = args.section.trim();
          const found = store.sections.find((s) => s.id === wanted || s.name.toLowerCase() === wanted.toLowerCase());
          section = found ? found.id : store.addSection(wanted).id;
        }
        const tags = ((args.tags as string[] | undefined) ?? []).map(String);
        const rating = typeof args.rating === 'number' ? args.rating : 0;
        const made = store.addItems(list.map((n) => ({ ...n, ...(section ? { section } : {}), ...(tags.length ? { tags } : {}), ...(rating ? { rating } : {}) })));
        store.select(made.map((m) => m.id));
        return json({ added: made.map(row), ...(problems.length ? { skipped: problems } : {}) }, `Added ${made.length} item(s).`);
      },
    },
  ]);
}
