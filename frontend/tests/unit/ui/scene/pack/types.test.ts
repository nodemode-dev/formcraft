import { describe, expect, it } from 'vitest';
import { PACK_PREFIX, isPackId, itemIdOf, packKey } from '@src/ui/scene/pack/types';

describe('pack ids', () => {
  it('round trips an item id through its kit key', () => {
    expect(itemIdOf(packKey('knight'))).toBe('knight');
    expect(packKey('a:b')).toBe(`${PACK_PREFIX}a:b`);
  });

  it('recognises only keys that start with the prefix', () => {
    expect(isPackId(packKey('x'))).toBe(true);
    expect(isPackId('x')).toBe(false);
    expect(isPackId(` ${PACK_PREFIX}x`)).toBe(false);
    expect(isPackId('')).toBe(false);
  });
});
