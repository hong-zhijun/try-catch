import { isAreaUnlocked } from '../../../core/areas';
import type { WorldState } from '../../../core/world';
import { areas, type AreaId } from '../../../data/areas';

/**
 * 每个区域现在有几处遭遇（U1 3.3）。未开放的区域记 0：调试面板能在未开放的地点强刷，这时不算，也不冒红点。
 * 电梯面板的红点和工作台的楼层巡查都用它。
 */
export function encounterCountByArea(
  world: WorldState,
  caughtCount: number,
): Record<AreaId, number> {
  const counts = {} as Record<AreaId, number>;
  for (const area of areas) {
    counts[area.id] = isAreaUnlocked(area, caughtCount)
      ? area.locations.filter((location) => world.locations[location].encounter !== null).length
      : 0;
  }
  return counts;
}

/** 所有开放区域的遭遇总数：楼层巡查的徽标。 */
export function totalEncounters(counts: Record<AreaId, number>): number {
  return Object.values(counts).reduce((sum, count) => sum + count, 0);
}
