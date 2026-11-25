import { describe, expect, it } from 'vitest';
import { alignOrder } from '@src/ui/scene/panels/order';

function build(keys: (string | null)[]): HTMLElement {
  const box = document.createElement('div');
  for (const k of keys) {
    const child = document.createElement('div');
    if (k !== null) child.dataset.key = k;
    child.id = k ?? `plain${box.children.length}`;
    box.appendChild(child);
  }
  return box;
}

const order = (box: HTMLElement): string[] => Array.from(box.children).map((c) => c.id);

describe('alignOrder', () => {
  it('does nothing and reports zero moves when already in order', () => {
    const box = build(['a', 'b', 'c']);
    expect(alignOrder(box, ['a', 'b', 'c'])).toBe(0);
    expect(order(box)).toEqual(['a', 'b', 'c']);
  });

  it('reorders to the wanted keys', () => {
    const box = build(['c', 'a', 'b']);
    alignOrder(box, ['a', 'b', 'c']);
    expect(order(box)).toEqual(['a', 'b', 'c']);
  });

  it('moves only the nodes outside the longest increasing run', () => {
    const box = build(['a', 'b', 'c', 'd', 'e']);
    expect(alignOrder(box, ['e', 'a', 'b', 'c', 'd'])).toBe(1);
    expect(order(box)).toEqual(['e', 'a', 'b', 'c', 'd']);
  });

  it('moves everything but one node when the order is reversed', () => {
    const box = build(['a', 'b', 'c', 'd']);
    expect(alignOrder(box, ['d', 'c', 'b', 'a'])).toBe(3);
    expect(order(box)).toEqual(['d', 'c', 'b', 'a']);
  });

  it('keeps the same node objects', () => {
    const box = build(['b', 'a']);
    const before = new Set(Array.from(box.children));
    alignOrder(box, ['a', 'b']);
    expect(new Set(Array.from(box.children))).toEqual(before);
  });

  it('leaves children without a wanted key where they are in the list of keyed nodes', () => {
    const box = build(['b', null, 'a']);
    alignOrder(box, ['a', 'b']);
    expect(order(box).filter((id) => id === 'a' || id === 'b')).toEqual(['a', 'b']);
    expect(order(box)).toContain('plain1');
  });

  it('ignores nodes whose key is not in the list', () => {
    const box = build(['x', 'b', 'a']);
    alignOrder(box, ['a', 'b']);
    expect(order(box).filter((id) => id !== 'x')).toEqual(['a', 'b']);
  });

  it('handles an empty container and an empty key list', () => {
    expect(alignOrder(build([]), ['a'])).toBe(0);
    const box = build(['a', 'b']);
    expect(alignOrder(box, [])).toBe(0);
    expect(order(box)).toEqual(['a', 'b']);
  });
});
