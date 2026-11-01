const KEY = 'formcraft.sceneOutputs';
const MAX_STEM = 40;

type NameSource = () => string | null;

export interface Reserved {
  readonly name: string;
  readonly stem: string;
  readonly number: number;
  commit(): void;
}

let source: NameSource = () => null;

export function setSceneNameSource(next: NameSource): void {
  source = next;
}

export function slug(text: string): string {
  const flat = text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '');
  return flat.slice(0, MAX_STEM).replace(/-+$/, '');
}

function counters(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(raw)) if (typeof v === 'number' && Number.isFinite(v) && v >= 0) out[k] = Math.floor(v);
    return out;
  } catch {
    return {};
  }
}

export function reserveName(ext: 'png' | 'mp4'): Reserved {
  let label: string | null = null;
  try {
    label = source();
  } catch {
    label = null;
  }
  const stem = ['scene', slug(label ?? '')].filter(Boolean).join('-');
  const key = `${stem}.${ext}`;
  const number = (counters()[key] ?? 0) + 1;
  return {
    name: `${stem}-${number}.${ext}`,
    stem,
    number,
    commit() {
      const all = counters();
      all[key] = Math.max(all[key] ?? 0, number);
      try {
        localStorage.setItem(KEY, JSON.stringify(all));
      } catch {
        return;
      }
    },
  };
}
