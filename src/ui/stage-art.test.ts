import { describe, expect, it } from 'vitest';
import { creatures } from '../data/creatures';
import { artCandidates, headOf } from './stage-art';

describe('artCandidates（B5，01 文档 3.3）', () => {
  it('alpha、beta 只有基础立绘', () => {
    expect(artCandidates('001', 'alpha')).toEqual(['/assets/creatures/001.webp']);
    expect(artCandidates('001', 'beta')).toEqual(['/assets/creatures/001.webp']);
  });

  it('rc、stable 先 rc，缺图退回基础立绘', () => {
    expect(artCandidates('001', 'rc')).toEqual([
      '/assets/creatures/001-rc.webp',
      '/assets/creatures/001.webp',
    ]);
    expect(artCandidates('001', 'stable')).toEqual([
      '/assets/creatures/001-rc.webp',
      '/assets/creatures/001.webp',
    ]);
  });

  it('LTS 先 lts，然后 rc，最后基础立绘', () => {
    expect(artCandidates('001', 'lts')).toEqual([
      '/assets/creatures/001-lts.webp',
      '/assets/creatures/001-rc.webp',
      '/assets/creatures/001.webp',
    ]);
  });

  it('每个候选都以基础立绘结尾，保证缺图时还有退路', () => {
    for (const stage of ['alpha', 'beta', 'rc', 'stable', 'lts'] as const) {
      expect(artCandidates('034', stage).at(-1)).toBe('/assets/creatures/034.webp');
    }
  });
});

describe('headOf（03 文档 4.6 头顶位置）', () => {
  it('没标注的精灵用默认值', () => {
    const creature = creatures.find((c) => c.id === '001');
    expect(creature?.head).toBeUndefined();
    expect(headOf(creature ?? { head: undefined })).toEqual({ x: 0.5, y: 0.12 });
  });

  it('标注了的用标注的值', () => {
    expect(headOf({ head: { x: 0.3, y: 0.2 } })).toEqual({ x: 0.3, y: 0.2 });
  });
});
