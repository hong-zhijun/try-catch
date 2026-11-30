/**
 * 打断点条（U3）的排版：一圈代码有哪些行、报错段在哪。纯函数，不碰 DOM；参数来自 src/data/breakpoint-config.ts。
 */
import type { Zone } from '../../../core/capture';
import type { BarLook } from '../../../core/specials';
import { breakpointConfig, errorLines, fillerLines } from '../../../data/breakpoint-config';
import type { FamilyId } from '../../../data/types';

export interface CodeRow {
  /** 行号（装饰）。 */
  no: number;
  text: string;
  /** 'error'：throw 那一行；'stack'：调用栈；'plain'：普通代码。 */
  kind: 'plain' | 'error' | 'stack';
}

/** 报错段占一圈里的哪几行：[first, end)。至少一行，不越出一圈。 */
export function errorRowRange(zone: Zone): { first: number; end: number } {
  const total = breakpointConfig.trackLines;
  const first = Math.min(total - 1, Math.max(0, Math.floor(zone.start * total)));
  const end = Math.min(total, Math.max(first + 1, Math.ceil((zone.start + zone.width) * total)));
  return { first, end };
}

/**
 * 一圈代码：trackLines 行。判定区 [start, start + width] 换算成行（start × trackLines 向下取整到
 * (start + width) × trackLines 向上取整），落在里面的是报错段：第一行 error，其余 stack（调用栈循环取）；
 * 其余是 fillerLines 按顺序循环。NaN 精（look 为 nan，11 文档 2.1）的报错行文字换成 NaN，其余照常。
 */
export function buildTrack(zone: Zone, family: FamilyId, look: BarLook = 'normal'): CodeRow[] {
  const { first, end } = errorRowRange(zone);
  const lines = errorLines[family];
  return Array.from({ length: breakpointConfig.trackLines }, (_, index) => {
    const no = breakpointConfig.firstLineNo + index;
    if (index === first) {
      return { no, text: look === 'nan' ? 'NaN' : lines.throwLine, kind: 'error' };
    }
    if (index > first && index < end) {
      const stack = lines.stack[(index - first - 1) % lines.stack.length];
      return { no, text: stack, kind: 'stack' };
    }
    return { no, text: fillerLines[index % fillerLines.length], kind: 'plain' };
  });
}

/**
 * 报错段在一圈里的精确位置（以行为单位，可以是小数），用来画红色高亮带：
 * top = zone.start × trackLines，height = zone.width × trackLines。
 * 高亮带按精确值画（判定也按精确值），文字按 buildTrack 的整行排。
 */
export function errorBand(zone: Zone): { top: number; height: number } {
  const total = breakpointConfig.trackLines;
  return { top: zone.start * total, height: zone.width * total };
}

/**
 * 报错段从窗口底边冒出来、到压上断点行，中间有多少毫秒（U3 补充）：断点行下面露出的行数 ÷ 每毫秒滚过的行数。
 * 这是玩家能提前看到的时间；太短就只能拼反应。visible、cursor 取 breakpointConfig 里电脑端或手机端的值。
 */
export function previewMs(oneWayMs: number, visible: number, cursor: number): number {
  const below = visible - cursor - 0.5;
  return (below / breakpointConfig.trackLines) * oneWayMs;
}
