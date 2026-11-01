import { Emitter } from './emitter';

export interface Command {
  id: string;
  label: string | (() => string);
  keys?: string[];
  run(): void | Promise<void>;
  enabled?(): boolean;
  checked?(): boolean;
  group?: string;
}

type CommandEvents = {
  change: [];
  error: [id: string, error: unknown];
};

class Commands {
  private readonly map = new Map<string, Command>();
  private readonly emitter = new Emitter<CommandEvents>();

  register(cmd: Command | readonly Command[]): () => void {
    const list = Array.isArray(cmd) ? (cmd as readonly Command[]) : [cmd as Command];
    for (const c of list) {
      if (this.map.has(c.id)) throw new Error(`duplicate command: ${c.id}`);
    }
    for (const c of list) this.map.set(c.id, c);
    this.emitter.emit('change');
    return () => {
      let removed = false;
      for (const c of list) removed = this.map.delete(c.id) || removed;
      if (removed) this.emitter.emit('change');
    };
  }

  get(id: string): Command | undefined {
    return this.map.get(id);
  }

  all(): Command[] {
    return Array.from(this.map.values());
  }

  label(cmd: Command): string {
    return typeof cmd.label === 'function' ? cmd.label() : cmd.label;
  }

  enabled(cmd: Command): boolean {
    try {
      return cmd.enabled ? cmd.enabled() : true;
    } catch {
      return false;
    }
  }

  checked(cmd: Command): boolean {
    try {
      return cmd.checked ? cmd.checked() : false;
    } catch {
      return false;
    }
  }

  async run(id: string): Promise<boolean> {
    const cmd = this.map.get(id);
    if (!cmd || !this.enabled(cmd)) return false;
    try {
      await cmd.run();
      return true;
    } catch (err) {
      console.error('[command]', id, err);
      this.emitter.emit('error', id, err);
      return false;
    }
  }

  refresh(): void {
    this.emitter.emit('change');
  }

  on<K extends keyof CommandEvents>(event: K, fn: (...args: CommandEvents[K]) => void): () => void {
    return this.emitter.on(event, fn);
  }
}

export const commands = new Commands();
