import { timeSlots } from '../data/time-slots';
import type { CreatureDef, LocationId, TimeWindow } from '../data/types';

/** 周五的星期序号（0 = 周日）。 */
const FRIDAY = 5;
const CLOCK_PATTERN = /^(\d{2}):(\d{2})$/;
const LOCAL_DATETIME_PATTERN = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

export interface LocalParts {
  /** 星期，0 = 周日 … 6 = 周六。 */
  day: number;
  /** 当天第几分钟，0–1439。 */
  minutes: number;
  /** 本地日期，YYYY-MM-DD。 */
  date: string;
}

/** 用本地时区拆开一个毫秒时间戳。 */
export function localParts(ms: number): LocalParts {
  const d = new Date(ms);
  return {
    day: d.getDay(),
    minutes: d.getHours() * 60 + d.getMinutes(),
    date: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
  };
}

/** 'HH:MM' 转成当天的分钟数，'24:00' 得 1440。 */
export function toMinutes(clock: string): number {
  const m = CLOCK_PATTERN.exec(clock);
  if (!m) {
    throw new RangeError(`时间应为 HH:MM，收到 ${clock}`);
  }
  const hours = Number(m[1]);
  const minutes = Number(m[2]);
  const valid = hours < 24 ? minutes < 60 : hours === 24 && minutes === 0;
  if (!valid) {
    throw new RangeError(`时间超出 00:00–24:00，收到 ${clock}`);
  }
  return hours * 60 + minutes;
}

/**
 * 时间窗口在 ms 这一刻是否生效。
 * start < end 时是普通窗口；end <= start 时跨到次日，窗口归在开始那一天判断星期。
 */
export function isWindowActive(w: TimeWindow, ms: number): boolean {
  const { day, minutes } = localParts(ms);
  const start = toMinutes(w.start);
  const end = toMinutes(w.end);

  let startDay: number;
  if (start < end) {
    if (minutes < start || minutes >= end) {
      return false;
    }
    startDay = day;
  } else if (minutes >= start) {
    startDay = day;
  } else if (minutes < end) {
    startDay = (day + 6) % 7;
  } else {
    return false;
  }

  return w.days === undefined || w.days.includes(startDay);
}

/** 精灵在该地点的任一出没窗口生效即为真。 */
export function isHabitatActiveAt(
  creature: CreatureDef,
  location: LocationId,
  ms: number,
): boolean {
  return creature.habitats.some(
    (h) => h.location === location && h.windows.some((w) => isWindowActive(w, ms)),
  );
}

/** 当前时段。周五且该段有 fridayLabel 时用周五标签。 */
export function currentSlot(ms: number): { id: string; label: string } {
  const { day, minutes } = localParts(ms);
  const slot = timeSlots.find((s) => minutes >= toMinutes(s.start) && minutes < toMinutes(s.end));
  if (!slot) {
    throw new Error(`时段表没有覆盖第 ${minutes} 分钟，检查 src/data/time-slots.ts`);
  }
  const label = day === FRIDAY && slot.fridayLabel ? slot.fridayLabel : slot.label;
  return { id: slot.id, label };
}

/** 本地时间的 'HH:MM'。 */
export function formatClock(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 本地时间的 'HH:MM:SS'。 */
export function formatClockSec(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

/**
 * 倒计时文本：不足 1 小时为 'mm:ss'，否则 'h:mm:ss'。负数按 0。
 * TODO(规则待定): 文档没写倒计时的取整方式，这里按秒向上取整，走到 00:00 才算结束。
 */
export function formatCountdown(msLeft: number): string {
  const total = Math.max(0, Math.ceil(msLeft / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  if (total < 3600) {
    return `${pad2(minutes)}:${pad2(seconds)}`;
  }
  return `${hours}:${pad2(minutes)}:${pad2(seconds)}`;
}

/** 本地时间的 'MM-DD'，例如交换记录「从 X 换来 · 11-28」（C4，4.5）。 */
export function formatMonthDay(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** 本地时间的 'MM-DD HH:MM'，用于履历表的捕获时间。 */
export function formatMonthDayTime(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 解析 datetime-local 输入框的值（'YYYY-MM-DDTHH:MM'，本地时间），格式不对返回 null。 */
export function parseLocalDateTime(value: string): number | null {
  const m = LOCAL_DATETIME_PATTERN.exec(value);
  if (!m) {
    return null;
  }
  const [year, month, day, hour, minute] = m.slice(1).map(Number);
  return new Date(year, month - 1, day, hour, minute).getTime();
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}
