import type { Item } from './doc';

export interface Filters {
  query: string;
  tags: ReadonlySet<string>;
  minRating: number;
}

export const NO_FILTERS: Filters = { query: '', tags: new Set(), minRating: 0 };

export const filtering = (f: Filters): boolean => f.query.trim() !== '' || f.tags.size > 0 || f.minRating > 0;

export function searchText(item: Item): string {
  const parts: string[] = [item.tags.join(' ')];
  if (item.kind === 'note') parts.push(item.text);
  else if (item.kind === 'link') parts.push(item.title, item.url, item.text);
  else if (item.kind === 'image') parts.push(item.caption);
  else if (item.kind === 'colour') parts.push(item.colour, item.caption);
  return parts.join('\n').toLowerCase();
}

export function matches(item: Item, f: Filters, haystack: string = searchText(item)): boolean {
  if (f.minRating > 0 && item.rating < f.minRating) return false;
  for (const tag of f.tags) if (!item.tags.includes(tag)) return false;
  const q = f.query.trim().toLowerCase();
  return q === '' || haystack.includes(q);
}

export function tagsOf(items: readonly Item[]): string[] {
  const all = new Set<string>();
  for (const item of items) for (const tag of item.tags) all.add(tag);
  return Array.from(all).sort((a, b) => a.localeCompare(b));
}

export const RATING_STEPS = ['All', '1+', '2+', '3+', '4+', '5+'] as const;
