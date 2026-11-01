import { Emitter } from './emitter';

export type CreatePageId = 'image' | 'video' | 'audio' | 'object' | 'world';
export type InputMode = 'keyframe' | 'reference';
export type MediaValue = Record<string, string | string[]>;
export type StateKey = 'text' | 'modelId' | 'options' | 'media' | 'mode';

export interface PageState {
  text: string;
  modelId: string;
  options: Record<string, unknown>;
  media: MediaValue;
  mode: InputMode;
}

type StoreEvents = {
  change: [page: CreatePageId, keys: ReadonlySet<StateKey>, source: string];
  replan: [];
};

export const PAGE_IDS: readonly CreatePageId[] = ['image', 'video', 'audio', 'object', 'world'];
export const isCreatePage = (id: unknown): id is CreatePageId => typeof id === 'string' && (PAGE_IDS as readonly string[]).includes(id);

const blank = (): PageState => ({ text: '', modelId: '', options: {}, media: {}, mode: 'keyframe' });

const clone = (s: PageState): PageState => ({ text: s.text, modelId: s.modelId, options: { ...s.options }, media: copyMedia(s.media), mode: s.mode });

function copyMedia(media: MediaValue): MediaValue {
  const out: MediaValue = {};
  for (const [k, v] of Object.entries(media)) out[k] = Array.isArray(v) ? v.slice() : v;
  return out;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

class PromptStore {
  private readonly states = new Map<CreatePageId, PageState>();
  private readonly emitter = new Emitter<StoreEvents>();

  get(page: CreatePageId): PageState {
    return clone(this.states.get(page) ?? blank());
  }

  patch(page: CreatePageId, patch: Partial<PageState>, source: string): void {
    const now = this.states.get(page) ?? blank();
    const next = clone(now);
    const changed = new Set<StateKey>();
    const forced = source !== 'ui';
    for (const key of Object.keys(patch) as StateKey[]) {
      const value = patch[key];
      if (value === undefined) continue;
      if (key === 'text' && typeof value === 'string') next.text = value;
      else if (key === 'modelId' && typeof value === 'string') next.modelId = value;
      else if (key === 'mode' && (value === 'keyframe' || value === 'reference')) next.mode = value;
      else if (key === 'options' && typeof value === 'object') next.options = { ...(value as Record<string, unknown>) };
      else if (key === 'media' && typeof value === 'object') next.media = copyMedia(value as MediaValue);
      else continue;
      if (forced || !same(now[key], next[key])) changed.add(key);
    }
    this.states.set(page, next);
    if (changed.size) this.emitter.emit('change', page, changed, source);
  }

  replan(): void {
    this.emitter.emit('replan');
  }

  on<K extends keyof StoreEvents>(event: K, fn: (...args: StoreEvents[K]) => void): () => void {
    return this.emitter.on(event, fn);
  }
}

export const promptStore = new PromptStore();
