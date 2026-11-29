import { describe, expect, it } from 'vitest';
import { createRng } from '../../../core/rng';
import { newSave } from '../../../core/save';
import { pickCandidates, placeInList } from './pick';

describe('placeInList（09 R36）', () => {
  it('有人的格子原位替换，顺序不变', () => {
    expect(placeInList(['a', 'b', 'c'], 1, 'x')).toEqual(['a', 'x', 'c']);
  });

  it('空格子补到队尾', () => {
    expect(placeInList(['a'], 2, 'x')).toEqual(['a', 'x']);
    expect(placeInList([], 0, 'x')).toEqual(['x']);
  });

  it('已经在名单里的原样返回', () => {
    expect(placeInList(['a', 'b'], 0, 'b')).toEqual(['a', 'b']);
  });
});

describe('pickCandidates', () => {
  it('去掉这份名单里的', () => {
    const egg = newSave(0, createRng(1)).collection[0];
    const other = { ...egg, uid: 'other' };
    expect(pickCandidates([egg, other], [egg.uid]).map((item) => item.uid)).toEqual(['other']);
  });
});
