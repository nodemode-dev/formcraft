function longestIncreasing(seq: readonly number[]): Set<number> {
  const tails: number[] = [];
  const prev: number[] = new Array<number>(seq.length).fill(-1);
  for (let i = 0; i < seq.length; i++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (seq[tails[mid]] < seq[i]) lo = mid + 1;
      else hi = mid;
    }
    if (lo > 0) prev[i] = tails[lo - 1];
    tails[lo] = i;
  }
  const out = new Set<number>();
  for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = prev[k]) out.add(k);
  return out;
}

export function alignOrder(container: HTMLElement, keys: readonly string[]): number {
  const rank = new Map<string, number>();
  keys.forEach((k, i) => rank.set(k, i));
  const nodes: HTMLElement[] = [];
  for (const child of Array.from(container.children) as HTMLElement[]) {
    const k = child.dataset.key;
    if (k !== undefined && rank.has(k)) nodes.push(child);
  }
  const stay = longestIncreasing(nodes.map((n) => rank.get(n.dataset.key as string) as number));
  if (stay.size === nodes.length) return 0;
  const staying = new Set<HTMLElement>();
  stay.forEach((i) => staying.add(nodes[i]));
  const wanted = nodes.slice().sort((a, b) => (rank.get(a.dataset.key as string) as number) - (rank.get(b.dataset.key as string) as number));
  let moved = 0;
  let next: HTMLElement | null = null;
  for (let i = wanted.length - 1; i >= 0; i--) {
    const node = wanted[i];
    if (!staying.has(node)) {
      container.insertBefore(node, next);
      moved++;
    }
    next = node;
  }
  return moved;
}
