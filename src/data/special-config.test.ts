import { describe, expect, it } from 'vitest';
import { creatures } from './creatures';
import { encounterHintsOf, specialHints } from './special-config';

describe('specialHints', () => {
  it('每条暗示文案对应的特殊机制都有精灵在用', () => {
    const used = new Set(creatures.map((c) => c.special));
    for (const special of Object.keys(specialHints.encounter)) {
      expect(used.has(special as (typeof creatures)[number]['special'])).toBe(true);
    }
  });

  it('有配置的机制返回文案，没有的返回空数组', () => {
    expect(encounterHintsOf('off-by-one').length).toBeGreaterThan(0);
    expect(encounterHintsOf('starter')).toEqual([]);
    expect(encounterHintsOf(undefined)).toEqual([]);
  });
});
