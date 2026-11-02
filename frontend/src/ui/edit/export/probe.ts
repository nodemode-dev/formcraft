import { editCapability, type EditCapability, type EditFormat, type EditLimits } from '../../../io/api-edit';
import { t } from '../../i18n';
import type { ExportPath } from './types';

export interface Choice {
  available: boolean;
  path: ExportPath | null;
  videoCodec: string;
  audioCodec: string | null;
  reason: string;
  note: string;
}

export interface FormatSupport {
  withAudio: Choice;
  videoOnly: Choice;
}

export type Support = Record<EditFormat, FormatSupport>;

interface WindowSide {
  video: boolean;
  aac: boolean;
  opus: boolean;
}

interface Key {
  width: number;
  height: number;
}

const SAMPLE_RATE = 44100;
const FORMAT_NAME: Record<EditFormat, string> = { mp4: 'MP4 (H.264)', webm: 'WebM (VP9)' };
const WINDOW_VIDEO: Record<EditFormat, 'avc' | 'vp9'> = { mp4: 'avc', webm: 'vp9' };

let cache: { key: string; value: Promise<Support> } | null = null;

async function probeWindow(width: number, height: number): Promise<Record<EditFormat, WindowSide>> {
  const none: WindowSide = { video: false, aac: false, opus: false };
  if (typeof VideoEncoder === 'undefined') return { mp4: none, webm: none };
  try {
    const mb = await import('mediabunny');
    const audioOk = typeof AudioEncoder !== 'undefined';
    const [avc, vp9, aac, opus] = await Promise.all([
      mb.canEncodeVideo('avc', { width, height }).catch(() => false),
      mb.canEncodeVideo('vp9', { width, height }).catch(() => false),
      audioOk ? mb.canEncodeAudio('aac', { numberOfChannels: 2, sampleRate: SAMPLE_RATE }).catch(() => false) : false,
      audioOk ? mb.canEncodeAudio('opus', { numberOfChannels: 2, sampleRate: SAMPLE_RATE }).catch(() => false) : false,
    ]);
    return { mp4: { video: avc, aac, opus }, webm: { video: vp9, aac: false, opus } };
  } catch {
    return { mp4: none, webm: none };
  }
}

let engineLimitsSeen: EditLimits | null = null;

export const engineLimits = (): EditLimits | null => engineLimitsSeen;

async function probeEngine(): Promise<EditCapability | null> {
  try {
    const cap = await editCapability();
    engineLimitsSeen = cap.engine ? cap.limits : null;
    return cap.engine ? cap : null;
  } catch {
    engineLimitsSeen = null;
    return null;
  }
}

function unavailable(format: EditFormat, windowSide: WindowSide, audio: boolean, engine: EditCapability | null, otherWorks: boolean): string {
  const name = FORMAT_NAME[format];
  const engineReason = engine?.formats[format]?.reason ?? '';
  if (windowSide.video && audio && !windowSide.aac && !windowSide.opus) {
    return t('{format} with sound is not available on this computer, because it cannot encode audio. Turn off the sound to export without it.').replace('{format}', name);
  }
  const lead = t('{format} is not available on this computer. This window cannot encode it here, and the export tool built into the engine cannot either.').replace('{format}', name);
  const neither = (format === 'mp4' ? t('WebM cannot be made here either') : t('MP4 cannot be made here either')) + ', ' + t('so neither format can be exported on this computer.');
  const other = !otherWorks ? neither : format === 'mp4' ? t('Export as WebM instead.') : t('Export as MP4 instead.');
  const linux = format === 'mp4' && /linux/i.test(navigator.userAgent) ? ` ${t('On Linux, H.264 export depends on the GStreamer plugins installed on your system.')}` : '';
  return `${lead} ${engineReason ? `${engineReason} ` : ''}${other}${linux}`.replace(/\s+/g, ' ').trim();
}

function choose(format: EditFormat, windowSide: WindowSide, audio: boolean, engine: EditCapability | null, otherWorks: boolean): Choice {
  const videoCodec = WINDOW_VIDEO[format];
  const wantAudio = audio;
  if (windowSide.video && (!wantAudio || windowSide.aac || windowSide.opus)) {
    const audioCodec = !wantAudio ? null : format === 'mp4' ? (windowSide.aac ? 'aac' : 'opus') : 'opus';
    const note = audioCodec === 'opus' && format === 'mp4' ? t('This computer cannot encode AAC, so the sound in this MP4 will be Opus.') : '';
    return { available: true, path: 'window', videoCodec, audioCodec, reason: '', note };
  }
  const support = engine?.formats[format];
  if (engine && support?.available) {
    return {
      available: true,
      path: 'engine',
      videoCodec: support.video ?? videoCodec,
      audioCodec: wantAudio ? support.audio ?? null : null,
      reason: '',
      note: t('This will be encoded by the engine, which is slower than the window.'),
    };
  }
  return { available: false, path: null, videoCodec, audioCodec: null, reason: unavailable(format, windowSide, audio, engine, otherWorks), note: '' };
}

async function run({ width, height }: Key): Promise<Support> {
  const [win, engine] = await Promise.all([probeWindow(width, height), probeEngine()]);
  const works = (format: EditFormat): boolean => win[format].video || !!engine?.formats[format]?.available;
  const build = (format: EditFormat): FormatSupport => {
    const other = works(format === 'mp4' ? 'webm' : 'mp4');
    return {
      withAudio: choose(format, win[format], true, engine, other),
      videoOnly: choose(format, win[format], false, engine, other),
    };
  };
  return { mp4: build('mp4'), webm: build('webm') };
}

export function probeFormats(width: number, height: number, force = false): Promise<Support> {
  const key = `${width}x${height}`;
  if (!force && cache?.key === key) return cache.value;
  const value = run({ width, height });
  cache = { key, value };
  return value;
}
