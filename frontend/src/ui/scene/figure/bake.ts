import { CHARACTER_SCHEMA, characterOf, cleanCharacter, type CharacterData } from '../../../engine/scene/character';
import { bakeBody } from '../../../io/api-bodies';
import { ApiError } from '../../../io/api';
import { t } from '../../i18n';
import type { SceneContext } from '../context';
import { spotInFront, turnToCamera, type Spot } from '../presets/place';
import { figureStore } from './state';

export type FigureParts = Pick<SceneContext, 'store' | 'editor' | 'view' | 'toast'>;

interface Task {
  want: CharacterData;
  label: string;
  done: Promise<string | null>;
}

const tasks = new Map<string, Task>();
const fns = new Set<() => void>();
const tell = (): void => {
  for (const fn of [...fns]) fn();
};

export function onShaping(fn: () => void): () => void {
  fns.add(fn);
  return () => void fns.delete(fn);
}

export const isShaping = (id: string): boolean => tasks.has(id);
export const wantedCharacter = (ctx: FigureParts, id: string): CharacterData | null => tasks.get(id)?.want ?? characterOf(ctx.store.object(id));

const why = (err: unknown): string => (err instanceof ApiError || err instanceof Error ? err.message : t('The character could not be made.'));

export function defaultsFor(base: string): CharacterData {
  return { schema: CHARACTER_SCHEMA, base, sliders: {}, head: 'body', wear: [], look: {} };
}

const sorted = (values: Record<string, number>): Array<[string, number]> => Object.entries(values).sort(([a], [b]) => (a < b ? -1 : 1));
const signature = (c: CharacterData): string => JSON.stringify([c.base, c.head, c.wear, sorted(c.sliders), sorted(c.look)]);

export function shapeCharacter(ctx: FigureParts, id: string, change: Partial<CharacterData>, label: string): Promise<string | null> {
  const before = wantedCharacter(ctx, id);
  const want = before && cleanCharacter({ ...before, ...change });
  if (!want) return Promise.resolve(t('This object is not a character made here.'));
  const running = tasks.get(id);
  if (running) {
    running.want = want;
    running.label = label;
    tell();
    return running.done;
  }
  const task: Task = { want, label, done: Promise.resolve(null) };
  tasks.set(id, task);
  task.done = run(ctx, id, task).finally(() => {
    tasks.delete(id);
    tell();
  });
  tell();
  return task.done;
}

async function run(ctx: FigureParts, id: string, task: Task): Promise<string | null> {
  try {
    for (;;) {
      const want = task.want;
      const name = ctx.store.object(id)?.name;
      const { media } = await bakeBody({ base: want.base, sliders: want.sliders, wear: want.wear, look: want.look, name });
      const object = ctx.store.object(id);
      if (!object) return null;
      if (object.locked) return t('This character is locked.');
      if (signature(task.want) !== signature(want)) continue;
      ctx.store.update(id, { asset: { $media: media.id }, data: { character: task.want } }, { label: task.label });
      return null;
    }
  } catch (err) {
    const text = why(err);
    ctx.toast(text, 'error', { key: 'figure-shape' });
    return text;
  }
}

export interface MadeCharacter {
  id: string | null;
  error: string | null;
}

let making = false;

export async function createCharacter(ctx: FigureParts, options: { base?: string; sliders?: Record<string, number>; wear?: string[]; look?: Record<string, number>; name?: string; at?: Spot } = {}): Promise<MadeCharacter> {
  const { status } = await figureStore.ready();
  const refuse = (error: string): MadeCharacter => {
    ctx.toast(error, 'warning', { key: 'figure-make' });
    return { id: null, error };
  };
  if (!status) return refuse(t('The character bases could not be read.'));
  if (!status.available) return refuse(status.reason ?? t('Characters cannot be made here.'));
  const base = figureStore.base(options.base ?? status.defaultBase);
  if (!base) return refuse(t('There is no character base with that name.'));
  if (!base.installed) return refuse(t('Install the character pack first.'));
  if (ctx.editor.busy) return refuse(t('A capture is running. Try again when it finishes.'));
  if (making) return refuse(t('A character is already being made.'));
  making = true;
  ctx.toast(t('Making the character...'), 'info', { key: 'figure-make' });
  try {
    const character = cleanCharacter({ ...defaultsFor(base.id), sliders: options.sliders ?? {}, wear: options.wear ?? status.outfit, look: options.look ?? {} }) ?? defaultsFor(base.id);
    const { media } = await bakeBody({ base: base.id, sliders: character.sliders, wear: character.wear, look: character.look, name: options.name ?? 'Character' });
    const at = options.at ?? spotInFront(ctx);
    const made = ctx.store.create('model', {
      name: options.name ?? t('Character'),
      asset: { $media: media.id },
      role: 'character',
      transform: { position: [at.x, at.y, at.z], rotation: [0, turnToCamera(ctx, at), 0] },
      data: { character },
    });
    ctx.toast(t('Character added.'), 'success', { key: 'figure-make' });
    if (made) void ctx.view.whenBuilt(made.id).then((built) => void (built && ctx.view.frameClear(made.id)));
    return { id: made?.id ?? null, error: made ? null : t('The character could not be made.') };
  } catch (err) {
    const error = why(err);
    ctx.toast(error, 'error', { key: 'figure-make' });
    return { id: null, error };
  } finally {
    making = false;
  }
}
