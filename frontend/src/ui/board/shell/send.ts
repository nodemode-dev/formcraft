import type { BoardStore } from '../../../engine/board/store';
import { downloadBatch, getMedia, mediaFileUrl, type Media } from '../../../io/api';
import { applies, runResultAction, type ResultAction } from '../../feed/result-actions';
import { t, tn } from '../../i18n';
import { browserSave, folderOf, pickOutputFolder, revealAction } from '../../output-files';
import { bridge } from '../../android';
import { inDesktop } from '../../prefs';
import { saveManyOnAndroid } from '../../save-media';
import { toast } from '../../toasts';
import { paletteOf } from '../inspector/palette';
import { storeZip, type ZipEntry } from './zip';

export type SendTarget = 'canvas' | 'scene' | 'edit';

const ACTION: Record<SendTarget, ResultAction> = { canvas: 'add-to-canvas', scene: 'open-scene', edit: 'add-to-edit' };
const LABEL: Record<SendTarget, string> = { canvas: 'Canvas', scene: 'Scene', edit: 'Edit' };
const KEY = 'board-send';

function nodeMedia(store: BoardStore, only: ReadonlySet<string> | null): string[] {
  const keep = new Set(only ?? []);
  if (only) {
    let grew = true;
    while (grew) {
      grew = false;
      for (const n of store.nodes) if (n.parent && keep.has(n.parent) && !keep.has(n.id)) {
        keep.add(n.id);
        grew = true;
      }
    }
  }
  return store.nodes.filter((n) => (!only || keep.has(n.id)) && n.asset).map((n) => (n.asset as { $media: string }).$media);
}

export function selectedMedia(store: BoardStore): string[] {
  const ids = store.view === 'canvas'
    ? nodeMedia(store, store.nodeSelection)
    : Array.from(store.selection, (id) => store.item(id)?.asset?.$media).filter((x): x is string => !!x);
  return Array.from(new Set(ids));
}

export function allMedia(store: BoardStore): string[] {
  const ids = [...store.items.map((i) => i.asset?.$media).filter((x): x is string => !!x), ...nodeMedia(store, null)];
  return Array.from(new Set(ids));
}

async function fetchAll(ids: readonly string[]): Promise<Media[]> {
  const got = await Promise.all(ids.map((id) => getMedia(id).catch(() => null)));
  return got.filter((m): m is Media => !!m);
}

export async function sendTo(store: BoardStore, target: SendTarget): Promise<void> {
  const ids = selectedMedia(store);
  if (!ids.length) {
    toast(t('Select pictures or clips on the board first.'), 'info', { key: KEY });
    return;
  }
  const list = (await fetchAll(ids)).filter((m) => applies(ACTION[target], m));
  if (!list.length) {
    toast(t('None of the selected items can be sent to {studio}.').replace('{studio}', t(LABEL[target])), 'info', { key: KEY });
    return;
  }
  for (const m of list) await runResultAction(ACTION[target], m);
  if (list.length < ids.length) toast(tn(ids.length - list.length, '{n} item was skipped.', '{n} items were skipped.'), 'info', { key: KEY });
}

function fileName(m: Media, taken: Set<string>): string {
  const base = (m.name || m.id).replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').slice(0, 120) || m.id;
  const dot = base.lastIndexOf('.');
  const stem = dot > 0 ? base.slice(0, dot) : base;
  const ext = dot > 0 ? base.slice(dot) : '';
  let name = base;
  for (let n = 1; taken.has(name.toLowerCase()); n++) name = `${stem}_${n}${ext}`;
  taken.add(name.toLowerCase());
  return name;
}

export async function exportAllMedia(store: BoardStore, boardName: string): Promise<void> {
  const ids = allMedia(store);
  if (!ids.length) {
    toast(t('This board has no pictures or clips to export.'), 'info', { key: KEY });
    return;
  }
  if (bridge()) {
    await saveManyOnAndroid(ids, boardName || 'board', KEY);
    return;
  }
  if (inDesktop()) {
    let dir: string | null = null;
    try {
      dir = await pickOutputFolder(t('Choose a folder for the board media'));
    } catch {
      dir = null;
    }
    if (!dir) return;
    toast(tn(ids.length, 'Saving {n} file...', 'Saving {n} files...'), 'info', { key: KEY });
    try {
      const res = await downloadBatch(ids, dir);
      if (res.jobId !== undefined) {
        toast(tn(ids.length, 'Saving {n} file in the background.', 'Saving {n} files in the background.'), 'info', { key: KEY });
        return;
      }
      const saved = res.saved ?? [];
      const failed = res.failed ?? [];
      const folder = saved.length ? folderOf(saved[0].path) : dir;
      toast(
        failed.length
          ? t('Saved {saved} of {total} files.').replace('{saved}', String(saved.length)).replace('{total}', String(saved.length + failed.length))
          : tn(saved.length, 'Saved {n} file to {folder}', 'Saved {n} files to {folder}').replace('{folder}', folder),
        failed.length ? 'warning' : 'success',
        { key: KEY, actions: revealAction(folder) },
      );
    } catch {
      toast(t('No files were saved.'), 'error', { key: KEY });
    }
    return;
  }
  toast(tn(ids.length, 'Saving {n} file...', 'Saving {n} files...'), 'info', { key: KEY });
  const list = await fetchAll(ids);
  const taken = new Set<string>();
  const entries: ZipEntry[] = [];
  for (const m of list) {
    try {
      const res = await fetch(mediaFileUrl(m.id));
      if (!res.ok) continue;
      entries.push({ name: fileName(m, taken), data: new Uint8Array(await res.arrayBuffer()) });
    } catch {
      continue;
    }
  }
  if (!entries.length) {
    toast(t('No files were saved.'), 'error', { key: KEY });
    return;
  }
  const zipName = `${(boardName || 'board').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || 'board'}.zip`;
  const url = URL.createObjectURL(storeZip(entries));
  browserSave(url, zipName);
  window.setTimeout(() => URL.revokeObjectURL(url), 60000);
  toast(t('Your browser is downloading {name}').replace('{name}', zipName), entries.length < ids.length ? 'warning' : 'success', { key: KEY });
}

export async function extractPalettes(store: BoardStore): Promise<number> {
  const sources = store.view === 'canvas'
    ? store.nodes.filter((n) => store.nodeSelection.has(n.id) && n.kind === 'image' && n.asset).map((n) => ({ media: (n.asset as { $media: string }).$media, section: null as string | null }))
    : Array.from(store.selection, (id) => store.item(id))
        .filter((i): i is NonNullable<typeof i> => !!i && i.kind === 'image' && !!i.asset)
        .map((i) => ({ media: (i.asset as { $media: string }).$media, section: i.section }));
  if (!sources.length) {
    toast(t('Select one or more pictures to read their colours.'), 'info', { key: 'board-palette' });
    return 0;
  }
  const have = new Set(store.items.filter((i) => i.kind === 'colour').map((i) => i.colour.toUpperCase()));
  const add: Array<{ kind: 'colour'; colour: string; section: string | null }> = [];
  for (const s of sources) {
    for (const hex of (await paletteOf(s.media)) ?? []) {
      if (have.has(hex.toUpperCase())) continue;
      have.add(hex.toUpperCase());
      add.push({ kind: 'colour', colour: hex, section: s.section });
    }
  }
  if (!add.length) {
    toast(t('No new colours were found.'), 'info', { key: 'board-palette' });
    return 0;
  }
  store.addItems(add);
  toast(tn(add.length, 'Added {n} colour swatch to the board.', 'Added {n} colour swatches to the board.'), 'success', { key: 'board-palette' });
  return add.length;
}
