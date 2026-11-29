import { areas, type AreaDef, type AreaId } from '../data/areas';
import { battleConfig } from '../data/battle-config';
import { locations } from '../data/locations';
import type { CreatureDef, LocationId } from '../data/types';
import { rollLevel } from './individual';
import type { Rng } from './rng';

/** 地点所在的区域。 */
export function areaOf(location: LocationId): AreaDef {
  const id = locations[location].area;
  const area = areas.find((item) => item.id === id);
  if (area === undefined) {
    throw new Error(`找不到区域 ${id}`);
  }
  return area;
}

/** 区域是否已解锁：图鉴已捕获种数达到门槛，刚好等于也算（07 E1）。 */
export function isAreaUnlocked(area: AreaDef, caughtCount: number): boolean {
  return caughtCount >= area.unlockAt;
}

/** 已解锁的区域，按区域顺序。 */
export function unlockedAreas(caughtCount: number): AreaDef[] {
  return areas.filter((area) => isAreaUnlocked(area, caughtCount));
}

/** 已解锁区域的全部地点。只有这些地点参与刷新（07 E2）。 */
export function activeLocations(caughtCount: number): LocationId[] {
  return unlockedAreas(caughtCount).flatMap((area) => area.locations);
}

/** 捕获种数从 before 变成 after 时新解锁的区域，按区域顺序；没有增加时为空。 */
export function newlyUnlocked(before: number, after: number): AreaDef[] {
  return areas.filter((area) => before < area.unlockAt && after >= area.unlockAt);
}

/**
 * 遭遇的等级（07 E3）：原来的野生等级加上所在区域的加成，不超过等级上限。
 * 生成遭遇等级只走这里：新遭遇、滴答姆变身、竞态双子的另一只。
 */
export function encounterLevel(creature: CreatureDef, location: LocationId, rng: Rng): number {
  return Math.min(battleConfig.maxLevel, rollLevel(creature, rng) + areaOf(location).levelBonus);
}

/**
 * 精灵属于哪些区域（图鉴的区域筛选用，docs/tasks/E2.md 第 5 节）：
 * 有出没地点的，按地点所在的区域（可能不止一个，按区域顺序）；
 * 没有出没地点的（开局赠送、遭遇里变来的、空指针），按进化来源的区域算，来源也没有地点就继续往前找；
 * 一路都没有的算 3F 研发部（floor-3）。catalog 是全部精灵配置，用来查进化来源；
 * 找不到来源或进化链成环时也停在 3F。
 */
export function creatureAreaIds(creature: CreatureDef, catalog: readonly CreatureDef[]): AreaId[] {
  const seen = new Set<string>();
  let current: CreatureDef | undefined = creature;
  while (current !== undefined && !seen.has(current.id)) {
    seen.add(current.id);
    if (current.habitats.length > 0) {
      const owned = new Set(current.habitats.map((habitat) => areaOf(habitat.location).id));
      return areas.filter((area) => owned.has(area.id)).map((area) => area.id);
    }
    const from: string | undefined = current.evolution?.from;
    current = from === undefined ? undefined : catalog.find((item) => item.id === from);
  }
  return ['floor-3'];
}
