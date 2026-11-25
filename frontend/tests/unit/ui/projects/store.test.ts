import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  listProjects: vi.fn(),
  collection: null as null | ((e: { kind: string; op: string; id: string }) => void),
  connection: null as null | ((s: string) => void),
  connectionImmediate: undefined as boolean | undefined,
}));

vi.mock('@src/io/api-projects', () => ({ listProjects: h.listProjects }));
vi.mock('@src/io/events', () => ({
  onCollection: (fn: (e: { kind: string; op: string; id: string }) => void) => {
    h.collection = fn;
    return () => undefined;
  },
  onConnection: (fn: (s: string) => void, immediate?: boolean) => {
    h.connection = fn;
    h.connectionImmediate = immediate;
    return () => undefined;
  },
}));

const project = (id: string, extra: Record<string, unknown> = {}): any => ({
  id,
  kind: 'scene',
  name: `Project ${id}`,
  createdAt: '2024-01-01T00:00:00Z',
  updatedAt: '2024-01-02T00:00:00Z',
  ...extra,
});

async function fresh() {
  vi.resetModules();
  const mod = await import('@src/ui/projects/store');
  const { ApiError } = await import('@src/io/api');
  return { ...mod, ApiError };
}

beforeEach(() => {
  vi.useFakeTimers();
  h.listProjects.mockReset();
  h.collection = null;
  h.connection = null;
  h.connectionImmediate = undefined;
});

afterEach(() => {
  vi.useRealTimers();
});

describe('summaryOf', () => {
  it('keeps only the summary fields and fills missing optionals with null', async () => {
    const { summaryOf } = await fresh();
    const out = summaryOf({ ...project('a'), doc: { big: true }, extra: 1 } as any);
    expect(out).toEqual({
      id: 'a',
      kind: 'scene',
      name: 'Project a',
      coverId: null,
      filePath: null,
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: '2024-01-02T00:00:00Z',
      openedAt: null,
    });
  });

  it('keeps cover, file path and opened time when present', async () => {
    const { summaryOf } = await fresh();
    const out = summaryOf(project('a', { coverId: 'c1', filePath: '/p.fc', openedAt: '2024-02-01T00:00:00Z' }));
    expect(out).toMatchObject({ coverId: 'c1', filePath: '/p.fc', openedAt: '2024-02-01T00:00:00Z' });
  });
});

describe('projectStore loading', () => {
  it('starts idle and empty', async () => {
    const { projectStore } = await fresh();
    expect(projectStore.state).toBe('idle');
    expect(projectStore.entries()).toEqual([]);
  });

  it('loads on start, becomes ready and notifies listeners', async () => {
    h.listProjects.mockResolvedValue({ projects: [project('a'), project('b')] });
    const { projectStore } = await fresh();
    const seen = vi.fn();
    projectStore.on(seen);
    projectStore.start();
    expect(projectStore.state).toBe('loading');
    await vi.advanceTimersByTimeAsync(0);
    expect(projectStore.state).toBe('ready');
    expect(projectStore.entries().map((p) => p.id)).toEqual(['a', 'b']);
    expect(projectStore.get('b')?.name).toBe('Project b');
    expect(projectStore.get('zzz')).toBeUndefined();
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it('starts only once', async () => {
    h.listProjects.mockResolvedValue({ projects: [] });
    const { projectStore } = await fresh();
    projectStore.start();
    projectStore.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(h.listProjects).toHaveBeenCalledTimes(1);
  });

  it('shows the api message when the first load fails', async () => {
    const { projectStore, ApiError } = await fresh();
    h.listProjects.mockRejectedValue(new ApiError(500, 'db', 'Database is down'));
    projectStore.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(projectStore.state).toBe('error');
    expect(projectStore.error).toBe('Database is down');
  });

  it('uses a generic message for a non api failure', async () => {
    h.listProjects.mockRejectedValue(new Error('network'));
    const { projectStore } = await fresh();
    projectStore.start();
    await vi.advanceTimersByTimeAsync(0);
    expect(projectStore.state).toBe('error');
    expect(projectStore.error.length).toBeGreaterThan(0);
    expect(projectStore.error).not.toBe('network');
  });

  it('keeps the earlier list and ready state when a later reload fails', async () => {
    h.listProjects.mockResolvedValueOnce({ projects: [project('a')] });
    const { projectStore, ApiError } = await fresh();
    projectStore.start();
    await vi.advanceTimersByTimeAsync(0);
    h.listProjects.mockRejectedValueOnce(new ApiError(500, 'x', 'Later failure'));
    await projectStore.load();
    expect(projectStore.state).toBe('ready');
    expect(projectStore.entries().map((p) => p.id)).toEqual(['a']);
    expect(projectStore.error).toBe('Later failure');
  });

  it('clears the error after a successful reload', async () => {
    const { projectStore, ApiError } = await fresh();
    h.listProjects.mockRejectedValueOnce(new ApiError(500, 'x', 'bad'));
    await projectStore.load();
    expect(projectStore.state).toBe('error');
    h.listProjects.mockResolvedValueOnce({ projects: [project('a')] });
    await projectStore.load();
    expect(projectStore.state).toBe('ready');
    expect(projectStore.error).toBe('');
  });

  it('runs a queued reload after one in flight finishes', async () => {
    let release: (v: { projects: unknown[] }) => void = () => undefined;
    h.listProjects.mockReturnValueOnce(new Promise((r) => (release = r)));
    h.listProjects.mockResolvedValue({ projects: [project('late')] });
    const { projectStore } = await fresh();
    const first = projectStore.load();
    await projectStore.load();
    expect(h.listProjects).toHaveBeenCalledTimes(1);
    release({ projects: [project('early')] });
    await first;
    await vi.advanceTimersByTimeAsync(300);
    expect(h.listProjects).toHaveBeenCalledTimes(2);
    expect(projectStore.entries().map((p) => p.id)).toEqual(['late']);
  });
});

describe('projectStore events', () => {
  async function started(list = [project('a'), project('b')]) {
    h.listProjects.mockResolvedValue({ projects: list });
    const mod = await fresh();
    mod.projectStore.start();
    await vi.advanceTimersByTimeAsync(0);
    h.listProjects.mockClear();
    return mod.projectStore;
  }

  it('removes a project at once when the engine says it was removed', async () => {
    const store = await started();
    const seen = vi.fn();
    store.on(seen);
    h.collection?.({ kind: 'project', op: 'removed', id: 'a' });
    expect(store.entries().map((p) => p.id)).toEqual(['b']);
    expect(seen).toHaveBeenCalledTimes(1);
    expect(h.listProjects).not.toHaveBeenCalled();
  });

  it('ignores events about other collections', async () => {
    const store = await started();
    h.collection?.({ kind: 'folder', op: 'removed', id: 'a' });
    h.collection?.({ kind: 'tag', op: 'changed', id: 'a' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(store.entries()).toHaveLength(2);
    expect(h.listProjects).not.toHaveBeenCalled();
  });

  it('reloads once after a burst of changes', async () => {
    const store = await started();
    h.collection?.({ kind: 'project', op: 'added', id: 'c' });
    h.collection?.({ kind: 'project', op: 'changed', id: 'a' });
    h.collection?.({ kind: 'project', op: 'changed', id: 'b' });
    await vi.advanceTimersByTimeAsync(299);
    expect(h.listProjects).not.toHaveBeenCalled();
    h.listProjects.mockResolvedValue({ projects: [project('c'), project('a'), project('b')] });
    await vi.advanceTimersByTimeAsync(1);
    expect(h.listProjects).toHaveBeenCalledTimes(1);
    expect(store.entries().map((p) => p.id)).toEqual(['c', 'a', 'b']);
  });

  it('defers a reload while nobody is watching and runs it when watching resumes', async () => {
    const store = await started();
    store.watching(false);
    h.collection?.({ kind: 'project', op: 'added', id: 'c' });
    await vi.advanceTimersByTimeAsync(2000);
    expect(h.listProjects).not.toHaveBeenCalled();
    h.listProjects.mockResolvedValue({ projects: [project('c')] });
    store.watching(true);
    await vi.advanceTimersByTimeAsync(300);
    expect(h.listProjects).toHaveBeenCalledTimes(1);
    expect(store.entries().map((p) => p.id)).toEqual(['c']);
  });

  it('does not reload on resume when nothing changed meanwhile', async () => {
    const store = await started();
    store.watching(false);
    store.watching(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.listProjects).not.toHaveBeenCalled();
  });

  it('still drops a removed project while not watching', async () => {
    const store = await started();
    store.watching(false);
    h.collection?.({ kind: 'project', op: 'removed', id: 'b' });
    expect(store.entries().map((p) => p.id)).toEqual(['a']);
  });

  it('reloads when the connection returns after being lost', async () => {
    await started();
    expect(h.connectionImmediate).toBe(false);
    h.connection?.('open');
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.listProjects).not.toHaveBeenCalled();
    h.connection?.('retrying');
    h.connection?.('open');
    await vi.advanceTimersByTimeAsync(300);
    expect(h.listProjects).toHaveBeenCalledTimes(1);
    h.connection?.('open');
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.listProjects).toHaveBeenCalledTimes(1);
  });
});

describe('projectStore upsert and remove', () => {
  it('puts an upserted project first and replaces an older copy', async () => {
    const { projectStore } = await fresh();
    const seen = vi.fn();
    projectStore.on(seen);
    projectStore.upsert(project('a'));
    projectStore.upsert(project('b'));
    projectStore.upsert(project('a', { name: 'Renamed' }));
    expect(projectStore.entries().map((p) => p.id)).toEqual(['a', 'b']);
    expect(projectStore.get('a')?.name).toBe('Renamed');
    expect(seen).toHaveBeenCalledTimes(3);
  });

  it('stores a trimmed summary of an upserted project', async () => {
    const { projectStore } = await fresh();
    projectStore.upsert({ ...project('a'), doc: { secret: 1 } });
    expect(projectStore.get('a')).not.toHaveProperty('doc');
    expect(projectStore.get('a')?.coverId).toBeNull();
  });

  it('does nothing when removing an unknown id', async () => {
    const { projectStore } = await fresh();
    const seen = vi.fn();
    projectStore.upsert(project('a'));
    projectStore.on(seen);
    projectStore.remove('zzz');
    expect(seen).not.toHaveBeenCalled();
    expect(projectStore.entries()).toHaveLength(1);
  });

  it('stops notifying a listener after it unsubscribes', async () => {
    const { projectStore } = await fresh();
    const seen = vi.fn();
    const off = projectStore.on(seen);
    projectStore.upsert(project('a'));
    off();
    projectStore.upsert(project('b'));
    expect(seen).toHaveBeenCalledTimes(1);
  });
});
