import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  list: vi.fn(),
  optionDefaults: vi.fn(),
  reconcile: vi.fn(),
  configured: vi.fn(),
  refresh: vi.fn(),
  generate: vi.fn(),
  planRequest: vi.fn(),
  getMedia: vi.fn(),
  importModelFile: vi.fn(),
  patchMediaMeta: vi.fn(),
  confirmAction: vi.fn(),
  toast: vi.fn(),
  loadPrefs: vi.fn(),
  fbxToGlb: vi.fn(),
  needKey: vi.fn(),
}));

vi.mock('@src/engine/models', () => ({
  models: { list: h.list, optionDefaults: h.optionDefaults, reconcile: h.reconcile, configured: h.configured, refresh: h.refresh },
}));
vi.mock('@src/io/api', async (orig) => ({
  ...(await orig<typeof import('@src/io/api')>()),
  generate: h.generate,
  planRequest: h.planRequest,
  getMedia: h.getMedia,
  mediaFileUrl: (id: string) => `/media/${id}`,
}));
vi.mock('@src/io/api-media-meta', () => ({ importModelFile: h.importModelFile, patchMediaMeta: h.patchMediaMeta }));
vi.mock('@src/ui/dialogs', () => ({ confirmAction: h.confirmAction }));
vi.mock('@src/ui/toasts', () => ({ toast: h.toast }));
vi.mock('@src/ui/prefs', () => ({ loadPrefs: h.loadPrefs }));
vi.mock('@src/ui/viewers/fbx-convert', () => ({ fbxToGlb: h.fbxToGlb }));
vi.mock('@src/ui/scene/generate/run', () => ({ needKey: h.needKey }));

import { ApiError } from '@src/io/api';
import { acceptsPicture, clipPrompt, glbCandidates, modelsFor, optionsFor, picturesFor, resultsOf, submit } from '@src/ui/scene/make/request';

type AnyModel = Record<string, any>;

const model = (over: AnyModel = {}): any => ({
  id: 'm1',
  provider: 'fal',
  pages: ['object'],
  prompt: { required: true, maxChars: null },
  inputs: {},
  options: [],
  ...over,
});

beforeEach(() => {
  for (const fn of Object.values(h)) fn.mockReset();
  h.configured.mockReturnValue(true);
  h.loadPrefs.mockReturnValue({ confirmCostly: true });
  h.planRequest.mockResolvedValue({ errors: [], cost: { usd: 0.1, basis: 'flat' } });
  h.generate.mockResolvedValue({ jobs: [{ id: 'j1', status: 'queued', progress: null, results: [] }] });
  h.optionDefaults.mockReturnValue({});
  h.reconcile.mockImplementation((_m: unknown, o: unknown) => o);
  h.refresh.mockResolvedValue(undefined);
});

describe('modelsFor', () => {
  it('asks for the page that matches the kind', () => {
    h.list.mockReturnValue([]);
    modelsFor('character');
    expect(h.list).toHaveBeenCalledWith('character');
    modelsFor('world');
    expect(h.list).toHaveBeenCalledWith('world');
  });

  it('drops object models that need a source mesh', () => {
    const plain = model({ id: 'plain' });
    const optional = model({ id: 'optional', inputs: { sourceMesh: { min: 0, max: 1 } } });
    const needs = model({ id: 'needs', inputs: { sourceMesh: { min: 1, max: 1 } } });
    h.list.mockReturnValue([plain, needs, optional]);
    expect(modelsFor('object').map((m) => m.id)).toEqual(['plain', 'optional']);
  });

  it('keeps every model for characters and worlds', () => {
    const needs = model({ id: 'needs', inputs: { sourceMesh: { min: 1, max: 1 } } });
    h.list.mockReturnValue([needs]);
    expect(modelsFor('character')).toHaveLength(1);
    expect(modelsFor('world')).toHaveLength(1);
  });
});

describe('picturesFor and acceptsPicture', () => {
  it('returns nothing when there is no picture', () => {
    expect(picturesFor(model({ inputs: { sourceImage: { min: 0, max: 1 } } }), null)).toEqual({});
  });

  it('uses sourceImage when the model takes one', () => {
    expect(picturesFor(model({ inputs: { sourceImage: { min: 0, max: 1 } } }), 'p1')).toEqual({ sourceImage: 'p1' });
  });

  it('falls back to referenceImages as a list', () => {
    expect(picturesFor(model({ inputs: { referenceImages: { min: 0, max: 4 } } }), 'p1')).toEqual({ referenceImages: ['p1'] });
  });

  it('prefers sourceImage over referenceImages', () => {
    const both = model({ inputs: { sourceImage: { min: 0, max: 1 }, referenceImages: { min: 0, max: 4 } } });
    expect(picturesFor(both, 'p1')).toEqual({ sourceImage: 'p1' });
  });

  it('ignores inputs whose maximum is zero', () => {
    const none = model({ inputs: { sourceImage: { min: 0, max: 0 }, referenceImages: { min: 0, max: 0 } } });
    expect(picturesFor(none, 'p1')).toEqual({});
    expect(acceptsPicture(none)).toBe(false);
  });

  it('reports whether a model accepts a picture', () => {
    expect(acceptsPicture(model({ inputs: { referenceImages: { min: 0, max: 2 } } }))).toBe(true);
    expect(acceptsPicture(model())).toBe(false);
  });
});

describe('optionsFor', () => {
  it('starts from the model defaults and reconciles the result', () => {
    h.optionDefaults.mockReturnValue({ quality: 'high' });
    const m = model({ options: [{ key: 'quality' }] });
    optionsFor(m, {});
    expect(h.reconcile).toHaveBeenCalledWith(m, { quality: 'high' });
  });

  it('applies extra values only for options the model has', () => {
    const m = model({ options: [{ key: 'pose' }] });
    optionsFor(m, { pose: 't-pose', symmetry: 'auto' });
    expect(h.reconcile).toHaveBeenCalledWith(m, { pose: 't-pose' });
  });

  it('forces textured on when the model has that option', () => {
    h.optionDefaults.mockReturnValue({ textured: false });
    const m = model({ options: [{ key: 'textured' }] });
    optionsFor(m, { textured: false });
    expect(h.reconcile).toHaveBeenCalledWith(m, { textured: true });
  });

  it('does not add textured when the model lacks it', () => {
    const m = model();
    optionsFor(m, {});
    expect(h.reconcile).toHaveBeenCalledWith(m, {});
  });

  it('returns what reconcile returns', () => {
    h.reconcile.mockReturnValue({ fixed: 1 });
    expect(optionsFor(model(), {})).toEqual({ fixed: 1 });
  });
});

describe('clipPrompt', () => {
  it('trims whitespace', () => {
    expect(clipPrompt(model(), '  a hat \n')).toBe('a hat');
  });

  it('cuts the prompt to the model limit', () => {
    expect(clipPrompt(model({ prompt: { required: true, maxChars: 5 } }), 'abcdefgh')).toBe('abcde');
  });

  it('leaves a prompt that is exactly at the limit', () => {
    expect(clipPrompt(model({ prompt: { required: true, maxChars: 5 } }), 'abcde')).toBe('abcde');
  });

  it('measures the limit after trimming', () => {
    expect(clipPrompt(model({ prompt: { required: true, maxChars: 3 } }), '   abc   ')).toBe('abc');
  });

  it('treats a zero or missing limit as no limit', () => {
    expect(clipPrompt(model({ prompt: { required: true, maxChars: 0 } }), 'abcdef')).toBe('abcdef');
    expect(clipPrompt(model(), 'abcdef')).toBe('abcdef');
  });
});

describe('submit', () => {
  it('stops and asks for a key when the provider is not configured', async () => {
    h.configured.mockReturnValue(false);
    const m = model();
    expect(await submit(m, 'object', 'a hat', {}, {})).toBeNull();
    expect(h.needKey).toHaveBeenCalledWith(m);
    expect(h.planRequest).not.toHaveBeenCalled();
    expect(h.generate).not.toHaveBeenCalled();
  });

  it('sends the request with a fresh client id and returns the first job', async () => {
    const out = await submit(model(), 'object', 'a hat', { sourceImage: 'p' }, { a: 1 });
    expect(out?.job.id).toBe('j1');
    expect(h.planRequest).toHaveBeenCalledWith({ model: 'm1', page: 'object', prompt: 'a hat', options: { a: 1 }, media: { sourceImage: 'p' }, strategy: null, subscriberId: 'scene' });
    const sent = h.generate.mock.calls[0][0];
    expect(sent).toMatchObject({ model: 'm1', page: 'object', prompt: 'a hat' });
    expect(sent.clientRequestId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('uses a different client id on each call', async () => {
    await submit(model(), 'object', 'a', {}, {});
    await submit(model(), 'object', 'a', {}, {});
    expect(h.generate.mock.calls[0][0].clientRequestId).not.toBe(h.generate.mock.calls[1][0].clientRequestId);
  });

  it('shows the first plan error and does not generate', async () => {
    h.planRequest.mockResolvedValue({ errors: [{ message: 'Prompt too long' }, { message: 'other' }], cost: { usd: 0, basis: '' } });
    expect(await submit(model(), 'object', 'x', {}, {})).toBeNull();
    expect(h.toast).toHaveBeenCalledWith('Prompt too long', 'error', expect.anything());
    expect(h.generate).not.toHaveBeenCalled();
  });

  it('asks to confirm a costly run and stops when declined', async () => {
    h.planRequest.mockResolvedValue({ errors: [], cost: { usd: 2.5, basis: 'per image' } });
    h.confirmAction.mockResolvedValue(false);
    expect(await submit(model(), 'object', 'x', {}, {})).toBeNull();
    expect(h.confirmAction).toHaveBeenCalledTimes(1);
    expect(h.confirmAction.mock.calls[0][1]).toContain('$2.50');
    expect(h.generate).not.toHaveBeenCalled();
  });

  it('continues when the costly run is confirmed', async () => {
    h.planRequest.mockResolvedValue({ errors: [], cost: { usd: 2.5, basis: 'per image' } });
    h.confirmAction.mockResolvedValue(true);
    expect((await submit(model(), 'object', 'x', {}, {}))?.job.id).toBe('j1');
  });

  it('asks at exactly one dollar but not below it', async () => {
    h.confirmAction.mockResolvedValue(true);
    h.planRequest.mockResolvedValue({ errors: [], cost: { usd: 1, basis: '' } });
    await submit(model(), 'object', 'x', {}, {});
    expect(h.confirmAction).toHaveBeenCalledTimes(1);
    h.planRequest.mockResolvedValue({ errors: [], cost: { usd: 0.99, basis: '' } });
    await submit(model(), 'object', 'x', {}, {});
    expect(h.confirmAction).toHaveBeenCalledTimes(1);
  });

  it('skips the confirmation when the preference is off or the cost is unknown', async () => {
    h.planRequest.mockResolvedValue({ errors: [], cost: { usd: 50, basis: '' } });
    h.loadPrefs.mockReturnValue({ confirmCostly: false });
    await submit(model(), 'object', 'x', {}, {});
    h.loadPrefs.mockReturnValue({ confirmCostly: true });
    h.planRequest.mockResolvedValue({ errors: [], cost: { usd: null, basis: '' } });
    await submit(model(), 'object', 'x', {}, {});
    expect(h.confirmAction).not.toHaveBeenCalled();
    expect(h.generate).toHaveBeenCalledTimes(2);
  });

  it('reports a response with no jobs', async () => {
    h.generate.mockResolvedValue({ jobs: [] });
    expect(await submit(model(), 'object', 'x', {}, {})).toBeNull();
    expect(h.toast).toHaveBeenCalledWith(expect.any(String), 'error', expect.anything());
  });

  it('asks for a key and refreshes models on provider_not_configured', async () => {
    h.generate.mockRejectedValue(new ApiError(400, 'provider_not_configured', 'No key set'));
    const m = model();
    expect(await submit(m, 'object', 'x', {}, {})).toBeNull();
    expect(h.needKey).toHaveBeenCalledWith(m, 'No key set');
    expect(h.refresh).toHaveBeenCalled();
    expect(h.toast).not.toHaveBeenCalled();
  });

  it('shows the message of any other failure', async () => {
    h.generate.mockRejectedValue(new ApiError(500, 'boom', 'Server broke'));
    expect(await submit(model(), 'object', 'x', {}, {})).toBeNull();
    expect(h.toast).toHaveBeenCalledWith('Server broke', 'error', expect.anything());
    h.toast.mockClear();
    h.planRequest.mockRejectedValue(new Error('offline'));
    expect(await submit(model(), 'object', 'x', {}, {})).toBeNull();
    expect(h.toast).toHaveBeenCalledWith('offline', 'error', expect.anything());
  });

  it('falls back to a generic message for an error with no text', async () => {
    h.generate.mockRejectedValue('nope');
    await submit(model(), 'object', 'x', {}, {});
    expect(h.toast.mock.calls[0][0]).toEqual(expect.any(String));
    expect(h.toast.mock.calls[0][0].length).toBeGreaterThan(0);
  });
});

describe('resultsOf', () => {
  it('fetches each result and skips the ones that fail', async () => {
    h.getMedia.mockImplementation(async (id: string) => {
      if (id === 'bad') throw new Error('gone');
      return { id };
    });
    const out = await resultsOf({ results: ['a', 'bad', 'b'] } as any);
    expect(out.map((m) => m.id)).toEqual(['a', 'b']);
  });

  it('returns an empty list for a job with no results', async () => {
    expect(await resultsOf({ results: [] } as any)).toEqual([]);
    expect(h.getMedia).not.toHaveBeenCalled();
  });
});

describe('glbCandidates', () => {
  const m = (id: string, name: string, kind = 'model'): any => ({ id, name, kind });

  it('returns glb and gltf models and ignores other kinds', async () => {
    const out = await glbCandidates([m('1', 'a.GLB'), m('2', 'b.gltf'), m('3', 'c.png', 'image'), m('4', 'd.fbx')]);
    expect(out.map((x) => x.id)).toEqual(['1', '2']);
    expect(h.fbxToGlb).not.toHaveBeenCalled();
  });

  it('returns nothing when there is no model at all', async () => {
    expect(await glbCandidates([m('3', 'c.png', 'image')])).toEqual([]);
    expect(await glbCandidates([])).toEqual([]);
  });

  it('returns nothing for a model of an unsupported format', async () => {
    expect(await glbCandidates([m('1', 'a.obj')])).toEqual([]);
  });

  it('converts an fbx model to glb, imports it and stores its clips and rig', async () => {
    const blob = new Blob(['fbx']);
    vi.stubGlobal('fetch', vi.fn(async () => ({ blob: async () => blob })));
    h.fbxToGlb.mockResolvedValue({ glb: new Blob(['glb']), clips: ['walk'], rig: 'humanoid' });
    h.importModelFile.mockResolvedValue({ id: 'new' });
    h.patchMediaMeta.mockResolvedValue({ id: 'new', patched: true });
    const out = await glbCandidates([m('9', 'Hero.model.FBX')]);
    expect(fetch).toHaveBeenCalledWith('/media/9');
    expect(h.fbxToGlb).toHaveBeenCalledWith(blob);
    expect(h.importModelFile.mock.calls[0][1]).toBe('Hero.model.glb');
    expect(h.patchMediaMeta).toHaveBeenCalledWith('new', { meta: { clips: ['walk'], rig: 'humanoid' } });
    expect(out).toEqual([{ id: 'new', patched: true }]);
    vi.unstubAllGlobals();
  });

  it('returns the imported item when storing the metadata fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ blob: async () => new Blob(['x']) })));
    h.fbxToGlb.mockResolvedValue({ glb: new Blob(['g']), clips: [], rig: null });
    h.importModelFile.mockResolvedValue({ id: 'new' });
    h.patchMediaMeta.mockRejectedValue(new Error('x'));
    expect(await glbCandidates([m('9', 'a.fbx')])).toEqual([{ id: 'new' }]);
    vi.unstubAllGlobals();
  });
});
