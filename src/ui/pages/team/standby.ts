import type { Individual } from '../../../core/save';
import { findCreature } from '../../../core/spawn';
import type { FamilyId } from '../../../data/types';

/** 待命名单的筛选（U2）：关键字（空串是不筛）和族群（'all' 是全部）。 */
export interface StandbyFilter {
  query: string;
  family: FamilyId | 'all';
}

/** 默认的筛选：关键字为空，族群全部。 */
export function defaultStandbyFilter(): StandbyFilter {
  return { query: '', family: 'all' };
}

/** 同一种的待命个体叠成一组。best 是这组里排第一的那只，rest 是其余的（同样的顺序）。 */
export interface StandbyGroup {
  creatureId: string;
  best: Individual;
  rest: Individual[];
}

/**
 * 待命名单：collection 里不在 list 上的个体，按 filter 过滤，再按种类叠成组。
 * - 个体顺序和现在一样：等级从高到低，同等级按 caughtAt 从早到晚。
 * - 一组里的顺序同上，best 是第一只；组和组之间按各自 best 的顺序排。
 * - 关键字：去掉首尾空格、转小写；精灵名字（转小写）包含它，或者编号包含它（关键字开头的 # 去掉再比），就算匹配。
 * - 族群按精灵配置的 family 比（不看 017 那种战斗里随机族群的被动）。
 */
export function standbyGroups(
  collection: Individual[],
  list: string[],
  filter: StandbyFilter,
): StandbyGroup[] {
  const key = filter.query.trim().toLowerCase();
  const members = new Map<string, Individual[]>();
  for (const item of standbyOf(collection, list)) {
    if (!matchesFilter(item, key, filter.family)) {
      continue;
    }
    const same = members.get(item.creatureId);
    if (same === undefined) {
      members.set(item.creatureId, [item]);
    } else {
      same.push(item);
    }
  }
  return Array.from(members, ([creatureId, group]) => {
    const [best, ...rest] = group;
    return { creatureId, best, rest };
  });
}

/** 待命个体总数（不看筛选），标题上的「· N 只」用。 */
export function standbyCount(collection: Individual[], list: string[]): number {
  return standbyOf(collection, list).length;
}

/** 不在名单上的个体，按默认顺序排：等级从高到低，同等级按 caughtAt 从早到晚。 */
function standbyOf(collection: Individual[], list: string[]): Individual[] {
  const onList = new Set(list);
  return collection
    .filter((item) => !onList.has(item.uid))
    .sort((a, b) => b.level - a.level || a.caughtAt - b.caughtAt);
}

/** key 已经去掉首尾空格、转小写；空串不筛关键字。 */
function matchesFilter(item: Individual, key: string, family: FamilyId | 'all'): boolean {
  const creature = findCreature(item.creatureId);
  if (family !== 'all' && creature.family !== family) {
    return false;
  }
  if (key === '') {
    return true;
  }
  const idKey = key.startsWith('#') ? key.slice(1) : key;
  return creature.name.toLowerCase().includes(key) || creature.id.includes(idKey);
}
