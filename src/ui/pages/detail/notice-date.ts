import { localParts } from '../../../core/time';

/** 红头文件的落款日期，按游戏时间写（合并分支、一键合并的确认框用）。 */
export function dateText(now: number): string {
  const [year, month, day] = localParts(now).date.split('-').map(Number);
  return `${year} 年 ${month} 月 ${day} 日`;
}
