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
  /** 收藏里两只同种的：egg 和 other。 */
  function twoEggs() {
    const base = newSave(0, createRng(1));
    const egg = base.collection[0];
    const other = { ...egg, uid: 'other' };
    return { base, egg, other, save: { ...base, collection: [egg, other] } };
  }

  it('去掉这份名单里的', () => {
    const { egg, save } = twoEggs();
    expect(pickCandidates(save, [egg.uid]).map((item) => item.uid)).toEqual(['other']);
  });

  it('打工中的不列（11 文档 W15、W37）', () => {
    const { base, egg, save } = twoEggs();
    const working = {
      ...save,
      dispatch: {
        ...base.dispatch,
        jobs: [{ ticket: { ...JOB_TICKET }, uids: ['other'], startedAt: 0, endsAt: 1, chance: 0.9 }],
      },
    };
    expect(pickCandidates(working, []).map((item) => item.uid)).toEqual([egg.uid]);
  });
});

/** 只用来占位的工单（打工中的测试用）。 */
const JOB_TICKET = {
  id: 'job-1',
  templateId: 'hotfix',
  difficulty: 'easy' as const,
  slots: 1,
  level: 5,
  reqs: [],
};
