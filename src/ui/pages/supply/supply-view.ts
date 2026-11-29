/**
 * 领用处的文字和汇总（09 文档）。纯函数，不碰 DOM。
 */
import { archivePointsOf, daysToBonus } from '../../../core/supply';
import type { Individual } from '../../../core/save';
import { findCreature } from '../../../core/spawn';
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

export interface ArchiveGroup {
  creatureId: string;
  name: string;
  count: number;
  points: number;
}

/** 归档清单按种类汇总（R24 的确认框）：按编号排。 */
export function groupArchive(list: readonly Individual[]): ArchiveGroup[] {
  const groups = new Map<string, ArchiveGroup>();
  for (const ind of list) {
    const group = groups.get(ind.creatureId) ?? {
      creatureId: ind.creatureId,
      name: findCreature(ind.creatureId).name,
      count: 0,
      points: 0,
    };
    group.count += 1;
    group.points += archivePointsOf(ind);
    groups.set(ind.creatureId, group);
  }
  return [...groups.values()].sort((a, b) => a.creatureId.localeCompare(b.creatureId));
}

/** 一批个体归档一共得多少复用点。 */
export function totalPoints(list: readonly Individual[]): number {
  return list.reduce((sum, ind) => sum + archivePointsOf(ind), 0);
}
