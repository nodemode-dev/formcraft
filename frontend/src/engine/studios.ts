import { Emitter } from './emitter';

export type StudioKind = 'studio' | 'tool' | 'library';

export interface Studio {
  id: string;
  label: string;
  icon: string;
  kind: StudioKind;
  parent?: string;
}

type StudioEvents = {
  active: [id: string, previous: string];
  reselect: [id: string];
  register: [studio: Studio];
};

class Studios {
  private readonly map = new Map<string, Studio>();
  private readonly remembered = new Map<string, string>();
  private readonly emitter = new Emitter<StudioEvents>();
  private current = '';

  register(studio: Studio | readonly Studio[]): void {
    const list = Array.isArray(studio) ? (studio as readonly Studio[]) : [studio as Studio];
    for (const s of list) {
      if (this.map.has(s.id)) throw new Error(`duplicate studio: ${s.id}`);
      if (s.parent && !this.map.has(s.parent)) throw new Error(`unknown parent studio: ${s.parent}`);
      this.map.set(s.id, { ...s });
      this.emitter.emit('register', s);
    }
  }

  all(): Studio[] {
    return Array.from(this.map.values());
  }

  get(id: string): Studio | undefined {
    return this.map.get(id);
  }

  roots(): Studio[] {
    return this.all().filter((s) => !s.parent);
  }

  pages(parentId: string): Studio[] {
    return this.all().filter((s) => s.parent === parentId);
  }

  rootOf(id: string): string {
    let at = this.map.get(id);
    while (at?.parent) at = this.map.get(at.parent);
    return at?.id ?? '';
  }

  get active(): string {
    return this.current;
  }

  get activeRoot(): string {
    return this.rootOf(this.current);
  }

  pageOf(parentId: string): string {
    return this.remembered.get(parentId) ?? this.pages(parentId)[0]?.id ?? '';
  }

  activate(id: string): boolean {
    let target = this.map.get(id);
    if (!target) return false;
    if (!target.parent) {
      const page = this.pageOf(target.id);
      if (page) target = this.map.get(page) ?? target;
    }
    if (target.parent) this.remembered.set(target.parent, target.id);
    if (target.id === this.current) {
      this.emitter.emit('reselect', target.id);
      return true;
    }
    const previous = this.current;
    this.current = target.id;
    this.emitter.emit('active', target.id, previous);
    return true;
  }

  on<K extends keyof StudioEvents>(event: K, fn: (...args: StudioEvents[K]) => void): () => void {
    return this.emitter.on(event, fn);
  }
}

export const studios = new Studios();
