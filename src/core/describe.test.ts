import { describe, expect, it } from 'vitest';
import { creatures } from '../data/creatures';
import { formatEvolutionCondition, formatTimeWindow, habitatText } from './describe';

function creature(id: string) {
  const found = creatures.find((c) => c.id === id);
  if (!found) throw new Error(`找不到测试精灵 ${id}`);
  return found;
}

describe('formatTimeWindow', () => {
  it('全天写「全天」', () => {
    expect(formatTimeWindow({ start: '00:00', end: '24:00' })).toBe('全天');
  });

  it('普通窗口', () => {
    expect(formatTimeWindow({ start: '09:00', end: '10:00' })).toBe('09:00–10:00');
  });

  it('跨午夜写「次日」', () => {
    expect(formatTimeWindow({ start: '19:00', end: '06:00' })).toBe('19:00–次日 06:00');
  });

  it('有 days 时加星期前缀', () => {
    expect(formatTimeWindow({ start: '16:00', end: '06:00', days: [5] })).toBe(
      '周五 16:00–次日 06:00',
    );
  });
});

describe('habitatText', () => {
  it('地点和时段分开，多个窗口用「、」连接', () => {
    expect(habitatText(creature('026'))).toEqual([
      { location: '茶水间', windows: '09:00–10:00' },
    ]);
    expect(habitatText(creature('023'))).toEqual([
      { location: '会议室', windows: '10:00–11:00、14:00–15:00' },
    ]);
  });

  it('不在野外刷新时返回 null', () => {
    expect(habitatText(creature('030'))).toBeNull();
    expect(habitatText(creature('010'))).toBeNull();
  });

  it('死锁双蛇 v0.3 起进机房刷新池（S32），出没写机房全天', () => {
    expect(habitatText(creature('008'))).toEqual([{ location: '机房', windows: '全天' }]);
  });
});

describe('formatEvolutionCondition', () => {
  it('只有等级', () => {
    expect(formatEvolutionCondition(creature('002'))).toBe('Lv.16');
  });

  it('等级加附加条件', () => {
    expect(formatEvolutionCondition(creature('003'))).toBe('Lv.36 + 周五下午赢一场战斗');
  });

  it('只有附加条件', () => {
    expect(formatEvolutionCondition(creature('007'))).toBe('滴答姆遭遇放置超过 30 分钟');
  });

  it('Code Review 条件写「Code Review」（C4，4.5）', () => {
    expect(formatEvolutionCondition(creature('012'))).toBe('Lv.30 + Code Review');
    expect(formatEvolutionCondition(creature('014'))).toBe('Lv.40 + Code Review');
  });

  it('没有进化时是空字符串', () => {
    expect(formatEvolutionCondition(creature('001'))).toBe('');
  });
});
