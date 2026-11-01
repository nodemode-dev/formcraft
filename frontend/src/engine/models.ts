import { Emitter } from './emitter';
import { ApiError, listModels, type InputLimit, type InputName, type ModelOption, type Provider, type WindowModel } from '../io/api';
import { t } from '../ui/i18n';
import { toast } from '../ui/toasts';

type ModelEvents = {
  change: [];
  selected: [page: string, model: WindowModel];
};

const FAMILY_ORDER = [
  'seedance',
  'veo',
  'kling',
  'sora',
  'minimax',
  'hailuo',
  'grok',
  'vidu',
  'wan',
  'ltx',
  'pixverse',
  'nano banana',
  'seedream',
  'gpt image',
  'flux',
  'qwen',
  'ideogram',
  'recraft',
  'imagen',
  'hunyuan 3d',
  'tripo',
  'meshy',
  'rodin',
  'trellis',
  'marble',
];

const rankOf = (family: string): number => {
  const i = FAMILY_ORDER.indexOf(family.trim().toLowerCase());
  return i < 0 ? FAMILY_ORDER.length : i;
};

function byFamilyThenNewest(a: WindowModel, b: WindowModel): number {
  return (
    rankOf(a.family) - rankOf(b.family) ||
    a.family.localeCompare(b.family, undefined, { sensitivity: 'base', numeric: true }) ||
    (b.released ?? '').localeCompare(a.released ?? '') ||
    b.label.localeCompare(a.label, undefined, { numeric: true, sensitivity: 'base' })
  );
}

const norm = (id: string): string => id.trim().toLowerCase().replace(/[._]/g, '-');
const same = (a: unknown, b: unknown): boolean => a === b || (typeof a !== 'object' && typeof b !== 'object' && String(a) === String(b));

function nearest(value: number, list: readonly number[]): number {
  let best = list[0];
  let gap = Math.abs(value - best);
  for (const c of list) {
    const g = Math.abs(value - c);
    if (g < gap || (g === gap && c > best)) {
      best = c;
      gap = g;
    }
  }
  return best;
}

function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function fitNumber(o: ModelOption, raw: number): number {
  let x = raw;
  if (o.min !== undefined) x = Math.max(o.min, x);
  if (o.max !== undefined) x = Math.min(o.max, x);
  if (o.step !== undefined && o.step > 0) {
    const base = o.min ?? 0;
    x = base + Math.round((x - base) / o.step + 1e-9) * o.step;
    if (o.max !== undefined) x = Math.min(o.max, x);
    x = Number(x.toFixed(6));
  }
  if (o.type === 'int') x = Math.round(x + 1e-9);
  return x;
}

const fallbackOf = (o: ModelOption): unknown => (o.default !== undefined ? o.default : o.required && o.type === 'enum' && o.values?.length === 1 ? o.values[0] : undefined);

export function optionDefaults(model: WindowModel): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const o of model.options) {
    const d = fallbackOf(o);
    if (d !== undefined) out[o.key] = d;
    else if (o.key === 'count') out[o.key] = o.min ?? 1;
  }
  return out;
}

function settle(o: ModelOption, v: unknown): unknown {
  const fallback = fallbackOf(o);
  if (v === undefined || v === null) return fallback;
  switch (o.type) {
    case 'enum': {
      const list = o.values ?? [];
      const hit = list.find((x) => same(x, v));
      if (hit !== undefined) return hit;
      const n = toNumber(v);
      if (o.key === 'durationSec' && n !== null) {
        const nums = list.filter((x): x is number => typeof x === 'number');
        if (nums.length) return nearest(n, nums);
      }
      return fallback;
    }
    case 'int':
    case 'number': {
      const n = toNumber(v);
      return n === null ? fallback : fitNumber(o, n);
    }
    case 'bool':
      return typeof v === 'boolean' ? v : fallback;
    case 'string':
      return typeof v === 'string' && v !== '' ? v : fallback;
    default:
      return fallback;
  }
}

export function reconcile(model: WindowModel, values: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const o of model.options) {
    const v = settle(o, values[o.key]);
    if (v !== undefined) out[o.key] = v;
  }
  for (const o of model.options) {
    if (!o.requires || !(o.key in out)) continue;
    const met = Object.entries(o.requires).every(([k, allowed]) => k in out && allowed.some((a) => same(a, out[k])));
    if (!met) delete out[o.key];
  }
  return out;
}

export function missing(model: WindowModel, values: Record<string, unknown>): string[] {
  const out = reconcile(model, values);
  const live = (o: ModelOption): boolean => !o.requires || Object.entries(o.requires).every(([k, allowed]) => k in out && allowed.some((a) => same(a, out[k])));
  return model.options.filter((o) => o.required && live(o) && !(o.key in out)).map((o) => o.key);
}

export function promptNeed(model: WindowModel, present: Record<string, number> = {}): 'required' | 'optional' | 'none' {
  if (model.prompt.field === null) return 'none';
  const fits = (when: Record<string, unknown>): boolean =>
    Object.entries(when).every(([k, w]) => {
      if (!(k in model.inputs)) return true;
      const n = present[k] ?? 0;
      if (w === true) return n >= 1;
      if (w === false) return n === 0;
      if (typeof w === 'object' && w !== null) {
        const min = (w as { min?: unknown }).min;
        return n >= (typeof min === 'number' ? min : 1);
      }
      return true;
    });
  const hits = model.routes.filter((r) => fits(r.when));
  if (hits.length > 0 && hits.every((r) => r.prompt === false)) return 'optional';
  return model.prompt.required ? 'required' : 'optional';
}

export function acceptsInput(model: WindowModel, name: string): boolean {
  const limit = model.inputs[name as InputName];
  return !!limit && limit.max > 0;
}

export function inputLimits(model: WindowModel, name: string): InputLimit | null {
  const limit = model.inputs[name as InputName];
  return limit ? { ...limit, min: limit.min ?? 0, max: limit.max ?? 0 } : null;
}

export function inputModes(model: WindowModel): { keyframe: boolean; reference: boolean } {
  const wants = (names: string[]): boolean =>
    model.routes.some((r) => names.some((n) => {
      const w = r.when[n];
      return w === true || (typeof w === 'object' && w !== null);
    }));
  return {
    keyframe: acceptsInput(model, 'startFrame') && wants(['startFrame', 'endFrame']),
    reference: wants(['referenceImages', 'referenceVideos', 'referenceAudios']),
  };
}

class ModelStore {
  readonly optionDefaults = optionDefaults;
  readonly reconcile = reconcile;
  readonly missing = missing;
  readonly promptNeed = promptNeed;
  readonly acceptsInput = acceptsInput;
  readonly inputLimits = inputLimits;
  readonly inputModes = inputModes;

  private readonly emitter = new Emitter<ModelEvents>();
  private readonly byId = new Map<string, WindowModel>();
  private readonly picks = new Map<string, string>();
  private readonly sigs = new Map<string, string>();
  private readonly pageCache = new Map<string, WindowModel[]>();
  private defaults: Record<string, string> = {};
  private keys: Record<Provider, { configured: boolean }> = { fal: { configured: false }, worldlabs: { configured: false } };
  private inflight: Promise<void> | null = null;
  private loaded = false;
  private broken = false;

  get ready(): boolean {
    return this.loaded;
  }

  get failed(): boolean {
    return this.broken && !this.loaded;
  }

  get loading(): boolean {
    return this.inflight !== null;
  }

  configured(provider: Provider): boolean {
    return this.keys[provider]?.configured === true;
  }

  load(): Promise<void> {
    if (this.loaded) return Promise.resolve();
    return this.inflight ?? this.pull();
  }

  async refresh(): Promise<void> {
    if (this.inflight) await this.inflight.catch(() => undefined);
    return this.pull();
  }

  list(page: string): WindowModel[] {
    let hit = this.pageCache.get(page);
    if (!hit) {
      hit = Array.from(this.byId.values()).filter((m) => m.pages.includes(page)).sort(byFamilyThenNewest);
      this.pageCache.set(page, hit);
    }
    return hit.slice();
  }

  get(id: string): WindowModel | undefined {
    return this.byId.get(norm(id));
  }

  defaultFor(page: string): string | null {
    const wanted = this.defaults[page];
    if (wanted) {
      const m = this.get(wanted);
      if (m && m.pages.includes(page)) return m.id;
    }
    const list = this.list(page);
    return (list.find((m) => m.available) ?? list[0])?.id ?? null;
  }

  selected(page: string): WindowModel | null {
    const picked = this.picks.get(page);
    if (picked) {
      const m = this.get(picked);
      if (m && m.pages.includes(page)) return m;
    }
    const id = this.defaultFor(page);
    return id ? (this.get(id) ?? null) : null;
  }

  select(page: string, id: string): void {
    const m = this.get(id);
    if (!m || !m.pages.includes(page)) return;
    const before = this.selected(page);
    this.picks.set(page, m.id);
    if (before?.id !== m.id) this.emitter.emit('selected', page, m);
  }

  on<K extends keyof ModelEvents>(event: K, fn: (...args: ModelEvents[K]) => void): () => void {
    return this.emitter.on(event, fn);
  }

  private pull(): Promise<void> {
    const run = (async (): Promise<void> => {
      let failure: unknown = null;
      try {
        const res = await listModels();
        this.inflight = null;
        this.apply(res.models, res.defaults ?? {}, res.providers);
        return;
      } catch (err) {
        failure = err;
      }
      this.inflight = null;
      this.broken = true;
      if (!this.loaded) this.complain(failure);
      else console.error('[models]', failure);
      this.emitter.emit('change');
    })();
    this.inflight = run;
    return run;
  }

  private complain(err: unknown): void {
    const detail = err instanceof ApiError ? err.message.trim() : '';
    toast(`${t('The model list could not be loaded')}.${detail ? ` ${detail}` : ''}`, 'error', {
      key: 'models:load',
      actions: [{ label: t('Retry'), run: () => void this.load() }],
    });
  }

  private apply(list: WindowModel[], defaults: Record<string, string>, providers: Record<Provider, { configured: boolean }> | undefined): void {
    const pages = new Set<string>([...Object.keys(this.defaults), ...this.picks.keys(), ...Object.keys(defaults)]);
    for (const m of this.byId.values()) for (const p of m.pages) pages.add(p);
    const before = new Map<string, string>();
    for (const page of pages) {
      const m = this.selected(page);
      if (m) before.set(page, this.sigs.get(m.id) ?? '');
    }
    this.byId.clear();
    this.sigs.clear();
    this.pageCache.clear();
    for (const m of list) {
      if (!m || typeof m.id !== 'string' || !Array.isArray(m.pages)) continue;
      this.byId.set(norm(m.id), m);
      this.sigs.set(m.id, JSON.stringify(m));
    }
    this.defaults = defaults;
    if (providers) this.keys = providers;
    this.loaded = true;
    this.broken = false;
    for (const m of list) for (const p of m.pages ?? []) pages.add(p);
    this.emitter.emit('change');
    for (const page of pages) {
      const m = this.selected(page);
      if (m && before.get(page) !== this.sigs.get(m.id)) this.emitter.emit('selected', page, m);
    }
  }
}

export const models = new ModelStore();
