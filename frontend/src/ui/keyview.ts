import { commands } from '../engine/commands';
import { SURFACES, shortcuts, type ShortcutAction, type Surface } from '../engine/shortcuts';
import { studios } from '../engine/studios';
import { escapeHtml } from './dom';
import { t } from './i18n';

const PLAIN_ORDER = ['Mod', 'Ctrl', 'Alt', 'Shift'];
const MAC_ORDER = ['Ctrl', 'Alt', 'Shift', 'Mod'];
const MAC_GLYPHS: Record<string, string> = { Mod: '⌘', Ctrl: '⌃', Alt: '⌥', Shift: '⇧' };

const SURFACE_TEXT: Record<Surface, { title: string; note: string }> = {
  global: { title: 'Everywhere', note: 'Works in every studio.' },
  create: { title: 'Create', note: 'The image, video, audio, 3D object and world pages.' },
  canvas: { title: 'Canvas', note: 'The 2D canvas.' },
  scene: { title: 'Scene', note: 'The 3D scene stage.' },
  board: { title: 'Board', note: 'The moodboard.' },
  edit: { title: 'Edit', note: 'The video editor.' },
};

export const surfaceTitle = (s: Surface): string => t(SURFACE_TEXT[s].title);
export const surfaceNote = (s: Surface): string => t(SURFACE_TEXT[s].note);

export function activeSurface(): Surface {
  const root = studios.activeRoot as Surface;
  return SURFACES.includes(root) ? root : 'global';
}

export function capLabels(binding: string): string[] {
  const parts = binding.split('+');
  const code = parts.pop() ?? '';
  const mac = shortcuts.isMac;
  const mods = (mac ? MAC_ORDER : PLAIN_ORDER)
    .filter((m) => parts.includes(m))
    .map((m) => (mac ? MAC_GLYPHS[m] : m === 'Mod' ? 'Ctrl' : m === 'Ctrl' ? 'Meta' : m));
  return [...mods, shortcuts.format(code)];
}

export function keycapsHtml(binding: string): string {
  return capLabels(binding)
    .map((c) => `<kbd class="fc-cap">${escapeHtml(c)}</kbd>`)
    .join('');
}

export function liveLabel(action: string): string | null {
  const cmd = commands.get(action);
  if (!cmd) return null;
  try {
    return t(commands.label(cmd));
  } catch {
    return action;
  }
}

export function liveActions(surface?: Surface): ShortcutAction[] {
  return shortcuts.actions(surface).filter((a) => commands.get(a.action) !== undefined);
}

let holds = 0;

export function holdSuspend(): () => void {
  holds++;
  let done = false;
  return () => {
    if (done) return;
    done = true;
    holds = Math.max(0, holds - 1);
  };
}

export const isHoldSuspended = (): boolean => holds > 0;
