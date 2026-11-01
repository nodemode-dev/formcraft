import '../../styles/projects.css';
import { commands } from '../../engine/commands';
import { VERSION } from '../../version';
import { t } from '../i18n';

export const LATER: Readonly<Record<string, string>> = { 'background-change': 'Coming later' };

const NEW_THROUGH: Readonly<Record<string, number>> = {
  angles: 3,
  'remove-background': 3,
  'remove-region': 3,
  'frame-extractor': 3,
  storyboard: 3,
  'mesh-tools': 4,
};

const softened = new Set<string>();

function release(): number {
  const [major, minor] = VERSION.split('.').map((n) => Number.parseInt(n, 10) || 0);
  return major * 1000 + (minor ?? 0);
}

function onPlaceholder(host: HTMLElement | undefined): boolean {
  if (!host) return false;
  const pages = Array.from(host.querySelectorAll<HTMLElement>(':scope > .fc-page'));
  if (pages.length) return pages.every((p) => !!p.querySelector(':scope > .fc-placeholder'));
  return !!host.querySelector(':scope > .fc-placeholder');
}

export function tileBadge(id: string, hosts: ReadonlyMap<string, HTMLElement>): string | null {
  const later = LATER[id];
  if (later) return later;
  if (onPlaceholder(hosts.get(id))) return 'Soon';
  const through = NEW_THROUGH[id];
  return through !== undefined && release() <= through ? 'New' : null;
}

export function softenLaterTools(): void {
  for (const [id, note] of Object.entries(LATER)) {
    const cmd = commands.get(`tool-${id}`);
    if (!cmd || softened.has(id)) continue;
    softened.add(id);
    const base = cmd.label;
    cmd.enabled = () => false;
    cmd.label = () => `${t(typeof base === 'function' ? base() : base)} (${t(note)})`;
  }
}
