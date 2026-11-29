import { describe, expect, it } from 'vitest';
import { catchBlocks } from '../../../data/catch-blocks';
import {
  blockColor,
  countText,
  holdPercentText,
  overTierShort,
  overTierTag,
  pickBlock,
} from './catch-block-view';
import { rarityColor } from '../../theme';

const block = (id: string) => {
  const found = catchBlocks.find((item) => item.id === id);
  if (found === undefined) throw new Error(`没有捕获块 ${id}`);
  return found;
};

describe('overTierTag', () => {
  it('刚好够用不标', () => {
    expect(overTierTag(block('typo'), 'debug')).toBeNull();
    expect(overTierTag(block('throwable'), 'error')).toBeNull();
  });

  it('高一级写 −10%，高两级写 −19%（按 0.9^n 算）', () => {
    expect(overTierTag(block('runtime'), 'debug')).toBe('范围太宽 −10%');
    expect(overTierTag(block('exception'), 'debug')).toBe('范围太宽 −19%');
  });

  it('高四级：1 − 0.9^4 ≈ 34%', () => {
    expect(overTierTag(block('catch-all'), 'debug')).toBe('范围太宽 −34%');
  });

  it('接不住或稀有度不知道时没有标签', () => {
    expect(overTierTag(block('typo'), 'error')).toBeNull();
    expect(overTierTag(block('catch-all'), null)).toBeNull();
  });
});

describe('holdPercentText', () => {
  it('四舍五入到整数百分比', () => {
    expect(holdPercentText(0.6)).toBe('60');
    expect(holdPercentText(0.3042)).toBe('30');
    expect(holdPercentText(0.6649)).toBe('66');
  });

  it('不知道稀有度时写 ??', () => {
    expect(holdPercentText(null)).toBe('??');
  });
});

describe('blockColor', () => {
  it('按等级取稀有度色：typo 是 DEBUG，catch-all 是 FATAL', () => {
    expect(blockColor(block('typo'))).toBe(rarityColor.debug);
    expect(blockColor(block('throwable'))).toBe(rarityColor.error);
    expect(blockColor(block('catch-all'))).toBe(rarityColor.fatal);
  });
});

describe('overTierShort', () => {
  it('只留扣减的百分比', () => {
    expect(overTierShort(block('runtime'), 'debug')).toBe('−10%');
    expect(overTierShort(block('catch-all'), 'debug')).toBe('−34%');
  });

  it('没有标签时为 null', () => {
    expect(overTierShort(block('typo'), 'debug')).toBeNull();
    expect(overTierShort(block('typo'), 'error')).toBeNull();
    expect(overTierShort(block('catch-all'), null)).toBeNull();
  });
});

describe('pickBlock（09 R20、R21）', () => {
  const stock =
    (counts: Record<string, number>) =>
    (id: string): number =>
      id === 'typo' ? Infinity : (counts[id] ?? 0);

  it('选过的还有货就用选过的', () => {
    expect(pickBlock('info', stock({ exception: 1 }), 'exception')).toBe('exception');
  });

  it('选过的没货了，回到刚好够用、有货的最低一级', () => {
    expect(pickBlock('info', stock({ runtime: 0, exception: 2 }), 'runtime')).toBe('exception');
  });

  it('DEBUG 永远有拼写捕获块', () => {
    expect(pickBlock('debug', stock({}), null)).toBe('typo');
  });

  it('都没货时选刚好够用的那一级', () => {
    expect(pickBlock('error', stock({ runtime: 3 }), null)).toBe('throwable');
  });

  it('稀有度不知道：有货的最高一级', () => {
    expect(pickBlock(null, stock({ runtime: 1, throwable: 1 }), null)).toBe('throwable');
    expect(pickBlock(null, stock({}), null)).toBe('typo');
  });

  it('countText：不限量写 ∞', () => {
    expect(countText(Infinity)).toBe('∞');
    expect(countText(3)).toBe('×3');
  });
});
