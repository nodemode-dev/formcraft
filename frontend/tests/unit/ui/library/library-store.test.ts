import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Folder, TagCount } from '@src/io/api-library';
import { deferred, makeFolder, makeMedia } from '../../_support/CF04';

const io = vi.hoisted(() => ({
  listFolders: vi.fn(),
  listTags: vi.fn(),
  collection: new Set<(ev: { kind: string; op: string; id: string }) => void>(),
  library: new Set<(ev: { op: string; id: string }) => void>(),
  connection: new Set<(s: string) => void>(),
}));

vi.mock('@src/io/api-library', () => ({ listFolders: io.listFolders, listTags: io.listTags }));
vi.mock('@src/io/events', () => ({
  onCollection: (fn: (ev: { kind: string; op: string; id: string }) => void) => {
    io.collection.add(fn);
    return () => io.collection.delete(fn);
  },
  onLibrary: (fn: (ev: { op: string; id: string }) => void) => {
    io.library.add(fn);
    return () => io.library.delete(fn);
  },
  onConnection: (fn: (s: string) => void) => {
    io.connection.add(fn);
    return () => io.connection.delete(fn);
  },
}));

type Mod = typeof import('@src/ui/library/library-store');

async function fresh(folders: Folder[] = [], tags: TagCount[] = []): Promise<Mod> {
  vi.resetModules();
  io.collection.clear();
  io.library.clear();
  io.connection.clear();
  io.listFolders.mockReset().mockResolvedValue(folders);
  io.listTags.mockReset().mockResolvedValue(tags);
  return import('@src/ui/library/library-store');
}

const ids = (list: Folder[]): string[] => list.map((f) => f.id);

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('batchGroups', () => {
  it('groups items of one job by position and drops single items and loose files', async () => {
    const { batchGroups } = await fresh();
    const items = [
      makeMedia({ id: 'a', jobId: 'j1' }),
      makeMedia({ id: 'b', jobId: null }),
      makeMedia({ id: 'c', jobId: 'j2' }),
      makeMedia({ id: 'd', jobId: 'j1' }),
      makeMedia({ id: 'e', jobId: 'j3' }),
      makeMedia({ id: 'f', jobId: 'j3' }),
    ];
    expect(batchGroups(items)).toEqual([
      { job: 'j1', members: [0, 3] },
      { job: 'j3', members: [4, 5] },
    ]);
    expect(batchGroups([])).toEqual([]);
  });
});

describe('loading', () => {
  it('loads folders and tags once and becomes ready', async () => {
    const m = await fresh([makeFolder('a')], [{ name: 'red', count: 2 }]);
    const change = vi.fn();
    m.library.on('change', change);
    expect(m.library.ready).toBe(false);
    await Promise.all([m.library.ensure(), m.library.ensure()]);
    expect(io.listFolders).toHaveBeenCalledTimes(1);
    expect(m.library.ready).toBe(true);
    expect(ids(m.library.folders)).toEqual(['a']);
    expect(m.library.tags).toEqual([{ name: 'red', count: 2 }]);
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('keeps the engine message on an engine error and retries on the next ensure', async () => {
    const m = await fresh();
    const { ApiError } = await import('@src/io/api');
    io.listFolders.mockRejectedValueOnce(new ApiError(500, 'boom', 'Engine said no'));
    await m.library.ensure();
    expect(m.library.error).toBe('Engine said no');
    expect(m.library.ready).toBe(false);
    await m.library.ensure();
    expect(m.library.error).toBe('');
    expect(m.library.ready).toBe(true);
  });

  it('uses a plain message for an unexpected error', async () => {
    const m = await fresh();
    io.listTags.mockRejectedValueOnce(new TypeError('x'));
    await m.library.ensure();
    expect(m.library.error).not.toBe('');
    expect(m.library.error).not.toBe('x');
  });
});

describe('folder tree', () => {
  const tree = (): Folder[] => [
    makeFolder('f10', { name: 'Shot 10' }),
    makeFolder('f2', { name: 'shot 2' }),
    makeFolder('star', { name: 'Zeta', starred: true }),
    makeFolder('kid', { name: 'Kid', parentId: 'f2' }),
    makeFolder('grand', { name: 'Grand', parentId: 'kid' }),
    makeFolder('orphan', { name: 'Alpha', parentId: 'missing' }),
  ];

  it('lists starred folders first, then by natural case blind name, with orphans at the top level', async () => {
    const m = await fresh(tree());
    await m.library.ensure();
    expect(ids(m.library.children(null))).toEqual(['star', 'orphan', 'f2', 'f10']);
    expect(ids(m.library.children('f2'))).toEqual(['kid']);
    expect(m.library.children('grand')).toEqual([]);
  });

  it('builds the path from the top folder down', async () => {
    const m = await fresh(tree());
    await m.library.ensure();
    expect(ids(m.library.path('grand'))).toEqual(['f2', 'kid', 'grand']);
    expect(m.library.path('nope')).toEqual([]);
  });

  it('stops walking a path or descendants at a cycle', async () => {
    const m = await fresh([makeFolder('a', { parentId: 'b' }), makeFolder('b', { parentId: 'a' })]);
    await m.library.ensure();
    expect(ids(m.library.path('a'))).toEqual(['b', 'a']);
    expect([...m.library.descendants('a')].sort()).toEqual(['a', 'b']);
  });

  it('collects every descendant but not the folder itself', async () => {
    const m = await fresh(tree());
    await m.library.ensure();
    expect([...m.library.descendants('f2')].sort()).toEqual(['grand', 'kid']);
    expect(m.library.descendants('f10').size).toBe(0);
  });

  it('flattens the tree in display order with depths', async () => {
    const m = await fresh(tree());
    await m.library.ensure();
    expect(m.library.flat().map((x) => `${x.folder.id}:${x.depth}`)).toEqual(['star:0', 'orphan:0', 'f2:0', 'kid:1', 'grand:2', 'f10:0']);
  });

  it('looks folders up by id and ignores empty ids', async () => {
    const m = await fresh(tree());
    await m.library.ensure();
    expect(m.library.folder('kid')?.name).toBe('Kid');
    expect(m.library.folder(null)).toBeUndefined();
    expect(m.library.folder('')).toBeUndefined();
  });

  it('replaces or adds a folder on upsert and announces it', async () => {
    const m = await fresh(tree());
    await m.library.ensure();
    const change = vi.fn();
    m.library.on('change', change);
    m.library.upsert(makeFolder('kid', { name: 'Renamed', parentId: 'f2' }));
    m.library.upsert(makeFolder('new', { parentId: 'kid' }));
    expect(m.library.folders).toHaveLength(7);
    expect(m.library.folder('kid')?.name).toBe('Renamed');
    expect(ids(m.library.children('kid'))).toEqual(['grand', 'new']);
    expect(change).toHaveBeenCalledTimes(2);
  });

  it('forgets a folder and lifts its direct children to the top level', async () => {
    const m = await fresh(tree());
    await m.library.ensure();
    const change = vi.fn();
    m.library.on('change', change);
    m.library.forget('f2');
    expect(m.library.folder('f2')).toBeUndefined();
    expect(m.library.folder('kid')?.parentId).toBeNull();
    expect(m.library.folder('grand')?.parentId).toBe('kid');
    m.library.forget('nope');
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('finds a tag by trimmed case blind name', async () => {
    const m = await fresh([], [{ name: 'Red', count: 1 }]);
    await m.library.ensure();
    expect(m.library.tagExists('  rED ')?.count).toBe(1);
    expect(m.library.tagExists('blue')).toBeUndefined();
  });
});

describe('refreshing', () => {
  it('does nothing before the first load', async () => {
    const m = await fresh();
    m.library.refreshFolders(0);
    m.library.refreshTags(0);
    await vi.runAllTimersAsync();
    expect(io.listFolders).not.toHaveBeenCalled();
    expect(io.listTags).not.toHaveBeenCalled();
  });

  it('coalesces folder events into one reload after a short delay', async () => {
    const m = await fresh([makeFolder('a')]);
    await m.library.ensure();
    io.listFolders.mockClear().mockResolvedValue([makeFolder('a'), makeFolder('b')]);
    for (const fn of io.collection) fn({ kind: 'folder', op: 'changed', id: 'a' });
    for (const fn of io.collection) fn({ kind: 'folder', op: 'changed', id: 'a' });
    await vi.advanceTimersByTimeAsync(100);
    expect(io.listFolders).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(io.listFolders).toHaveBeenCalledTimes(1);
    expect(ids(m.library.folders)).toEqual(['a', 'b']);
  });

  it('reloads tags for tag events and ignores other collections', async () => {
    const m = await fresh();
    await m.library.ensure();
    io.listFolders.mockClear();
    io.listTags.mockClear().mockResolvedValue([{ name: 'new', count: 1 }]);
    for (const fn of io.collection) fn({ kind: 'character', op: 'changed', id: 'x' });
    await vi.runAllTimersAsync();
    expect(io.listTags).not.toHaveBeenCalled();
    for (const fn of io.collection) fn({ kind: 'tag', op: 'added', id: 'x' });
    await vi.runAllTimersAsync();
    expect(io.listTags).toHaveBeenCalledTimes(1);
    expect(io.listFolders).not.toHaveBeenCalled();
    expect(m.library.tags).toEqual([{ name: 'new', count: 1 }]);
  });

  it('reloads counts for removed or changed media but not for added media', async () => {
    const m = await fresh();
    await m.library.ensure();
    io.listFolders.mockClear();
    io.listTags.mockClear();
    for (const fn of io.library) fn({ op: 'added', id: 'x' });
    await vi.runAllTimersAsync();
    expect(io.listFolders).not.toHaveBeenCalled();
    for (const fn of io.library) fn({ op: 'removed', id: 'x' });
    await vi.advanceTimersByTimeAsync(500);
    expect(io.listFolders).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(500);
    expect(io.listFolders).toHaveBeenCalledTimes(1);
    expect(io.listTags).toHaveBeenCalledTimes(1);
  });

  it('reloads both lists when the connection comes back after a loss only', async () => {
    const m = await fresh();
    await m.library.ensure();
    io.listFolders.mockClear();
    io.listTags.mockClear();
    for (const fn of io.connection) fn('open');
    await vi.runAllTimersAsync();
    expect(io.listFolders).not.toHaveBeenCalled();
    for (const fn of io.connection) fn('retrying');
    for (const fn of io.connection) fn('open');
    await vi.runAllTimersAsync();
    expect(io.listFolders).toHaveBeenCalledTimes(1);
    expect(io.listTags).toHaveBeenCalledTimes(1);
    for (const fn of io.connection) fn('open');
    await vi.runAllTimersAsync();
    expect(io.listFolders).toHaveBeenCalledTimes(1);
  });

  it('drops a slow reply that a newer reload has overtaken', async () => {
    const m = await fresh([makeFolder('start')]);
    await m.library.ensure();
    const slow = deferred<Folder[]>();
    const quick = deferred<Folder[]>();
    io.listFolders.mockReset().mockReturnValueOnce(slow.promise).mockReturnValueOnce(quick.promise);
    m.library.refreshFolders(0);
    await vi.advanceTimersByTimeAsync(0);
    m.library.refreshFolders(0);
    await vi.advanceTimersByTimeAsync(0);
    quick.resolve([makeFolder('new')]);
    await vi.advanceTimersByTimeAsync(0);
    slow.resolve([makeFolder('old')]);
    await vi.advanceTimersByTimeAsync(0);
    expect(ids(m.library.folders)).toEqual(['new']);
  });

  it('keeps the current lists when a reload fails', async () => {
    const m = await fresh([makeFolder('a')], [{ name: 't', count: 1 }]);
    await m.library.ensure();
    io.listFolders.mockRejectedValueOnce(new Error('down'));
    io.listTags.mockRejectedValueOnce(new Error('down'));
    m.library.refreshFolders(0);
    m.library.refreshTags(0);
    await vi.runAllTimersAsync();
    expect(ids(m.library.folders)).toEqual(['a']);
    expect(m.library.tags).toHaveLength(1);
  });
});
