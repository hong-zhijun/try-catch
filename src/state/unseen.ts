import { LOCATION_IDS, type WorldState } from '../core/world';

/** 当前世界里的全部遭遇编号，按地点顺序排列。 */
export function encounterIds(world: WorldState): string[] {
  const ids: string[] = [];
  for (const location of LOCATION_IDS) {
    const encounter = world.locations[location].encounter;
    if (encounter !== null) {
      ids.push(encounter.id);
    }
  }
  return ids;
}

/**
 * 还没看过的遭遇数：此刻还在、且不在已看列表里的遭遇。
 * 遭遇结束后自然不再计数，已看列表里留着它的编号没有影响。
 */
export function countUnseenEncounters(world: WorldState, viewed: readonly string[]): number {
  const viewedSet = new Set(viewed);
  let count = 0;
  for (const location of LOCATION_IDS) {
    const encounter = world.locations[location].encounter;
    if (encounter !== null && !viewedSet.has(encounter.id)) {
      count += 1;
    }
  }
  return count;
}
