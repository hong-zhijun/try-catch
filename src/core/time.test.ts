import { describe, expect, it } from 'vitest';
import { creatures } from '../data/creatures';
import type { TimeWindow } from '../data/types';
import {
  currentSlot,
  formatClock,
  formatClockSec,
  formatCountdown,
  formatMonthDay,
  formatMonthDayTime,
  isHabitatActiveAt,
  isWindowActive,
  localParts,
  parseLocalDateTime,
  toMinutes,
} from './time';

/** 本地时间的毫秒时间戳（月份从 1 开始）。测试只用本地时间，和机器时区无关。 */
function at(month: number, day: number, hour: number, minute = 0): number {
  return new Date(2026, month - 1, day, hour, minute).getTime();
}

const MIN = 60_000;
const WED = [11, 25] as const; // 2026-11-25 是周三
const THU = [11, 26] as const; // 周四
const FRI = [11, 27] as const; // 周五
const SAT = [11, 28] as const; // 周六

function win(start: string, end: string, days?: number[]): TimeWindow {
  return days === undefined ? { start, end } : { start, end, days };
}

describe('日期与星期', () => {
  it('测试用的日期星期正确', () => {
    expect(new Date(2026, 10, 25).getDay()).toBe(3);
    expect(new Date(2026, 10, 26).getDay()).toBe(4);
    expect(new Date(2026, 10, 27).getDay()).toBe(5);
    expect(new Date(2026, 10, 28).getDay()).toBe(6);
  });

  it('localParts 给出星期、当天分钟数和日期', () => {
    expect(localParts(at(...WED, 9, 30))).toEqual({ day: 3, minutes: 570, date: '2026-11-25' });
    expect(localParts(at(...SAT, 0, 0))).toEqual({ day: 6, minutes: 0, date: '2026-11-28' });
  });

  it('toMinutes 把 HH:MM 转成分钟，24:00 得 1440', () => {
    expect(toMinutes('00:00')).toBe(0);
    expect(toMinutes('09:30')).toBe(570);
    expect(toMinutes('23:59')).toBe(1439);
    expect(toMinutes('24:00')).toBe(1440);
  });

  it('toMinutes 拒绝不合法的时间', () => {
    expect(() => toMinutes('9:30')).toThrow(RangeError);
    expect(() => toMinutes('24:30')).toThrow(RangeError);
    expect(() => toMinutes('12:60')).toThrow(RangeError);
  });
});

describe('isWindowActive', () => {
  it('普通窗口左闭右开', () => {
    const w = win('09:00', '10:00');
    expect(isWindowActive(w, at(...WED, 8, 59))).toBe(false);
    expect(isWindowActive(w, at(...WED, 9, 0))).toBe(true);
    expect(isWindowActive(w, at(...WED, 9, 59))).toBe(true);
    expect(isWindowActive(w, at(...WED, 10, 0))).toBe(false);
  });

  it('跨午夜窗口：晚上开始，次日凌晨仍然生效', () => {
    const w = win('19:00', '06:00');
    expect(isWindowActive(w, at(...WED, 18, 59))).toBe(false);
    expect(isWindowActive(w, at(...WED, 19, 0))).toBe(true);
    expect(isWindowActive(w, at(...WED, 23, 30))).toBe(true);
    expect(isWindowActive(w, at(...THU, 2, 0))).toBe(true);
    expect(isWindowActive(w, at(...THU, 5, 59))).toBe(true);
    expect(isWindowActive(w, at(...THU, 6, 0))).toBe(false);
  });

  it('周五窗口：周五 17:00 生效，周四 17:00 不生效', () => {
    const w = win('16:00', '06:00', [5]);
    expect(isWindowActive(w, at(...FRI, 17, 0))).toBe(true);
    expect(isWindowActive(w, at(...THU, 17, 0))).toBe(false);
  });

  it('周五窗口：周六 01:00 生效，周六 17:00 不生效', () => {
    const w = win('16:00', '06:00', [5]);
    expect(isWindowActive(w, at(...SAT, 1, 0))).toBe(true);
    expect(isWindowActive(w, at(...SAT, 17, 0))).toBe(false);
  });

  it('周五窗口的边界：周五凌晨不算（窗口要从周五 16:00 开始）', () => {
    const w = win('16:00', '06:00', [5]);
    expect(isWindowActive(w, at(...FRI, 5, 0))).toBe(false);
    expect(isWindowActive(w, at(...FRI, 15, 59))).toBe(false);
    expect(isWindowActive(w, at(...FRI, 16, 0))).toBe(true);
    expect(isWindowActive(w, at(...SAT, 5, 59))).toBe(true);
    expect(isWindowActive(w, at(...SAT, 6, 0))).toBe(false);
  });

  it('24:00 作为结束时间', () => {
    const w = win('19:00', '24:00');
    expect(isWindowActive(w, at(...WED, 23, 59))).toBe(true);
    expect(isWindowActive(w, at(...THU, 0, 0))).toBe(false);
  });
});

describe('isHabitatActiveAt', () => {
  const rocket = creatures.find((c) => c.id === '033');
  const pantryCoffee = creatures.find((c) => c.id === '026');
  if (!rocket || !pantryCoffee) throw new Error('测试数据缺失');

  it('周五上线鬼只在周五 16:00 以后的天台出没', () => {
    expect(isHabitatActiveAt(rocket, 'rooftop', at(...FRI, 17, 0))).toBe(true);
    expect(isHabitatActiveAt(rocket, 'rooftop', at(...THU, 17, 0))).toBe(false);
    expect(isHabitatActiveAt(rocket, 'workspace', at(...FRI, 17, 0))).toBe(false);
  });

  it('咖啡因精只在 09:00–10:00 的茶水间出没', () => {
    expect(isHabitatActiveAt(pantryCoffee, 'pantry', at(...WED, 9, 30))).toBe(true);
    expect(isHabitatActiveAt(pantryCoffee, 'pantry', at(...WED, 11, 0))).toBe(false);
  });
});

describe('currentSlot 与时段边界', () => {
  it('每个时段的边界都归到正确的标签', () => {
    const cases: [number, number, string][] = [
      [5, 59, '通宵时段'],
      [6, 0, '还没上班'],
      [8, 59, '还没上班'],
      [9, 0, '早高峰咖啡时段'],
      [10, 0, '上午搬砖时段'],
      [12, 0, '午休摸鱼时段'],
      [14, 0, '下午犯困时段'],
      [16, 0, '下班倒计时'],
      [19, 0, '加班时段'],
      [23, 59, '加班时段'],
    ];
    for (const [hour, minute, label] of cases) {
      expect(currentSlot(at(...WED, hour, minute)).label, `${hour}:${minute}`).toBe(label);
    }
  });

  it('周五 16:00–19:00 的标签改为周五上线高危时段', () => {
    expect(currentSlot(at(...FRI, 16, 0)).label).toBe('周五上线高危时段');
    expect(currentSlot(at(...FRI, 18, 59)).label).toBe('周五上线高危时段');
    expect(currentSlot(at(...FRI, 19, 0)).label).toBe('加班时段');
  });

  it('周四 16:00–19:00 仍是下班倒计时', () => {
    expect(currentSlot(at(...THU, 17, 0)).label).toBe('下班倒计时');
  });

  it('返回的时段编号', () => {
    expect(currentSlot(at(...WED, 9, 30)).id).toBe('morning-coffee');
  });
});

describe('格式化', () => {
  it('formatClock 与 formatClockSec 用本地时间补零', () => {
    expect(formatClock(at(...WED, 9, 5))).toBe('09:05');
    expect(formatClockSec(at(...WED, 9, 5) + 7_000)).toBe('09:05:07');
  });

  it('formatCountdown：不足 1 小时为 mm:ss', () => {
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(-5_000)).toBe('00:00');
    expect(formatCountdown(1_000)).toBe('00:01');
    expect(formatCountdown(1_500)).toBe('00:02');
    expect(formatCountdown(59 * MIN + 59_000)).toBe('59:59');
  });

  it('formatCountdown：1 小时及以上为 h:mm:ss', () => {
    expect(formatCountdown(60 * MIN)).toBe('1:00:00');
    expect(formatCountdown(3_723_000)).toBe('1:02:03');
  });

  it('formatMonthDayTime 输出 MM-DD HH:MM', () => {
    expect(formatMonthDayTime(at(...THU, 9, 31))).toBe('11-26 09:31');
    expect(formatMonthDayTime(at(...WED, 0, 5))).toBe('11-25 00:05');
  });

  it('parseLocalDateTime 按本地时间解析，格式不对返回 null', () => {
    expect(parseLocalDateTime('2026-11-27T17:00')).toBe(at(11, 27, 17, 0));
    expect(parseLocalDateTime('')).toBeNull();
    expect(parseLocalDateTime('2026/11/27 17:00')).toBeNull();
  });
});

describe('formatMonthDay（C4，4.5）', () => {
  it('输出 MM-DD（本地时间）', () => {
    expect(formatMonthDay(at(...THU, 23, 59))).toBe('11-26');
    expect(formatMonthDay(at(12, 3, 0, 5))).toBe('12-03');
  });
});
