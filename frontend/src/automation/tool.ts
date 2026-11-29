import { secondsToTicks } from '../engine/edit/time';
import type { Tick } from '../engine/edit/types';
import type { ToolAnnotations, ToolImage, ToolResult } from '../io/api-agents';

export type Args = Record<string, unknown>;
export type Schema = Record<string, unknown>;

export interface ToolCall {
  client: string;
}

export interface Tool {
  name: string;
  title: string;
  description: string;
  inputSchema: Schema;
  annotations: ToolAnnotations;
  studio: string;
  run(args: Args, call: ToolCall): Promise<ToolResult>;
}

export class ToolError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ToolError';
  }
}

const table = new Map<string, Tool>();
const listeners = new Set<() => void>();

export function defineTools(list: readonly Tool[]): void {
  for (const tool of list) table.set(tool.name, tool);
  for (const fn of Array.from(listeners)) fn();
}

export const allTools = (): Tool[] => Array.from(table.values());

export const getTool = (name: string): Tool | undefined => table.get(name);

export function onToolsChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const hints = (h: Partial<ToolAnnotations> = {}): ToolAnnotations => ({
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
  ...h,
});

export const READ_ONLY = hints({ readOnlyHint: true, idempotentHint: true });

export const ADDS = hints();

export const CHANGES = hints({ idempotentHint: true });

export const DESTROYS = hints({ destructiveHint: true });

export const result = (text: string, structured?: Record<string, unknown>, images?: ToolImage[]): ToolResult => ({
  text,
  ...(structured ? { structured } : {}),
  ...(images?.length ? { images } : {}),
});

export const json = (value: Record<string, unknown>, lead = ''): ToolResult => result(`${lead ? `${lead}\n` : ''}${JSON.stringify(value)}`, value);

export const obj = (properties: Record<string, unknown>, required: string[] = []): Schema => ({
  type: 'object',
  properties,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});

export const str = (description: string, extra: Schema = {}): Schema => ({ type: 'string', description, ...extra });
export const num = (description: string, extra: Schema = {}): Schema => ({ type: 'number', description, ...extra });
export const int = (description: string, extra: Schema = {}): Schema => ({ type: 'integer', description, ...extra });
export const bool = (description: string): Schema => ({ type: 'boolean', description });
export const arr = (items: Schema, description: string, extra: Schema = {}): Schema => ({ type: 'array', items, description, ...extra });
export const oneOf = (values: readonly string[], description: string): Schema => ({ type: 'string', enum: [...values], description });

export const TIME_NOTE = 'Times are seconds (decimals allowed); the Ticks twin of each time field takes integer ticks, 120000 per second, and is used instead of the seconds field.';

export const timeProps = (key: string, what: string): Record<string, Schema> => ({
  [key]: num(`${what} in seconds.`),
  [`${key}Ticks`]: int(`${what} in ticks (120000 ticks per second). Use instead of ${key}.`),
});

export function readTime(args: Args, key: string): Tick | undefined {
  const ticks = args[`${key}Ticks`];
  const secs = args[key];
  if (typeof ticks === 'number' && typeof secs === 'number') throw new ToolError('invalid_arguments', `Give ${key} or ${key}Ticks, not both.`);
  if (typeof ticks === 'number') return Math.round(ticks);
  if (typeof secs === 'number') return secondsToTicks(secs);
  return undefined;
}

function kind(v: unknown): string {
  return Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v;
}

export function validate(schema: Schema, value: unknown, path = 'arguments'): string | null {
  const declared = schema.type as string | string[] | undefined;
  const types = Array.isArray(declared) ? declared : declared ? [declared] : [];
  const type = types.length === 1 ? types[0] : undefined;
  if (types.length) {
    const got = kind(value);
    const fits = (ty: string): boolean => (ty === 'integer' ? typeof value === 'number' && Number.isInteger(value) : ty === 'number' ? typeof value === 'number' && Number.isFinite(value) : got === ty);
    if (!types.some(fits)) return `${path} must be ${types.map((ty) => (ty === 'array' ? 'an array' : `a ${ty}`)).join(' or ')}.`;
  }
  const allowed = schema.enum as unknown[] | undefined;
  if (allowed && !allowed.includes(value)) return `${path} must be one of: ${allowed.join(', ')}.`;
  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum) return `${path} must be at least ${schema.minimum}.`;
    if (typeof schema.maximum === 'number' && value > schema.maximum) return `${path} must be at most ${schema.maximum}.`;
  }
  if (typeof value === 'string' && typeof schema.maxLength === 'number' && value.length > schema.maxLength) return `${path} is longer than ${schema.maxLength} characters.`;
  if (Array.isArray(value)) {
    if (typeof schema.maxItems === 'number' && value.length > schema.maxItems) return `${path} has more than ${schema.maxItems} items.`;
    if (typeof schema.minItems === 'number' && value.length < schema.minItems) return `${path} needs at least ${schema.minItems} items.`;
    const items = schema.items as Schema | undefined;
    if (items) {
      for (let i = 0; i < value.length; i++) {
        const bad = validate(items, value[i], `${path}[${i}]`);
        if (bad) return bad;
      }
    }
  }
  if (type === 'object' && value && typeof value === 'object') {
    const props = (schema.properties ?? {}) as Record<string, Schema>;
    const rec = value as Record<string, unknown>;
    for (const key of (schema.required ?? []) as string[]) if (rec[key] === undefined) return `${path}.${key} is required.`;
    for (const [key, v] of Object.entries(rec)) {
      if (v === undefined) continue;
      const sub = props[key];
      if (!sub) {
        if (schema.additionalProperties === false) return `${path}.${key} is not a known field. The fields are: ${Object.keys(props).join(', ') || 'none'}.`;
        continue;
      }
      const bad = validate(sub, v, `${path}.${key}`);
      if (bad) return bad;
    }
  }
  return null;
}

export const asArgs = (v: unknown): Args => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Args) : {});

export function round(n: number, places = 3): number {
  const k = 10 ** places;
  return Math.round(n * k) / k;
}
