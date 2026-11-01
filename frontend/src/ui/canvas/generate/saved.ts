const KEY = 'formcraft.canvas.generate';

export interface Saved {
  modelId: string;
  options: Record<string, unknown>;
}

export function readSaved(): Saved {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Saved> | null;
    if (!raw || typeof raw !== 'object') return { modelId: '', options: {} };
    const options = raw.options && typeof raw.options === 'object' && !Array.isArray(raw.options) ? { ...raw.options } : {};
    return { modelId: typeof raw.modelId === 'string' ? raw.modelId : '', options };
  } catch {
    return { modelId: '', options: {} };
  }
}

export function writeSaved(patch: Partial<Saved>): void {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readSaved(), ...patch }));
  } catch {
    return;
  }
}
