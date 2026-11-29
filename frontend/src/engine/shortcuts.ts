import { Emitter } from './emitter';
import { PRESETS, presetKeys, type PresetId } from './shortcut-presets';

export type Surface = 'global' | 'create' | 'canvas' | 'scene' | 'board' | 'edit';
export { PRESETS, type PresetId };

export const SURFACES: readonly Surface[] = ['global', 'create', 'canvas', 'scene', 'board', 'edit'];

export const STORAGE_KEY = 'formcraft.shortcuts';

export interface ShortcutDef {
  action: string;
  surface?: Surface;
  keys: string[];
  blender?: string[];
  group?: string;
  allowWhileTyping?: boolean;
}

export interface ShortcutAction {
  action: string;
  surface: Surface;
  group: string;
  bindings: string[];
  defaults: string[];
  customised: boolean;
  allowWhileTyping: boolean;
}

export interface KeyLike {
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

export interface ResolveOptions {
  typing?: boolean;
  enabled?: (action: string) => boolean;
}

interface Saved {
  preset: PresetId;
  overrides: Record<string, string[]>;
}

const MODIFIER_CODES = new Set([
  'ControlLeft', 'ControlRight', 'ShiftLeft', 'ShiftRight', 'AltLeft', 'AltRight', 'MetaLeft', 'MetaRight', 'OSLeft', 'OSRight',
]);

const MOD_ORDER = ['Mod', 'Ctrl', 'Alt', 'Shift'] as const;

const CODE_LABELS: Record<string, string> = {
  Comma: ',', Period: '.', Slash: '/', Backslash: '\\', BracketLeft: '[', BracketRight: ']', Minus: '-', Equal: '=',
  Semicolon: ';', Quote: "'", Backquote: '`', IntlBackslash: '\\', Space: 'Space', Enter: 'Enter', Escape: 'Esc', Tab: 'Tab',
  Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .', NumpadEnter: 'Num Enter',
};

const MAC_ORDER = ['Ctrl', 'Alt', 'Shift', 'Mod'] as const;
const MAC_GLYPHS: Record<string, string> ={ Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧' };
const MAC_CODE_GLYPHS: Record<string, string> = {
  Enter: '↩', Escape: 'Esc', Backspace: '⌫', Delete: '⌦', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
};

function detectMac(): boolean {
  try {
    return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  } catch {
    return false;
  }
}

function codeLabel(code: string): string {
  if (CODE_LABELS[code]) return CODE_LABELS[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return `Num ${code.slice(6)}`;
  return code;
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function coAvailable(a: Surface, b: Surface): boolean {
  return a === b || a === 'global' || b === 'global';
}

function shadows(a: { action: string; surface: Surface }, b: { action: string; surface: Surface }): boolean {
  const [scoped, base] = a.surface === 'global' ? [b, a] : [a, b];
  return scoped.surface !== 'global' && base.surface === 'global' && scoped.action === `${scoped.surface}.${base.action}`;
}

class Shortcuts {
  private readonly defs = new Map<string, Required<ShortcutDef>>();
  private readonly emitter = new Emitter<{ change: [] }>();
  private overrides: Record<string, string[]> = {};
  private presetId: PresetId = 'standard';
  private mac = detectMac();

  constructor() {
    this.load();
  }

  setPlatform(mac: boolean): void {
    this.mac = mac;
  }

  get isMac(): boolean {
    return this.mac;
  }

  get preset(): PresetId {
    return this.presetId;
  }

  setPreset(id: PresetId): void {
    if (this.presetId === id) return;
    this.presetId = id;
    this.save();
    this.emitter.emit('change');
  }

  define(def: ShortcutDef | readonly ShortcutDef[]): void {
    const list = Array.isArray(def) ? (def as readonly ShortcutDef[]) : [def as ShortcutDef];
    for (const d of list) {
      if (this.defs.has(d.action)) throw new Error(`duplicate shortcut action: ${d.action}`);
      this.defs.set(d.action, {
        action: d.action,
        surface: d.surface ?? 'global',
        keys: d.keys.map((k) => this.normalize(k)),
        blender: d.blender ? d.blender.map((k) => this.normalize(k)) : [],
        group: d.group ?? '',
        allowWhileTyping: d.allowWhileTyping === true,
      });
    }
    this.emitter.emit('change');
  }

  adopt(list: Iterable<{ id: string; keys?: string[]; group?: string }>, surface: Surface = 'global'): void {
    const fresh: ShortcutDef[] = [];
    for (const c of list) {
      if (!c.keys || !c.keys.length || this.defs.has(c.id)) continue;
      const chorded = c.keys.every((k) => /^(Mod|Ctrl|Meta)\+/.test(k) && !/^(KeyA|KeyC|KeyV|KeyX|KeyZ|KeyY)$/.test(k.split('+').pop() ?? ''));
      fresh.push({ action: c.id, surface, keys: c.keys, group: c.group, allowWhileTyping: chorded });
    }
    if (fresh.length) this.define(fresh);
  }

  has(action: string): boolean {
    return this.defs.has(action);
  }

  normalize(binding: string): string {
    const parts = binding.split('+').map((p) => p.trim()).filter(Boolean);
    const code = parts.pop();
    if (!code) throw new Error(`empty key binding: "${binding}"`);
    const mods = new Set<string>();
    for (const p of parts) {
      const m = MOD_ORDER.find((x) => x.toLowerCase() === p.toLowerCase());
      if (!m) throw new Error(`unknown modifier "${p}" in "${binding}"`);
      mods.add(m);
    }
    return [...MOD_ORDER.filter((m) => mods.has(m)), code].join('+');
  }

  parse(ev: KeyLike): string | null {
    if (!ev.code || MODIFIER_CODES.has(ev.code) || ev.code === 'Unidentified') return null;
    const mod = this.mac ? ev.metaKey : ev.ctrlKey;
    const other = this.mac ? ev.ctrlKey : ev.metaKey;
    return `${mod ? 'Mod+' : ''}${other ? 'Ctrl+' : ''}${ev.altKey ? 'Alt+' : ''}${ev.shiftKey ? 'Shift+' : ''}${ev.code}`;
  }

  defaults(action: string): string[] {
    const d = this.defs.get(action);
    if (!d) return [];
    const table = presetKeys(this.presetId, action);
    if (table) return table.map((k) => this.normalize(k));
    return this.presetId === 'blender' && d.blender.length ? [...d.blender] : [...d.keys];
  }

  overrideCount(): number {
    let n = 0;
    for (const action of Object.keys(this.overrides)) if (this.defs.has(action) && this.isCustomised(action)) n++;
    return n;
  }

  exportJson(): string {
    const overrides: Record<string, string[]> = {};
    for (const [action, list] of Object.entries(this.overrides)) overrides[action] = [...list];
    return JSON.stringify({ app: 'formcraft', kind: 'shortcuts', version: 1, preset: this.presetId, overrides }, null, 2);
  }

  importJson(text: string): number {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('not json');
    }
    const src = data as { preset?: unknown; overrides?: unknown } | null;
    if (!src || typeof src !== 'object' || !src.overrides || typeof src.overrides !== 'object' || Array.isArray(src.overrides)) throw new Error('no bindings');
    const next: Record<string, string[]> = {};
    for (const [action, list] of Object.entries(src.overrides as Record<string, unknown>)) {
      if (!Array.isArray(list) || !list.every((x) => typeof x === 'string')) continue;
      try {
        next[action] = (list as string[]).map((b) => this.normalize(b));
      } catch {
        continue;
      }
    }
    if (PRESETS.some((p) => p.id === src.preset)) this.presetId = src.preset as PresetId;
    this.overrides = next;
    this.save();
    this.emitter.emit('change');
    return this.overrideCount();
  }

  bindings(action: string): string[] {
    const o = this.overrides[action];
    return o ? [...o] : this.defaults(action);
  }

  isCustomised(action: string): boolean {
    const o = this.overrides[action];
    return o !== undefined && !sameList(o, this.defaults(action));
  }

  entry(action: string): ShortcutAction | undefined {
    const d = this.defs.get(action);
    if (!d) return undefined;
    return {
      action,
      surface: d.surface,
      group: d.group,
      bindings: this.bindings(action),
      defaults: this.defaults(action),
      customised: this.isCustomised(action),
      allowWhileTyping: d.allowWhileTyping,
    };
  }

  actions(surface?: Surface): ShortcutAction[] {
    const out: ShortcutAction[] = [];
    for (const d of this.defs.values()) {
      if (surface && d.surface !== surface) continue;
      const e = this.entry(d.action);
      if (e) out.push(e);
    }
    return out;
  }

  set(action: string, bindings: string[]): void {
    if (!this.defs.has(action)) return;
    const next = bindings.map((b) => this.normalize(b));
    if (sameList(next, this.defaults(action))) delete this.overrides[action];
    else this.overrides[action] = next;
    this.save();
    this.emitter.emit('change');
  }

  conflicts(binding: string, surface: Surface, except?: string): ShortcutAction[] {
    const b = this.normalize(binding);
    const out: ShortcutAction[] = [];
    const own = except ? this.defs.get(except) : undefined;
    for (const d of this.defs.values()) {
      if (d.action === except || !coAvailable(d.surface, surface)) continue;
      if (own && shadows(own, d)) continue;
      if (this.bindings(d.action).includes(b)) {
        const e = this.entry(d.action);
        if (e) out.push(e);
      }
    }
    return out;
  }

  assign(action: string, binding: string, steal = false): ShortcutAction[] {
    const d = this.defs.get(action);
    if (!d) return [];
    const b = this.normalize(binding);
    const clash = this.conflicts(b, d.surface, action);
    if (clash.length && !steal) return clash;
    for (const c of clash) this.overrides[c.action] = c.bindings.filter((x) => x !== b);
    this.overrides[action] = [b];
    this.save();
    this.emitter.emit('change');
    return [];
  }

  revert(action: string): void {
    if (this.overrides[action] === undefined) return;
    delete this.overrides[action];
    this.save();
    this.emitter.emit('change');
  }

  resetSurface(surface: Surface): void {
    let changed = false;
    for (const d of this.defs.values()) {
      if (d.surface === surface && this.overrides[d.action] !== undefined) {
        delete this.overrides[d.action];
        changed = true;
      }
    }
    if (!changed) return;
    this.save();
    this.emitter.emit('change');
  }

  resetAll(): void {
    this.overrides = {};
    this.save();
    this.emitter.emit('change');
  }

  resolve(ev: KeyLike, surface: Surface, opts: ResolveOptions = {}): string | null {
    const binding = this.parse(ev);
    if (!binding) return null;
    const order: Surface[] = surface === 'global' ? ['global'] : [surface, 'global'];
    for (const s of order) {
      for (const d of this.defs.values()) {
        if (d.surface !== s) continue;
        if (opts.typing && !d.allowWhileTyping) continue;
        if (!this.bindings(d.action).includes(binding)) continue;
        if (opts.enabled && !opts.enabled(d.action)) continue;
        return d.action;
      }
    }
    return null;
  }

  format(binding: string): string {
    const parts = binding.split('+');
    const code = parts.pop() ?? '';
    if (this.mac) {
      const glyphs = MAC_ORDER.filter((m) => parts.includes(m)).map((m) => MAC_GLYPHS[m]).join('');
      return glyphs + (MAC_CODE_GLYPHS[code] ?? codeLabel(code));
    }
    const names = MOD_ORDER.filter((m) => parts.includes(m)).map((m) => (m === 'Mod' ? 'Ctrl' : m === 'Ctrl' ? 'Meta' : m));
    return [...names, codeLabel(code)].join('+');
  }

  label(action: string): string {
    const first = this.bindings(action)[0];
    return first ? this.format(first) : '';
  }

  on(event: 'change', fn: () => void): () => void {
    return this.emitter.on(event, fn);
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as Partial<Saved>;
      if (PRESETS.some((p) => p.id === saved.preset)) this.presetId = saved.preset as PresetId;
      if (saved.overrides && typeof saved.overrides === 'object') {
        for (const [action, list] of Object.entries(saved.overrides)) {
          if (!Array.isArray(list) || !list.every((x) => typeof x === 'string')) continue;
          try {
            this.overrides[action] = list.map((b) => this.normalize(b));
          } catch {
            continue;
          }
        }
      }
    } catch {
      this.overrides = {};
      this.presetId = 'standard';
    }
  }

  private save(): void {
    try {
      const saved: Saved = { preset: this.presetId, overrides: this.overrides };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
    } catch {
      return;
    }
  }
}

export const shortcuts = new Shortcuts();
