import { patchList, type PatchListOptions } from '../../dom';

export function patchKeyed<T>(container: HTMLElement, items: readonly T[], opts: PatchListOptions<T>): void {
  patchList(container, items, {
    key: opts.key,
    update: opts.update,
    create: (item) => {
      const node = opts.create(item);
      opts.update(node, item);
      return node;
    },
  });
}
