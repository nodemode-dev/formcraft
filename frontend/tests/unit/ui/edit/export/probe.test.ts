import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mb = vi.hoisted(() => ({
  canEncodeVideo: vi.fn(),
  canEncodeAudio: vi.fn(),
}));
const api = vi.hoisted(() => ({ editCapability: vi.fn() }));

vi.mock('mediabunny', () => mb);
vi.mock('@src/io/api-edit', () => api);

import { engineLimits, probeFormats } from '@src/ui/edit/export/probe';

const limits = { minEdge: 16, maxEdge: 4096, maxFps: 60, maxFrames: 1000, frameBudgetBytes: 1, maxSessions: 1, qualities: ['low'], audio: { sampleRate: 44100, channels: 2, formats: ['s16le'] } };

function capability(mp4: Partial<Record<string, unknown>> | null, webm: Partial<Record<string, unknown>> | null, engine = true) {
  const off = { available: false, video: null, audio: null, reason: null };
  return { engine, limits, formats: { mp4: { ...off, ...(mp4 ?? {}) }, webm: { ...off, ...(webm ?? {}) } } };
}

function windowCodecs(ok: { avc?: boolean; vp9?: boolean; aac?: boolean; opus?: boolean }) {
  vi.stubGlobal('VideoEncoder', class {});
  vi.stubGlobal('AudioEncoder', class {});
  mb.canEncodeVideo.mockImplementation(async (codec: string) => (codec === 'avc' ? !!ok.avc : !!ok.vp9));
  mb.canEncodeAudio.mockImplementation(async (codec: string) => (codec === 'aac' ? !!ok.aac : !!ok.opus));
}

beforeEach(() => {
  vi.stubGlobal('VideoEncoder', undefined);
  vi.stubGlobal('AudioEncoder', undefined);
  api.editCapability.mockReset();
  mb.canEncodeVideo.mockReset();
  mb.canEncodeAudio.mockReset();
  api.editCapability.mockResolvedValue(capability(null, null, false));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('probeFormats with a capable window', () => {
  it('encodes in the window with native codecs for both formats', async () => {
    windowCodecs({ avc: true, vp9: true, aac: true, opus: true });
    const s = await probeFormats(1280, 720, true);
    expect(s.mp4.withAudio).toMatchObject({ available: true, path: 'window', videoCodec: 'avc', audioCodec: 'aac', note: '' });
    expect(s.webm.withAudio).toMatchObject({ available: true, path: 'window', videoCodec: 'vp9', audioCodec: 'opus' });
  });

  it('drops the audio codec for the video only choice', async () => {
    windowCodecs({ avc: true, vp9: true, aac: true, opus: true });
    const s = await probeFormats(1280, 720, true);
    expect(s.mp4.videoOnly.audioCodec).toBeNull();
    expect(s.webm.videoOnly.audioCodec).toBeNull();
    expect(s.mp4.videoOnly.path).toBe('window');
  });

  it('falls back to opus for mp4 sound and says so when aac is missing', async () => {
    windowCodecs({ avc: true, vp9: true, aac: false, opus: true });
    const s = await probeFormats(1280, 720, true);
    expect(s.mp4.withAudio.available).toBe(true);
    expect(s.mp4.withAudio.audioCodec).toBe('opus');
    expect(s.mp4.withAudio.note).not.toBe('');
    expect(s.webm.withAudio.note).toBe('');
  });

  it('asks the encoders about the requested frame size', async () => {
    windowCodecs({ avc: true, vp9: true, aac: true, opus: true });
    await probeFormats(1920, 1080, true);
    expect(mb.canEncodeVideo).toHaveBeenCalledWith('avc', { width: 1920, height: 1080 });
    expect(mb.canEncodeVideo).toHaveBeenCalledWith('vp9', { width: 1920, height: 1080 });
  });

  it('never offers aac for webm', async () => {
    windowCodecs({ avc: true, vp9: true, aac: true, opus: false });
    const s = await probeFormats(1280, 720, true);
    expect(s.webm.withAudio.available).toBe(false);
    expect(s.webm.videoOnly.available).toBe(true);
  });

  it('treats a rejected codec query as unsupported', async () => {
    windowCodecs({ avc: true, vp9: true, aac: true, opus: true });
    mb.canEncodeVideo.mockImplementation(async (codec: string) => {
      if (codec === 'avc') throw new Error('boom');
      return true;
    });
    const s = await probeFormats(1280, 720, true);
    expect(s.mp4.videoOnly.available).toBe(false);
    expect(s.webm.videoOnly.available).toBe(true);
  });
});

describe('probeFormats with the engine', () => {
  it('uses the engine when the window cannot encode video', async () => {
    api.editCapability.mockResolvedValue(capability({ available: true, video: 'h264', audio: 'aac' }, { available: true, video: 'vp9', audio: 'opus' }));
    const s = await probeFormats(1280, 720, true);
    expect(s.mp4.withAudio).toMatchObject({ available: true, path: 'engine', videoCodec: 'h264', audioCodec: 'aac' });
    expect(s.mp4.withAudio.note).not.toBe('');
    expect(s.webm.withAudio).toMatchObject({ path: 'engine', videoCodec: 'vp9', audioCodec: 'opus' });
  });

  it('gives no audio codec on the engine for the video only choice', async () => {
    api.editCapability.mockResolvedValue(capability({ available: true, video: 'h264', audio: 'aac' }, null));
    const s = await probeFormats(1280, 720, true);
    expect(s.mp4.videoOnly).toMatchObject({ path: 'engine', audioCodec: null });
  });

  it('uses the engine for sound when the window has video but no audio encoder', async () => {
    windowCodecs({ avc: true, vp9: true, aac: false, opus: false });
    api.editCapability.mockResolvedValue(capability({ available: true, video: 'h264', audio: 'aac' }, null));
    const s = await probeFormats(1280, 720, true);
    expect(s.mp4.withAudio.path).toBe('engine');
    expect(s.mp4.videoOnly.path).toBe('window');
  });

  it('reports unavailable with the engine reason when nothing can encode', async () => {
    api.editCapability.mockResolvedValue(capability({ reason: 'ffmpeg missing' }, { reason: 'no libvpx' }));
    const s = await probeFormats(1280, 720, true);
    expect(s.mp4.withAudio).toMatchObject({ available: false, path: null, audioCodec: null });
    expect(s.mp4.withAudio.reason).toContain('ffmpeg missing');
    expect(s.webm.videoOnly.reason).toContain('no libvpx');
  });

  it('points at the other format when only that one works', async () => {
    api.editCapability.mockResolvedValue(capability({ available: false }, { available: true, video: 'vp9', audio: 'opus' }));
    const s = await probeFormats(1280, 720, true);
    expect(s.mp4.withAudio.available).toBe(false);
    expect(s.webm.withAudio.available).toBe(true);
    expect(s.mp4.withAudio.reason).toContain('WebM');
  });

  it('treats an engine that says it is absent as unavailable', async () => {
    api.editCapability.mockResolvedValue(capability({ available: true, video: 'h264', audio: 'aac' }, null, false));
    const s = await probeFormats(1280, 720, true);
    expect(s.mp4.withAudio.available).toBe(false);
  });

  it('survives the capability call failing', async () => {
    windowCodecs({ avc: true, vp9: true, aac: true, opus: true });
    api.editCapability.mockRejectedValue(new Error('offline'));
    const s = await probeFormats(1280, 720, true);
    expect(s.mp4.withAudio.path).toBe('window');
    expect(engineLimits()).toBeNull();
  });
});

describe('engineLimits', () => {
  it('exposes the limits after a probe that found the engine', async () => {
    api.editCapability.mockResolvedValue(capability({ available: true, video: 'h264', audio: 'aac' }, null));
    await probeFormats(640, 360, true);
    expect(engineLimits()).toEqual(limits);
  });

  it('clears the limits when the engine is absent', async () => {
    api.editCapability.mockResolvedValue(capability({ available: true }, null));
    await probeFormats(640, 360, true);
    expect(engineLimits()).not.toBeNull();
    api.editCapability.mockResolvedValue(capability(null, null, false));
    await probeFormats(640, 360, true);
    expect(engineLimits()).toBeNull();
  });
});

describe('probeFormats caching', () => {
  it('returns the same result for the same size without probing again', async () => {
    windowCodecs({ avc: true, vp9: true, aac: true, opus: true });
    const first = probeFormats(800, 600, true);
    const second = probeFormats(800, 600);
    expect(second).toBe(first);
    await first;
    expect(api.editCapability).toHaveBeenCalledTimes(1);
  });

  it('probes again for a different size', async () => {
    windowCodecs({ avc: true, vp9: true, aac: true, opus: true });
    await probeFormats(800, 600, true);
    await probeFormats(801, 600);
    expect(api.editCapability).toHaveBeenCalledTimes(2);
  });

  it('probes again when forced', async () => {
    windowCodecs({ avc: true, vp9: true, aac: true, opus: true });
    await probeFormats(800, 600, true);
    await probeFormats(800, 600, true);
    expect(api.editCapability).toHaveBeenCalledTimes(2);
  });
});
