import { describe, expect, it } from 'vitest';
import { streakCells, streakText } from './supply-view';

describe('streakCells', () => {
  it('一轮 5 格，按连续天数勾', () => {
    expect(streakCells(0)).toEqual([false, false, false, false, false]);
    expect(streakCells(3)).toEqual([true, true, true, false, false]);
    expect(streakCells(5)).toEqual([true, true, true, true, true]);
    expect(streakCells(6)).toEqual([true, false, false, false, false]);
  });
});

describe('streakText', () => {
  it('写还差几天；奖励日写拿到了', () => {
    expect(streakText(3, 'Throwable ×1')).toBe('连续第 3 天，再来 2 天有 Throwable ×1');
    expect(streakText(5, 'Throwable ×1')).toBe('连续第 5 天，今天拿到了 Throwable ×1');
    expect(streakText(0, 'Throwable ×1')).toBe('连续领 5 天有 Throwable ×1');
  });
});
