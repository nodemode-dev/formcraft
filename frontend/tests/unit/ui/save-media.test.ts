import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  jobsGet: vi.fn(),
  run: vi.fn(),
  downloadBatch: vi.fn(),
  downloadMedia: vi.fn(),
  getMedia: vi.fn(),
  getSettings: vi.fn(),
  inDesktop: vi.fn(),
  invokeHost: vi.fn(),
  toast: vi.fn(),
}));

vi.mock('@src/engine/commands', () => ({ commands: { run: h.run } }));
vi.mock('@src/engine/jobs', () => ({ jobs: { get: h.jobsGet } }));
vi.mock('@src/io/api', async (orig) => ({
  ...(await orig<typeof import('@src/io/api')>()),
  downloadBatch: h.downloadBatch,
  downloadMedia: h.downloadMedia,
  getMedia: h.getMedia,
  getSettings: h.getSettings,
  mediaFileUrl: (id: string) => `/file/${id}`,
}));
vi.mock('@src/ui/prefs', () => ({ inDesktop: h.inDesktop, invokeHost: h.invokeHost }));
vi.mock('@src/ui/toasts', () => ({ toast: h.toast }));
vi.mock('@src/ui/job-toasts', () => ({ jobToastKey: (id: string) => `job-${id}` }));

import { ApiError } from '@src/io/api';
import { exampleName, joinPath, pickSavePath, saveMedia } from '@src/ui/save-media';

const at = new Date(2024, 0, 5, 7, 8, 9);

describe('exampleName', () => {
  it('fills the default scheme from model and moment', () => {
    expect(exampleName('default', { model: 'Flux Pro 1.1', ext: 'png', moment: at })).toBe('flux-pro-1.1_2024-01-05-07-08-09.png');
  });

  it('treats an empty or blank scheme as the default', () => {
    const a = exampleName('', { model: 'm', ext: 'png', moment: at });
    const b = exampleName('   ', { model: 'm', ext: 'png', moment: at });
    expect(a).toBe('m_2024-01-05-07-08-09.png');
    expect(b).toBe(a);
  });

  it('expands every date and time token with zero padding', () => {
    expect(exampleName('{YYYY}/{YY}/{MM}/{DD}/{HH}/{mm}/{SS}', { ext: 'png', moment: at })).toBe('2024_24_01_05_07_08_09.png');
    expect(exampleName('{date}', { ext: 'png', moment: at })).toBe('2024-01-05.png');
  });

  it('uses the name token and slugifies it', () => {
    expect(exampleName('{name}', { name: 'My  Photo (final)!', ext: 'jpg', moment: at })).toBe('my-photo-final.jpg');
  });

  it('turns a digit p digit pattern into a decimal point', () => {
    expect(exampleName('{model}', { model: 'Model 2p5 Pro', ext: 'png', moment: at })).toBe('model-2.5-pro.png');
  });

  it('falls back from model to name to formcraft', () => {
    expect(exampleName('{model}', { name: 'pic', ext: 'png', moment: at })).toBe('pic.png');
    expect(exampleName('{model}', { ext: 'png', moment: at })).toBe('formcraft.png');
    expect(exampleName('{name}', { name: '!!!', ext: 'png', moment: at })).toBe('formcraft.png');
  });

  it('drops unknown tokens', () => {
    expect(exampleName('a{nothing}b', { ext: 'png', moment: at })).toBe('ab.png');
  });

  it('appends the index for a batch when the scheme has no index token', () => {
    expect(exampleName('{name}', { name: 'x', ext: 'png', index: 3, count: 5, moment: at })).toBe('x_3.png');
  });

  it('does not append the index when the scheme has the index token or the count is one', () => {
    expect(exampleName('{name}-{batch_index}', { name: 'x', ext: 'png', index: 3, count: 5, moment: at })).toBe('x-3.png');
    expect(exampleName('{name}', { name: 'x', ext: 'png', index: 3, count: 1, moment: at })).toBe('x.png');
  });

  it('replaces characters that are unsafe in a file name', () => {
    expect(exampleName('a:b*c?d"e<f>g|h', { ext: 'png', moment: at })).toBe('a_b_c_d_e_f_g_h.png');
    expect(exampleName('a%b\'c', { ext: 'png', moment: at })).toBe('a_b_c.png');
  });

  it('collapses dot runs and whitespace and trims dots and spaces', () => {
    expect(exampleName('..a...b   c..', { ext: 'png', moment: at })).toBe('a.b c.png');
  });

  it('prefixes a reserved device name', () => {
    expect(exampleName('CON', { ext: 'png', moment: at })).toBe('_CON.png');
    expect(exampleName('lpt3', { ext: 'png', moment: at })).toBe('_lpt3.png');
    expect(exampleName('CONSOLE', { ext: 'png', moment: at })).toBe('CONSOLE.png');
  });

  it('limits the stem to 200 characters', () => {
    const out = exampleName('x'.repeat(500), { ext: 'png', moment: at });
    expect(out).toBe(`${'x'.repeat(200)}.png`);
  });

  it('uses formcraft when the whole scheme cleans to nothing', () => {
    expect(exampleName('...', { ext: 'png', moment: at })).toBe('formcraft.png');
  });

  it('normalises the extension', () => {
    expect(exampleName('a', { ext: '.mp4', moment: at })).toBe('a.mp4');
    expect(exampleName('a', { ext: '', moment: at })).toBe('a.bin');
  });

  it('never lets a path separator through', () => {
    const out = exampleName('../../etc/{name}', { name: 'passwd', ext: 'png', moment: at });
    expect(out).not.toMatch(/[\\/]/);
  });
});

describe('joinPath', () => {
  it('joins with a slash', () => {
    expect(joinPath('/home/me', 'a.png')).toBe('/home/me/a.png');
  });

  it('keeps one separator when the folder already ends with one', () => {
    expect(joinPath('/home/me/', 'a.png')).toBe('/home/me/a.png');
    expect(joinPath('C:\\Pics\\', 'a.png')).toBe('C:\\Pics\\a.png');
  });

  it('uses a backslash for a windows folder', () => {
    expect(joinPath('C:\\Pics', 'a.png')).toBe('C:\\Pics\\a.png');
  });

  it('uses a slash when the folder mixes both', () => {
    expect(joinPath('C:\\Pics/sub', 'a.png')).toBe('C:\\Pics/sub/a.png');
  });

  it('returns the bare name for an empty folder', () => {
    expect(joinPath('', 'a.png')).toBe('a.png');
  });
});

describe('pickSavePath', () => {
  beforeEach(() => h.invokeHost.mockReset());

  it('returns the chosen path and sends the title and name to the host', async () => {
    h.invokeHost.mockResolvedValue('/x/a.png');
    expect(await pickSavePath('Save', 'a.png')).toBe('/x/a.png');
    expect(h.invokeHost).toHaveBeenCalledWith('pick_save_path', { title: 'Save', defaultName: 'a.png' });
  });

  it('returns null for a cancelled, empty or non-string answer', async () => {
    h.invokeHost.mockResolvedValue(null);
    expect(await pickSavePath('t', 'n')).toBeNull();
    h.invokeHost.mockResolvedValue('');
    expect(await pickSavePath('t', 'n')).toBeNull();
    h.invokeHost.mockResolvedValue(42);
    expect(await pickSavePath('t', 'n')).toBeNull();
  });
});

const calls = (kind?: string): any[][] => h.toast.mock.calls.filter((c) => !kind || c[1] === kind);

describe('saveMedia', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    for (const fn of Object.values(h)) fn.mockReset();
    h.getSettings.mockResolvedValue({ askLocation: false, namingScheme: 'default' });
    h.inDesktop.mockReturnValue(false);
    h.toast.mockReturnValue(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('does nothing for an empty or blank list', async () => {
    await saveMedia([]);
    await saveMedia(['', '']);
    expect(h.getSettings).not.toHaveBeenCalled();
    expect(h.downloadMedia).not.toHaveBeenCalled();
    expect(h.downloadBatch).not.toHaveBeenCalled();
  });

  it('saves one file straight to the default folder and shows the path', async () => {
    h.downloadMedia.mockResolvedValue({ path: '/saved/a.png' });
    await saveMedia(['a']);
    expect(h.downloadMedia).toHaveBeenCalledWith('a', {});
    expect(calls('success')[0][0]).toContain('/saved/a.png');
  });

  it('removes duplicate ids and saves a single one as one file', async () => {
    h.downloadMedia.mockResolvedValue({ path: '/p' });
    await saveMedia(['a', 'a', '']);
    expect(h.downloadMedia).toHaveBeenCalledTimes(1);
    expect(h.downloadBatch).not.toHaveBeenCalled();
  });

  it('starts a browser download when asked to choose a place outside the desktop app', async () => {
    h.getSettings.mockResolvedValue({ askLocation: true, namingScheme: 'default' });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await saveMedia(['a b']);
    expect(click).toHaveBeenCalledTimes(1);
    expect(h.downloadMedia).not.toHaveBeenCalled();
    expect(document.querySelector('a[download]')).toBeNull();
  });

  it('asks the desktop host for a path and saves there with overwrite', async () => {
    h.inDesktop.mockReturnValue(true);
    h.getSettings.mockResolvedValue({ askLocation: true, namingScheme: '{name}' });
    h.getMedia.mockResolvedValue({ id: 'a', name: 'Sunset Photo.jpg', mime: 'image/jpeg', jobId: null });
    h.invokeHost.mockResolvedValue('/chosen/sunset.jpg');
    h.downloadMedia.mockResolvedValue({ path: '/chosen/sunset.jpg' });
    await saveMedia(['a']);
    expect(h.invokeHost).toHaveBeenCalledWith('pick_save_path', { title: expect.any(String), defaultName: 'sunset-photo.jpg' });
    expect(h.downloadMedia).toHaveBeenCalledWith('a', { path: '/chosen/sunset.jpg', overwrite: true });
  });

  it('takes the extension from the mime type when the name has none', async () => {
    h.inDesktop.mockReturnValue(true);
    h.getSettings.mockResolvedValue({ askLocation: true, namingScheme: '{name}' });
    h.getMedia.mockResolvedValue({ id: 'a', name: 'clip', mime: 'video/mp4', jobId: null });
    h.invokeHost.mockResolvedValue(null);
    await saveMedia(['a']);
    expect(h.invokeHost.mock.calls[0][1].defaultName).toBe('clip.mp4');
  });

  it('saves nothing when the person cancels the path dialog', async () => {
    h.inDesktop.mockReturnValue(true);
    h.getSettings.mockResolvedValue({ askLocation: true, namingScheme: 'default' });
    h.getMedia.mockResolvedValue({ id: 'a', name: 'a.png', mime: 'image/png', jobId: null });
    h.invokeHost.mockResolvedValue(null);
    await saveMedia(['a']);
    expect(h.downloadMedia).not.toHaveBeenCalled();
    expect(h.toast).not.toHaveBeenCalled();
  });

  it('shows the error when the media lookup fails before the dialog', async () => {
    h.inDesktop.mockReturnValue(true);
    h.getSettings.mockResolvedValue({ askLocation: true, namingScheme: 'default' });
    h.getMedia.mockRejectedValue(new ApiError(404, 'missing', 'Not found here'));
    await saveMedia(['a']);
    expect(calls('error')[0][0]).toBe('Not found here');
    expect(h.downloadMedia).not.toHaveBeenCalled();
  });

  it('shows the error when the download fails', async () => {
    h.downloadMedia.mockRejectedValue(new ApiError(500, 'disk', 'Disk is full'));
    await saveMedia(['a']);
    expect(calls('error')[0][0]).toBe('Disk is full');
  });

  it('still saves when settings cannot be read', async () => {
    h.getSettings.mockRejectedValue(new Error('x'));
    h.downloadMedia.mockResolvedValue({ path: '/p/a' });
    await saveMedia(['a']);
    expect(h.downloadMedia).toHaveBeenCalledWith('a', {});
  });

  it('ignores a second save while one is running', async () => {
    let finish: (v: { path: string }) => void = () => undefined;
    h.downloadMedia.mockReturnValue(new Promise((r) => (finish = r)));
    const first = saveMedia(['a']);
    await vi.advanceTimersByTimeAsync(0);
    await saveMedia(['b']);
    expect(h.downloadMedia).toHaveBeenCalledTimes(1);
    finish({ path: '/p' });
    await first;
    h.downloadMedia.mockResolvedValue({ path: '/q' });
    await saveMedia(['c']);
    expect(h.downloadMedia).toHaveBeenCalledTimes(2);
  });

  it('shows a progress note only after a short delay', async () => {
    let finish: (v: { path: string }) => void = () => undefined;
    h.downloadMedia.mockReturnValue(new Promise((r) => (finish = r)));
    const run = saveMedia(['a']);
    await vi.advanceTimersByTimeAsync(100);
    expect(h.toast).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(300);
    expect(calls('info')).toHaveLength(1);
    finish({ path: '/p' });
    await vi.advanceTimersByTimeAsync(1000);
    await run;
    expect(calls('success')).toHaveLength(1);
  });
});

describe('saveMedia with several files', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    for (const fn of Object.values(h)) fn.mockReset();
    h.getSettings.mockResolvedValue({ askLocation: false, namingScheme: 'default' });
    h.inDesktop.mockReturnValue(false);
    h.toast.mockReturnValue(() => undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('reports a clean batch with the folder of the first file', async () => {
    h.downloadBatch.mockResolvedValue({ saved: [{ id: 'a', path: '/out/dir/a.png' }, { id: 'b', path: '/out/dir/b.png' }], failed: [] });
    await saveMedia(['a', 'b']);
    expect(h.downloadBatch).toHaveBeenCalledWith(['a', 'b'], null);
    expect(calls('success')[0][0]).toContain('/out/dir');
    expect(calls('success')[0][0]).toContain('2');
  });

  it('lists failures, at most four, with a count of the rest', async () => {
    const failed = Array.from({ length: 6 }, (_, i) => ({ id: `f${i}`, message: `bad ${i}` }));
    h.getMedia.mockImplementation(async (id: string) => ({ name: `${id}.png` }));
    h.downloadBatch.mockResolvedValue({ saved: [{ id: 'ok', path: '/o/ok.png' }], failed });
    await saveMedia(['ok', ...failed.map((f) => f.id)]);
    const [text, tone] = calls()[0];
    expect(tone).toBe('warning');
    expect(text).toContain('f0.png: bad 0');
    expect(text).toContain('f3.png: bad 3');
    expect(text).not.toContain('bad 4');
    expect(text).toContain('2');
    expect(text.split('\n')).toHaveLength(6);
  });

  it('uses the short id when a failed file name cannot be read', async () => {
    h.getMedia.mockRejectedValue(new Error('x'));
    h.downloadBatch.mockResolvedValue({ saved: [], failed: [{ id: '1234567890abcdef', message: 'nope' }] });
    await saveMedia(['1234567890abcdef', 'other']);
    const [text, tone] = calls()[0];
    expect(tone).toBe('error');
    expect(text).toContain('12345678: nope');
  });

  it('shows an error tone when nothing was saved and warning when some were', async () => {
    h.getMedia.mockResolvedValue({ name: 'n.png' });
    h.downloadBatch.mockResolvedValue({ saved: [], failed: [{ id: 'a', message: 'm' }] });
    await saveMedia(['a', 'b']);
    expect(calls()[0][1]).toBe('error');
    h.toast.mockClear();
    h.downloadBatch.mockResolvedValue({ saved: [{ id: 'b', path: '/p/b' }], failed: [{ id: 'a', message: 'm' }] });
    await saveMedia(['a', 'b']);
    expect(calls()[0][1]).toBe('warning');
  });

  it('hands a background job to the jobs list when it is still running', async () => {
    h.downloadBatch.mockResolvedValue({ jobId: 'j9' });
    h.jobsGet.mockReturnValue({ status: 'running' });
    await saveMedia(['a', 'b']);
    const call = calls('info').find((c) => c[2]?.key === 'job-j9');
    expect(call).toBeDefined();
    call?.[2].actions[0].run();
    expect(h.run).toHaveBeenCalledWith('jobs-toggle');
  });

  it('stays quiet about a background job that already finished', async () => {
    h.downloadBatch.mockResolvedValue({ jobId: 'j9' });
    h.jobsGet.mockReturnValue({ status: 'succeeded' });
    await saveMedia(['a', 'b']);
    expect(calls().filter((c) => c[2]?.key === 'job-j9')).toHaveLength(0);
  });

  it('asks the desktop host for a folder and sends it with the batch', async () => {
    h.inDesktop.mockReturnValue(true);
    h.getSettings.mockResolvedValue({ askLocation: true, namingScheme: 'default' });
    h.invokeHost.mockResolvedValue('/pick');
    h.downloadBatch.mockResolvedValue({ saved: [], failed: [] });
    await saveMedia(['a', 'b']);
    expect(h.invokeHost).toHaveBeenCalledWith('pick_folder', expect.any(Object));
    expect(h.downloadBatch).toHaveBeenCalledWith(['a', 'b'], '/pick');
  });

  it('saves nothing when the folder dialog is cancelled', async () => {
    h.inDesktop.mockReturnValue(true);
    h.getSettings.mockResolvedValue({ askLocation: true, namingScheme: 'default' });
    h.invokeHost.mockResolvedValue(null);
    await saveMedia(['a', 'b']);
    expect(h.downloadBatch).not.toHaveBeenCalled();
  });

  it('shows the error when the batch request fails', async () => {
    h.downloadBatch.mockRejectedValue(new ApiError(500, 'x', 'Batch broke'));
    await saveMedia(['a', 'b']);
    expect(calls('error')[0][0]).toBe('Batch broke');
  });
});
