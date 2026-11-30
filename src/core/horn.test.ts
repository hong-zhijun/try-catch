import { describe, expect, it } from 'vitest';
import { specialConfig } from '../data/special-config';
import { isHornFresh } from './horn';

const NOW = 1_764_300_000_000;
const WINDOW = specialConfig.horn.windowMs;

describe('isHornFresh（J3，12 文档 2.3）', () => {
  it('离现在不超过 windowMs 都有效，超过就无效（前后都算）', () => {
    expect(isHornFresh(NOW, NOW)).toBe(true);
    expect(isHornFresh(NOW - WINDOW, NOW)).toBe(true);
    expect(isHornFresh(NOW - WINDOW - 1, NOW)).toBe(false);
    expect(isHornFresh(NOW + WINDOW, NOW)).toBe(true);
    expect(isHornFresh(NOW + WINDOW + 1, NOW)).toBe(false);
  });
});
