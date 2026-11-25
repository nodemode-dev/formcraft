import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  createProject: vi.fn(),
  exportProject: vi.fn(),
  getProject: vi.fn(),
  listProjects: vi.fn(),
  patchProject: vi.fn(),
  saveProject: vi.fn(),
}));
const toasts = vi.hoisted(() => ({ toast: vi.fn() }));

vi.mock('@src/io/api-projects', () => api);
vi.mock('@src/ui/toasts', () => toasts);

import { ApiError } from '@src/io/api';
import type { Shot } from '@src/ui/tools/storyboard/model';
import { DEFAULT_NAME, LAST_KEY, Session, readLast } from '@src/ui/tools/storyboard/session';
import { Store } from '@src/ui/tools/storyboard/store';

const MEDIA = 'c'.repeat(32);
const shot = (id: string, duration = 2): Shot => ({ id, title: '', dialogue: '', action: '', notes: '', duration, image: null });

function setup(): { store: Store; session: Session } {
  const store = new Store();
  store.load([], null);
  return { store, session: new Session(store) };
}

const project = (over: Record<string, unknown> = {}) => ({
  id: 'p1',
  kind: 'storyboard',
  name: 'My board',
  coverId: null,
  doc: { shots: [{ id: 'a', duration: 2 }, { id: 'b', duration: 3 }], selected: 'b' },
  ...over,
});

describe('Session', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    api.createProject.mockImplementation(async (body: { name: string }) => ({ id: 'new1', name: body.name }));
    api.saveProject.mockResolvedValue({});
    api.patchProject.mockResolvedValue({});
    api.exportProject.mockResolvedValue({ path: '/tmp/out.fcproj' });
    api.listProjects.mockResolvedValue({ projects: [] });
  });

  afterEach(() => {
    vi.useRealTimers();
    Object.values(api).forEach((f) => f.mockReset());
    toasts.toast.mockReset();
  });

  it('starts as a new unsaved document', () => {
    const { session } = setup();
    expect(session.state).toBe('new');
    expect(session.id).toBeNull();
    expect(session.name).toBe(DEFAULT_NAME);
  });

  it('stays new when the empty storyboard becomes dirty', () => {
    const { store, session } = setup();
    store.setText('x', 'title', 'y');
    expect(session.state).toBe('new');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('turns dirty on the first edit and saves after the delay by creating a project', async () => {
    const { store, session } = setup();
    store.addShot();
    expect(session.state).toBe('dirty');
    expect(api.createProject).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    expect(api.createProject).toHaveBeenCalledTimes(1);
    const body = api.createProject.mock.calls[0][0];
    expect(body.kind).toBe('storyboard');
    expect(body.name).toBe(DEFAULT_NAME);
    expect(body.doc.shots).toHaveLength(1);
    expect(session.id).toBe('new1');
    expect(session.state).toBe('saved');
    expect(readLast()).toBe('new1');
  });

  it('saves an existing project with saveProject and sends the current name and doc', async () => {
    const { store, session } = setup();
    api.getProject.mockResolvedValue(project());
    await session.load('p1');
    store.setText('a', 'title', 'Opening');
    await session.save();
    expect(api.saveProject).toHaveBeenCalledTimes(1);
    const [id, body] = api.saveProject.mock.calls[0];
    expect(id).toBe('p1');
    expect(body.doc.shots[0].title).toBe('Opening');
    expect(session.state).toBe('saved');
  });

  it('does not save again when nothing changed since the last save', async () => {
    const { store, session } = setup();
    api.getProject.mockResolvedValue(project());
    await session.load('p1');
    store.setText('a', 'title', 'x');
    await session.save();
    await session.save();
    expect(api.saveProject).toHaveBeenCalledTimes(1);
  });

  it('restarts the delay on each edit but forces a save after the maximum wait', async () => {
    const { store, session } = setup();
    api.getProject.mockResolvedValue(project());
    await session.load('p1');
    await vi.advanceTimersByTimeAsync(10);
    for (let i = 0; i < 5; i++) {
      store.setText('a', 'title', `v${i}`);
      await vi.advanceTimersByTimeAsync(900);
    }
    expect(api.saveProject).not.toHaveBeenCalled();
    store.setText('a', 'title', 'v5');
    await vi.advanceTimersByTimeAsync(600);
    expect(api.saveProject).toHaveBeenCalledTimes(1);
    expect(session.state).toBe('saved');
  });

  it('saves a rename even when nothing else changed', async () => {
    const { session } = setup();
    api.getProject.mockResolvedValue(project());
    await session.load('p1');
    session.rename('  Renamed  ');
    expect(session.name).toBe('Renamed');
    await session.save();
    expect(api.saveProject.mock.calls[0][1].name).toBe('Renamed');
  });

  it('ignores blank or unchanged renames and truncates long names', () => {
    const { session } = setup();
    const changes = vi.fn();
    session.on(changes);
    session.rename('   ');
    session.rename(DEFAULT_NAME);
    expect(changes).not.toHaveBeenCalled();
    session.rename('n'.repeat(300));
    expect(session.name).toHaveLength(120);
    expect(changes).toHaveBeenCalled();
  });

  it('creates a project for a renamed empty document', async () => {
    const { session } = setup();
    session.rename('Only a name');
    await vi.advanceTimersByTimeAsync(0);
    await session.save();
    expect(api.createProject.mock.calls[0][0].name).toBe('Only a name');
    expect(session.id).toBe('new1');
  });

  it('loads a project, adopts its doc and remembers it as the last one', async () => {
    const { store, session } = setup();
    api.getProject.mockResolvedValue(project());
    await session.load('p1');
    expect(session.id).toBe('p1');
    expect(session.name).toBe('My board');
    expect(session.state).toBe('saved');
    expect(store.shots.map((s) => s.id)).toEqual(['a', 'b']);
    expect(store.selectedId).toBe('b');
    expect(localStorage.getItem(LAST_KEY)).toBe('p1');
    expect(api.patchProject).toHaveBeenCalledWith('p1', { opened: true });
  });

  it('uses the default name for a project without one', async () => {
    const { session } = setup();
    api.getProject.mockResolvedValue(project({ name: '' }));
    await session.load('p1');
    expect(session.name).toBe(DEFAULT_NAME);
  });

  it('refuses to load a project of another kind and leaves the session alone', async () => {
    const { store, session } = setup();
    api.getProject.mockResolvedValue(project({ kind: 'canvas' }));
    await expect(session.load('p1')).rejects.toMatchObject({ code: 'wrong_kind' });
    expect(session.id).toBeNull();
    expect(store.shots).toHaveLength(0);
  });

  it('survives a failing open notification', async () => {
    const { session } = setup();
    api.getProject.mockResolvedValue(project());
    api.patchProject.mockRejectedValue(new Error('offline'));
    await expect(session.load('p1')).resolves.toBeUndefined();
    expect(session.state).toBe('saved');
  });

  it('flushes pending edits before loading another project', async () => {
    const { store, session } = setup();
    api.getProject.mockResolvedValueOnce(project()).mockResolvedValueOnce(project({ id: 'p2', name: 'Other' }));
    await session.load('p1');
    store.setText('a', 'title', 'edited');
    await session.load('p2');
    expect(api.saveProject).toHaveBeenCalledTimes(1);
    expect(api.saveProject.mock.calls[0][0]).toBe('p1');
    expect(session.id).toBe('p2');
  });

  it('waits for the guard before settling', async () => {
    const { session } = setup();
    const order: string[] = [];
    session.guard = async () => {
      order.push('guard');
    };
    api.getProject.mockImplementation(async () => {
      order.push('get');
      return project();
    });
    await session.load('p1');
    expect(order).toEqual(['guard', 'get']);
  });

  it('startNew clears the id, name and last project', async () => {
    const { store, session } = setup();
    api.getProject.mockResolvedValue(project());
    await session.load('p1');
    await session.startNew();
    expect(session.id).toBeNull();
    expect(session.name).toBe(DEFAULT_NAME);
    expect(session.state).toBe('new');
    expect(store.shots).toHaveLength(0);
    expect(readLast()).toBeNull();
  });

  it('saves again as a new project when the server reports the old one missing', async () => {
    const { store, session } = setup();
    api.getProject.mockResolvedValue(project());
    await session.load('p1');
    api.saveProject.mockRejectedValue(new ApiError(404, 'not_found', 'gone'));
    store.setText('a', 'title', 'x');
    await session.save();
    expect(api.createProject).toHaveBeenCalledTimes(1);
    expect(session.id).toBe('new1');
    expect(session.state).toBe('saved');
    expect(toasts.toast).toHaveBeenCalledWith(expect.any(String), 'warning', expect.objectContaining({ key: 'sb-resaved' }));
  });

  it('reports one error toast, enters the error state and retries after a pause', async () => {
    const { store, session } = setup();
    api.getProject.mockResolvedValue(project());
    await session.load('p1');
    api.saveProject.mockRejectedValue(new ApiError(500, 'boom', 'Disk full'));
    store.setText('a', 'title', 'x');
    await session.save();
    expect(session.state).toBe('error');
    expect(toasts.toast).toHaveBeenCalledTimes(1);
    expect(toasts.toast.mock.calls[0][0]).toBe('Disk full');
    expect(toasts.toast.mock.calls[0][1]).toBe('error');
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.saveProject).toHaveBeenCalledTimes(2);
    expect(toasts.toast).toHaveBeenCalledTimes(1);
    api.saveProject.mockResolvedValue({});
    await vi.advanceTimersByTimeAsync(5000);
    expect(session.state).toBe('saved');
  });

  it('shares one save between concurrent callers', async () => {
    const { store, session } = setup();
    api.getProject.mockResolvedValue(project());
    await session.load('p1');
    store.setText('a', 'title', 'x');
    await Promise.all([session.save(), session.save()]);
    expect(api.saveProject).toHaveBeenCalledTimes(1);
  });

  it('saves again when the document changed during a save', async () => {
    const { store, session } = setup();
    api.getProject.mockResolvedValue(project());
    await session.load('p1');
    api.saveProject.mockImplementationOnce(async () => {
      store.setText('a', 'title', 'second');
      return {};
    });
    store.setText('a', 'title', 'first');
    await session.save();
    expect(api.saveProject).toHaveBeenCalledTimes(2);
    expect(api.saveProject.mock.calls[1][1].doc.shots[0].title).toBe('second');
    expect(session.state).toBe('saved');
  });

  it('sets the cover once an image appears and only when it changes', async () => {
    const { store, session } = setup();
    api.getProject.mockResolvedValue(project());
    await session.load('p1');
    store.setImage('a', MEDIA);
    await session.save();
    expect(api.patchProject).toHaveBeenCalledWith('p1', { coverId: MEDIA });
    api.patchProject.mockClear();
    store.setText('a', 'title', 'again');
    await session.save();
    expect(api.patchProject).not.toHaveBeenCalled();
  });

  it('exports a saved project to the given path with overwrite', async () => {
    const { session } = setup();
    api.getProject.mockResolvedValue(project());
    await session.load('p1');
    await expect(session.exportTo('/tmp/out.fcproj')).resolves.toBe('/tmp/out.fcproj');
    expect(api.exportProject).toHaveBeenCalledWith('p1', '/tmp/out.fcproj', true);
  });

  it('saves an unsaved document first when exporting and does not overwrite without a path', async () => {
    const { store, session } = setup();
    store.addShot();
    await session.exportTo(null);
    expect(api.createProject).toHaveBeenCalledTimes(1);
    expect(api.exportProject).toHaveBeenCalledWith('new1', null, false);
  });

  it('fails the export when the document cannot be saved', async () => {
    const { session } = setup();
    api.createProject.mockRejectedValue(new ApiError(500, 'boom', 'no'));
    await expect(session.exportTo(null)).rejects.toMatchObject({ code: 'not_saved' });
    expect(api.exportProject).not.toHaveBeenCalled();
  });

  it('lists recent storyboards only', async () => {
    const { session } = setup();
    api.listProjects.mockResolvedValue({ projects: [{ id: 'q' }] });
    await expect(session.recent()).resolves.toEqual({ projects: [{ id: 'q' }] });
    expect(api.listProjects).toHaveBeenCalledWith('storyboard');
  });

  it('readLast tolerates a missing key and unavailable storage', () => {
    expect(readLast()).toBeNull();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(readLast()).toBeNull();
  });
});
