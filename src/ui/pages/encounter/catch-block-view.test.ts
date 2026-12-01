import { describe, expect, it } from 'vitest';
import { catchBlocks } from '../../../data/catch-blocks';
import {
  blockColor,
  cheaperBlock,
  countText,
  hasCoveringStock,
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

  it('越级硬接：差 1 级 −80%，差 2 级 −96%（按 0.2^n 算）', () => {
    expect(overTierTag(block('exception'), 'error')).toBe('范围不够，差 1 级 −80%');
    expect(overTierTag(block('runtime'), 'error')).toBe('范围不够，差 2 级 −96%');
  });

  it('拼写块越级：断点和按住都写出扣了多少', () => {
    expect(overTierTag(block('typo'), 'info')).toBe('范围不够，差 1 级 断点−70% 按住−70%');
    expect(overTierTag(block('typo'), 'error')).toBe('范围不够，差 3 级 断点−97% 按住−97%');
  });

  it('稀有度不知道时没有标签', () => {
    expect(overTierTag(block('catch-all'), null)).toBeNull();
    expect(overTierTag(block('runtime'), null)).toBeNull();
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
    expect(overTierShort(block('exception'), 'error')).toBe('−80%');
  });

  it('没有标签时为 null', () => {
    expect(overTierShort(block('typo'), 'debug')).toBeNull();
    expect(overTierShort(block('typo'), 'error')).toBe('断点−97% 按住−97%');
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

  it('够用的都没货：有货、能越级的最高一级（09 R41）', () => {
    expect(pickBlock('error', stock({ runtime: 3 }), null)).toBe('runtime');
    expect(pickBlock('error', stock({ runtime: 3, exception: 1 }), null)).toBe('exception');
  });

  it('够用的、比拼写块好的越级块都没货：用拼写块硬接（它不限量）', () => {
    expect(pickBlock('error', stock({}), null)).toBe('typo');
    expect(pickBlock('info', stock({}), null)).toBe('typo');
    expect(pickBlock('error', stock({ runtime: 1 }), null)).toBe('runtime');
  });

  it('hasCoveringStock：够用的里有没有货', () => {
    expect(hasCoveringStock('error', stock({ runtime: 3 }))).toBe(false);
    expect(hasCoveringStock('error', stock({ 'catch-all': 1 }))).toBe(true);
    expect(hasCoveringStock('debug', stock({}))).toBe(true);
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

describe('cheaperBlock（09 R46、R47）', () => {
  const stock =
    (counts: Record<string, number>) =>
    (id: string): number =>
      id === 'typo' ? Infinity : (counts[id] ?? 0);

  it('高级块抓低级、有更便宜够用的：返回最便宜的', () => {
    expect(cheaperBlock('debug', 'catch-all', stock({}))?.id).toBe('typo');
    expect(cheaperBlock('info', 'throwable', stock({ runtime: 0, exception: 2 }))?.id).toBe(
      'exception',
    );
  });

  it('更便宜够用的都没货：不问', () => {
    expect(cheaperBlock('info', 'exception', stock({ runtime: 0 }))).toBeNull();
  });

  it('刚好够用、越级、稀有度不知道：不问', () => {
    expect(cheaperBlock('warn', 'exception', stock({ runtime: 5 }))).toBeNull();
    expect(cheaperBlock('error', 'runtime', stock({ runtime: 5 }))).toBeNull();
    expect(cheaperBlock(null, 'catch-all', stock({ runtime: 5 }))).toBeNull();
  });
});
