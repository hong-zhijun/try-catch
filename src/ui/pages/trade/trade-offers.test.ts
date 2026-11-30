import { describe, expect, it } from 'vitest';
import { createRng } from '../../../core/rng';
import { newSave, type SaveV10 } from '../../../core/save';
import { offerCandidates } from './trade-offers';

const NOW = new Date(2026, 10, 26, 11, 20).getTime();
const OTHER_UID = 'oooooooooooo';

/** 收藏里两只同种的：开局的蛋和它的一个复制；working 是打工中的 uid（空数组表示没有人在打工）。 */
function saveWithWorkers(working: string[]): SaveV10 {
  const base = newSave(NOW, createRng(5));
  const egg = base.collection[0];
  const other = { ...egg, uid: OTHER_UID };
  const jobs =
    working.length === 0
      ? []
      : [
          {
            ticket: {
              id: 'job-1',
              templateId: 'hotfix',
              difficulty: 'easy' as const,
              slots: 1,
              level: 5,
              reqs: [],
            },
            uids: working,
            startedAt: NOW,
            endsAt: NOW + 1,
            chance: 0.9,
          },
        ];
  return { ...base, collection: [egg, other], dispatch: { ...base.dispatch, jobs } };
}

describe('offerCandidates（交换弹窗的给出候选，11 文档 W15）', () => {
  it('打工中的不列出来，没派出去的照常列', () => {
    const save = saveWithWorkers([OTHER_UID]);
    expect(offerCandidates(save).map((item) => item.uid)).toEqual([save.collection[0].uid]);
  });

  it('没有人在打工时全部列出', () => {
    expect(offerCandidates(saveWithWorkers([]))).toHaveLength(2);
  });
});
