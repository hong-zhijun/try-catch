import { describe, expect, it } from 'vitest';
import { areas } from '../../../data/areas';
import { lockedAreaToast } from './area-notice';

describe('lockedAreaToast（点了未开放的区域）', () => {
  it('写「还没开放」和还差几种精灵', () => {
    const ide = areas.find((area) => area.id === 'ide');
    if (ide === undefined) {
      throw new Error('没有 IDE 内部');
    }
    expect(lockedAreaToast(ide, 1)).toEqual({
      type: 'info',
      title: '还没开放',
      text: '再收集 4 种精灵解锁 IDE 内部',
    });
  });
});
