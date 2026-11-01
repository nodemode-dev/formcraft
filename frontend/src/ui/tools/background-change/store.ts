import { Emitter } from '../../../engine/emitter';

export type CardStatus = 'pending' | 'complete' | 'failed';

export interface VfxEntry {
  id: string;
  jobId: string | null;
  status: CardStatus;
  sourceId: string;
  referenceId: string;
  maskId: string | null;
  prompt: string;
  model: string;
  modelLabel: string;
  resolution: string | null;
  options: Record<string, unknown>;
  createdAt: number;
  resultId: string | null;
  error: string | null;
}

export type VfxTab = 'history' | 'examples';

const PREFIX = 'formcraft.backgroundChange.';
export const HISTORY_CAP = 60;

function read(key: string): string | null {
  try {
    return localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(PREFIX + key);
    else localStorage.setItem(PREFIX + key, value);
  } catch {
    return;
  }
}

const isStr = (v: unknown): v is string => typeof v === 'string';

function revive(raw: unknown): VfxEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!isStr(r.id) || !isStr(r.sourceId) || !isStr(r.referenceId)) return null;
  const status: CardStatus = r.status === 'complete' || r.status === 'failed' ? r.status : 'pending';
  return {
    id: r.id,
    jobId: isStr(r.jobId) ? r.jobId : null,
    status,
    sourceId: r.sourceId,
    referenceId: r.referenceId,
    maskId: isStr(r.maskId) ? r.maskId : null,
    prompt: isStr(r.prompt) ? r.prompt : '',
    model: isStr(r.model) ? r.model : '',
    modelLabel: isStr(r.modelLabel) ? r.modelLabel : '',
    resolution: isStr(r.resolution) ? r.resolution : null,
    options: r.options && typeof r.options === 'object' && !Array.isArray(r.options) ? (r.options as Record<string, unknown>) : {},
    createdAt: typeof r.createdAt === 'number' ? r.createdAt : Date.now(),
    resultId: isStr(r.resultId) ? r.resultId : null,
    error: isStr(r.error) ? r.error : null,
  };
}

type StoreEvents = { change: [] };

class VfxStore {
  private readonly emitter = new Emitter<StoreEvents>();
  private list: VfxEntry[] = [];

  constructor() {
    try {
      const parsed: unknown = JSON.parse(read('history') ?? '[]');
      if (Array.isArray(parsed)) this.list = parsed.map(revive).filter((e): e is VfxEntry => e !== null).slice(0, HISTORY_CAP);
    } catch {
      this.list = [];
    }
  }

  on(fn: () => void): () => void {
    return this.emitter.on('change', fn);
  }

  entries(): readonly VfxEntry[] {
    return this.list;
  }

  get(id: string): VfxEntry | undefined {
    return this.list.find((e) => e.id === id);
  }

  add(entry: VfxEntry): void {
    this.list = [entry, ...this.list].slice(0, HISTORY_CAP);
    this.commit();
  }

  patch(id: string, patch: Partial<VfxEntry>): void {
    const i = this.list.findIndex((e) => e.id === id);
    if (i < 0) return;
    this.list = this.list.map((e, n) => (n === i ? { ...e, ...patch } : e));
    this.commit();
  }

  remove(id: string): void {
    this.list = this.list.filter((e) => e.id !== id);
    this.commit();
  }

  private commit(): void {
    write('history', JSON.stringify(this.list));
    this.emitter.emit('change');
  }
}

export const vfx = new VfxStore();

export const settings = {
  prompt: (): string => read('prompt') ?? '',
  setPrompt: (v: string): void => write('prompt', v === '' ? null : v),
  model: (): string => read('model') ?? '',
  setModel: (v: string): void => write('model', v),
  tab: (): VfxTab => (read('tab') === 'examples' ? 'examples' : 'history'),
  setTab: (v: VfxTab): void => write('tab', v),
  options(): Record<string, Record<string, unknown>> {
    try {
      const v: unknown = JSON.parse(read('options') ?? '{}');
      return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, Record<string, unknown>>) : {};
    } catch {
      return {};
    }
  },
  setOptions: (v: Record<string, Record<string, unknown>>): void => write('options', JSON.stringify(v)),
};
