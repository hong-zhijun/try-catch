/**
 * 领用处的文字和汇总（09 文档）。纯函数，不碰 DOM。
 */
import { daysToBonus } from '../../../core/supply';
import { supplyConfig } from '../../../data/supply-config';

/** 连续进度的格子（一轮 streakLength 格）：领到第几格就勾几格。streak 为 0 时一格都不勾。 */
export function streakCells(streak: number): boolean[] {
  const length = supplyConfig.streakLength;
  const into = streak === 0 ? 0 : ((streak - 1) % length) + 1;
  return Array.from({ length }, (_, index) => index < into);
}

/** 连续进度的说明：「连续第 3 天，再来 2 天有 Throwable ×1」；今天正好是奖励日写「今天有连续奖励」。 */
export function streakText(streak: number, bonusText: string): string {
  if (streak === 0) {
    return `连续领 ${supplyConfig.streakLength} 天有 ${bonusText}`;
  }
  const left = daysToBonus(streak);
  return left === 0
    ? `连续第 ${streak} 天，今天拿到了 ${bonusText}`
    : `连续第 ${streak} 天，再来 ${left} 天有 ${bonusText}`;
}
