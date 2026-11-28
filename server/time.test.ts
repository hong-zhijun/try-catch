import { describe, expect, it } from 'vitest';
import { dayStart, weekStart } from './time';

/** 北京时间（UTC+8）的某个时刻，返回时间戳。 */
function beijing(year: number, month: number, day: number, hour = 0, minute = 0): number {
  return Date.UTC(year, month - 1, day, hour - 8, minute);
}

const UTC8 = 480;

describe('dayStart（S7：服务器时区的今天）', () => {
  it('当天中间的时刻：返回当天 00:00', () => {
    expect(dayStart(beijing(2026, 11, 28, 15, 30), UTC8)).toBe(beijing(2026, 11, 28));
  });

  it('跨天边界：23:59 还是前一天，00:00 就是新的一天', () => {
    expect(dayStart(beijing(2026, 11, 27, 23, 59), UTC8)).toBe(beijing(2026, 11, 27));
    expect(dayStart(beijing(2026, 11, 28, 0, 0), UTC8)).toBe(beijing(2026, 11, 28));
    expect(dayStart(beijing(2026, 11, 28, 0, 0) - 1, UTC8)).toBe(beijing(2026, 11, 27));
  });

  it('时区换成 UTC 时按 UTC 的午夜算', () => {
    expect(dayStart(Date.UTC(2026, 10, 28, 12, 0), 0)).toBe(Date.UTC(2026, 10, 28));
  });
});

describe('weekStart（S29：服务器时区的周一 00:00）', () => {
  it('周六（2026-11-28）属于 11-23 那一周', () => {
    expect(weekStart(beijing(2026, 11, 28, 12, 0), UTC8)).toBe(beijing(2026, 11, 23));
  });

  it('周日 23:59 还是上一周，周一 00:00 就是新的一周（UTC+8 边界）', () => {
    expect(weekStart(beijing(2026, 11, 29, 23, 59), UTC8)).toBe(beijing(2026, 11, 23));
    expect(weekStart(beijing(2026, 11, 30, 0, 0), UTC8)).toBe(beijing(2026, 11, 30));
    expect(weekStart(beijing(2026, 11, 30, 0, 0) - 1, UTC8)).toBe(beijing(2026, 11, 23));
  });

  it('周一当天的任何时刻，起点都是这个周一 00:00', () => {
    expect(weekStart(beijing(2026, 11, 30, 23, 59), UTC8)).toBe(beijing(2026, 11, 30));
  });
});
