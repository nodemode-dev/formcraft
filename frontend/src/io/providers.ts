import { Emitter } from '../engine/emitter';
import { request } from './api';
import { ensureWindowKey } from './window-key';

export interface ProviderEntry { id: string; kind: 'preset' | 'custom'; name: string; base_url: string; model: string; key_ref: string }
export interface ProvidersSetting { active: string; list: ProviderEntry[] }
export interface ProviderKey { id: string; set: boolean; last4: string | null; kept: 'system' | 'file' | null }
export interface ProviderPreset { id: string; name: string; base_url: string; local: boolean }
export interface ProvidersView { providers: ProvidersSetting; assistant: { enabled: boolean }; keys: ProviderKey[]; presets: ProviderPreset[] }
export interface ProviderModel { id: string; messages: boolean }

const changes = new Emitter<{ view: [ProvidersView] }>();
let last: ProvidersView | null = null;

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  await ensureWindowKey();
  return request<T>(method, path, body);
}

function keep(view: ProvidersView): ProvidersView {
  last = view;
  changes.emit('view', view);
  return view;
}

export const loadProviders = async (): Promise<ProvidersView> => keep(await call<ProvidersView>('GET', '/providers'));
export const saveProviders = async (body: { providers?: ProvidersSetting; assistant?: { enabled: boolean } }): Promise<ProvidersView> => keep(await call<ProvidersView>('PUT', '/providers', body));
export const setProviderKey = async (id: string, key: string): Promise<ProvidersView> => keep(await call<ProvidersView>('POST', '/providers/key', { id, key }));
export const listProviderModels = async (id: string): Promise<ProviderModel[]> => (await call<{ models: ProviderModel[] }>('POST', '/providers/models', { id })).models;

export const activeProvider = (view: ProvidersView): ProviderEntry | undefined => view.providers.list.find((p) => p.id === view.providers.active);
export const isLocalProvider = (view: ProvidersView, p: ProviderEntry): boolean => p.kind === 'custom' || view.presets.some((x) => x.id === p.id && x.local);

export function watchProviders(fn: (view: ProvidersView) => void): () => void {
  const off = changes.on('view', fn);
  if (last) fn(last);
  else void loadProviders().catch(() => undefined);
  return off;
}

export interface AssistantTurn { conversation: string | null; text: string; calls: { id: string; command: string }[]; provider: string; model: string }
export interface AssistantCommand { id: string; label: string; group: string; enabled: boolean }

export const askAssistant = (question: string, commands: AssistantCommand[]): Promise<AssistantTurn> => call('POST', '/assistant/ask', { question, commands });
export const answerAssistant = (conversation: string, results: { id: string; text: string }[]): Promise<AssistantTurn> => call('POST', '/assistant/answer', { conversation, results });
