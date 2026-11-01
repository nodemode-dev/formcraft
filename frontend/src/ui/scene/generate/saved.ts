const KEY = 'formcraft.scene.generate';

export interface Saved {
  open: boolean;
  modelId: string;
  options: Record<string, unknown>;
  mode: 'manual' | 'prompted';
}

const BLANK: Saved = { open: false, modelId: '', options: {}, mode: 'manual' };

export function readSaved(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
    if (!raw || typeof raw !== 'object') return { ...BLANK };
    const options = raw.options && typeof raw.options === 'object' && !Array.isArray(raw.options) ? { ...raw.options } : {};
    return { open: raw.open === true, modelId: typeof raw.modelId === 'string' ? raw.modelId : '', options, mode: raw.mode === 'prompted' ? 'prompted' : 'manual' };
  } catch {
    return { ...BLANK };
  }
}

export function writeSaved(patch: Partial<Saved>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readSaved(), ...patch }));
  } catch {
    return;
  }
}
