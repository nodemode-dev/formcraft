import { Emitter } from './emitter';
import { onCollection, onConnection } from '../io/events';
import { createCharacter, deleteCharacter, listCharacters, updateCharacter, type Character, type CharacterPatch, type CharacterStatus, type NewCharacter } from '../io/api-characters';

type CharacterEvents = { change: [] };

export const POLL_MS = 5000;
export const FAIL_AFTER_MS = 180000;

const stamp = (iso: string): number => Date.parse(iso) || 0;

export function isExpired(c: Character, now = Date.now()): boolean {
  return c.status === 'processing' && now - stamp(c.createdAt) > FAIL_AFTER_MS;
}

export function statusOf(c: Character, now = Date.now()): CharacterStatus {
  return isExpired(c, now) ? 'failed' : c.status;
}

export function mentionLabel(name: string): string {
  return name.replace(/[@\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

class CharacterStore {
  private items: Character[] = [];
  private readonly emitter = new Emitter<CharacterEvents>();
  private inflight: Promise<void> | null = null;
  private loaded = false;
  private broken = false;
  private timer = 0;
  private sig = '';
  private started = false;
  private again = false;

  get ready(): boolean {
    return this.loaded;
  }

  get failed(): boolean {
    return this.broken;
  }

  list(): Character[] {
    return this.items.slice();
  }

  usable(): Character[] {
    const now = Date.now();
    return this.items.filter((c) => statusOf(c, now) === 'ready' && mentionLabel(c.name) !== '');
  }

  get(id: string): Character | undefined {
    return this.items.find((c) => c.id === id);
  }

  byLabel(label: string): Character | undefined {
    const key = label.toLowerCase();
    return this.usable().find((c) => mentionLabel(c.name).toLowerCase() === key);
  }

  load(): Promise<void> {
    this.start();
    if (this.loaded) return Promise.resolve();
    return this.inflight ?? this.refresh();
  }

  refresh(): Promise<void> {
    this.start();
    if (this.inflight) {
      this.again = true;
      return this.inflight;
    }
    const run = (async (): Promise<void> => {
      try {
        this.apply(await listCharacters());
        this.broken = false;
      } catch {
        this.broken = true;
      }
      this.loaded = true;
      this.inflight = null;
      this.plan();
      this.announce(true);
      if (this.again) {
        this.again = false;
        await this.refresh();
      }
    })();
    this.inflight = run;
    return run;
  }

  async create(body: NewCharacter): Promise<Character> {
    const made = await createCharacter(body);
    this.put(made);
    return made;
  }

  async update(id: string, patch: CharacterPatch): Promise<Character> {
    const made = await updateCharacter(id, patch);
    this.put(made);
    return made;
  }

  async remove(id: string): Promise<void> {
    await deleteCharacter(id);
    this.items = this.items.filter((c) => c.id !== id);
    this.plan();
    this.announce(false);
  }

  on<K extends keyof CharacterEvents>(event: K, fn: (...args: CharacterEvents[K]) => void): () => void {
    return this.emitter.on(event, fn);
  }

  private start(): void {
    if (this.started) return;
    this.started = true;
    let lost = false;
    onConnection((state) => {
      if (state === 'retrying') lost = true;
      else if (state === 'open' && lost) {
        lost = false;
        void this.refresh();
      }
    }, false);
    onCollection((event) => {
      if (event.kind === 'character') void this.refresh();
    });
  }

  private apply(list: Character[]): void {
    this.items = list.filter((c) => c && typeof c.id === 'string').sort((a, b) => stamp(b.createdAt) - stamp(a.createdAt) || (a.id < b.id ? 1 : -1));
  }

  private put(c: Character): void {
    const rest = this.items.filter((x) => x.id !== c.id);
    this.apply([c, ...rest]);
    this.loaded = true;
    this.plan();
    this.announce(false);
  }

  private signature(): string {
    const now = Date.now();
    return JSON.stringify(this.items.map((c) => [c.id, c.name, c.description, c.imageId, statusOf(c, now), c.updatedAt]));
  }

  private announce(onlyIfChanged: boolean): void {
    const sig = this.signature();
    if (onlyIfChanged && sig === this.sig) return;
    this.sig = sig;
    this.emitter.emit('change');
  }

  private plan(): void {
    window.clearTimeout(this.timer);
    this.timer = 0;
    const now = Date.now();
    const waiting = this.items.some((c) => c.status === 'processing' && now - stamp(c.createdAt) <= FAIL_AFTER_MS + POLL_MS);
    if (!waiting) return;
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      if (document.hidden) this.plan();
      else void this.refresh();
    }, POLL_MS);
  }
}

export const characters = new CharacterStore();
