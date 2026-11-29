import { describe, expect, it } from 'vitest';
import { catchBlocks } from '../../../data/catch-blocks';
import { blockColor, holdPercentText, overTierShort, overTierTag } from './catch-block-view';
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
