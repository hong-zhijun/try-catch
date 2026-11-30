import { describe, expect, it } from 'vitest';
import { createRng } from '../../../core/rng';
import { newSave, type SaveV10 } from '../../../core/save';
import { bagSections } from './bag-view';

function withBlocks(blocks: Partial<SaveV10['supplies']['blocks']>): SaveV10 {
  const save = newSave(0, createRng(1));
  return {
    ...save,
    supplies: {
      ...save.supplies,
      blocks: { typo: 0, runtime: 0, exception: 0, throwable: 0, 'catch-all': 0, ...blocks },
    },
  };
}

describe('背包', () => {
  it('捕获块只列手上有的，拼写捕获块不限量一直在', () => {
    const [blocks] = bagSections(withBlocks({ exception: 3 }));
    expect(blocks.id).toBe('catch-blocks');
    expect(blocks.items.map((item) => item.name)).toEqual(['拼写捕获块', '异常捕获块']);
    expect(blocks.items[0].count).toBe(Infinity);
    expect(blocks.items[1].count).toBe(3);
  });

  it('捕获块写上最高能抓的稀有度', () => {
    const [blocks] = bagSections(withBlocks({ runtime: 1, 'catch-all': 1 }));
    expect(blocks.items.map((item) => item.maxRarity)).toEqual(['debug', 'info', 'fatal']);
  });
});
