/**
 * 服务器时区下的「今天」「本周」起点（S7、S29）。纯函数：时区偏移由参数传入，时间由调用方给（游戏时钟）。
 * utcOffsetMinutes 是服务器时区相对 UTC 的分钟数，默认 UTC+8（config.ts 的 serverConfig）。
 */

const MINUTE_MS = 60 * 1000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** 服务器时区（utcOffsetMinutes）下，now 所在这一天 00:00 的时间戳。 */
export function dayStart(now: number, utcOffsetMinutes: number): number {
  const offset = utcOffsetMinutes * MINUTE_MS;
  return Math.floor((now + offset) / DAY_MS) * DAY_MS - offset;
}

/** 服务器时区下，now 所在这一周周一 00:00 的时间戳（C5 用）。 */
export function weekStart(now: number, utcOffsetMinutes: number): number {
  const offset = utcOffsetMinutes * MINUTE_MS;
  // 按服务器时区数出从 1970-01-01 起的天数。1970-01-01 是星期四（0 = 周日，4 = 周四）。
  const day = Math.floor((now + offset) / DAY_MS);
  const weekday = mod(day + 4, 7); // 0 周日 … 6 周六
  const sinceMonday = mod(weekday + 6, 7); // 周一 0，周日 6
  return (day - sinceMonday) * DAY_MS - offset;
}

/** 取模，结果不为负（天数可能是负数）。 */
function mod(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}
