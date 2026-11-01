import type { ShellMounts } from '../../app';
import { PAGE_IDS } from '../../engine/prompt-store';
import '../../styles/create.css';
import { CreatePage } from './page';
import { PageSwitcher } from './page-switcher';

const LATER = ['object', 'world'] as const;

let mounted = false;

export function mountCreatePages(m: ShellMounts): void {
  if (mounted) return;
  mounted = true;
  const built: CreatePage[] = [];
  for (const id of PAGE_IDS) {
    const host = m.pages.get(id);
    if (!host) continue;
    const page = new CreatePage(id);
    host.replaceChildren(page.root);
    built.push(page);
  }
  for (const id of LATER) m.pages.get(id)?.append(new PageSwitcher(true).el);
  for (const page of built) page.attach();
}
