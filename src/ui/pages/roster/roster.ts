/**
 * 花名册（09 文档第 4、8 节）的筛选、排序、叠放和宫格上的标记。纯函数，不碰 DOM。
 */
import { workingUids } from '../../../core/dispatch';
import { canMergeNow } from '../../../core/stage';
import type { Individual, SaveV10 } from '../../../core/save';
import { findCreature } from '../../../core/spawn';
import { rarities } from '../../../data/rarities';
import type { FamilyId, RarityId } from '../../../data/types';

export type RosterSort = 'id' | 'rarity' | 'level' | 'recent';

/** 排序的选项文字（R31）。 */
export const sortLabels: Record<RosterSort, string> = {
  id: '按编号',
  rarity: '稀有度从高到低',
  level: '等级从高到低',
  recent: '最近抓到',
};

export interface RosterFilter {
  /** 名字或编号；空串不筛。 */
  query: string;
  family: FamilyId | 'all';
  rarity: RarityId | 'all';
  sort: RosterSort;
}

export function defaultRosterFilter(): RosterFilter {
  return { query: '', family: 'all', rarity: 'all', sort: 'id' };
}

/** 一种精灵的一组个体（R30）：items[0] 是等级最高的那只（同等级先抓到的在前）。 */
export interface RosterGroup {
  creatureId: string;
  items: Individual[];
}

/** 组内顺序：等级从高到低，同等级按抓到时间从早到晚。 */
function byLevel(a: Individual, b: Individual): number {
  return b.level - a.level || a.caughtAt - b.caughtAt;
}

/** 筛选后按种类叠成组，再按 filter.sort 排组（R30、R31）。 */
export function rosterGroups(
  collection: readonly Individual[],
  filter: RosterFilter,
): RosterGroup[] {
  const key = filter.query.trim().toLowerCase();
  const idKey = key.startsWith('#') ? key.slice(1) : key;
  const groups = new Map<string, Individual[]>();
  for (const item of collection) {
    const creature = findCreature(item.creatureId);
    if (filter.family !== 'all' && creature.family !== filter.family) {
      continue;
    }
    if (filter.rarity !== 'all' && creature.rarity !== filter.rarity) {
      continue;
    }
    if (key !== '' && !creature.name.toLowerCase().includes(key) && !creature.id.includes(idKey)) {
      continue;
    }
    const list = groups.get(item.creatureId) ?? [];
    list.push(item);
    groups.set(item.creatureId, list);
  }
  const result = Array.from(groups, ([creatureId, items]) => ({
    creatureId,
    items: [...items].sort(byLevel),
  }));
  return result.sort((a, b) => compareGroups(a, b, filter.sort));
}

function compareGroups(a: RosterGroup, b: RosterGroup, sort: RosterSort): number {
  const byId = a.creatureId.localeCompare(b.creatureId);
  switch (sort) {
    case 'rarity': {
      const ra = rarities[findCreature(a.creatureId).rarity].order;
      const rb = rarities[findCreature(b.creatureId).rarity].order;
      return rb - ra || byId;
    }
    case 'level':
      return b.items[0].level - a.items[0].level || byId;
    case 'recent':
      return latest(b) - latest(a) || byId;
    case 'id':
      return byId;
  }
}

function latest(group: RosterGroup): number {
  return Math.max(...group.items.map((item) => item.caughtAt));
}

/** 收藏里一共几种（R34 的「M 种」）。 */
export function speciesCount(collection: readonly Individual[]): number {
  return new Set(collection.map((item) => item.creatureId)).size;
}

/**
 * 一只个体的小标签（R32）：在出战队伍、防守队里，交换中，打工中（11 文档 W37；working 是打工中的个体 uid）。
 */
export function rosterTags(
  uid: string,
  team: readonly string[],
  defense: readonly string[],
  locked: readonly string[],
  working: readonly string[] = [],
): string[] {
  const tags: string[] = [];
  if (team.includes(uid)) {
    tags.push('出战');
  }
  if (defense.includes(uid)) {
    tags.push('防守');
  }
  if (locked.includes(uid)) {
    tags.push('交换中');
  }
  if (working.includes(uid)) {
    tags.push('打工中');
  }
  return tags;
}

/**
 * 宫格一格上的标记（09 R52）：这一种里有没有在出战、防守、交换中、打工中、闪光的，凑没凑够材料能合并。
 * tags 的顺序固定：出战、防守、交换中、打工中。
 */
export function groupMarks(
  group: RosterGroup,
  save: SaveV10,
  locked: readonly string[],
): { tags: string[]; shiny: boolean; mergeable: boolean } {
  const working = workingUids(save);
  const has = new Set(
    group.items.flatMap((item) =>
      rosterTags(item.uid, save.team, save.defense, locked, working),
    ),
  );
  return {
    tags: ['出战', '防守', '交换中', '打工中'].filter((tag) => has.has(tag)),
    shiny: group.items.some((item) => item.shiny),
    mergeable: group.items.some((item) => canMergeNow(save, item.uid, locked)),
  };
}

/** 收藏里有几种精灵现在能合并（09 R53，工作台区块）。 */
export function mergeableSpecies(save: SaveV10, locked: readonly string[]): number {
  const ids = new Set(
    save.collection.filter((item) => canMergeNow(save, item.uid, locked)).map((i) => i.creatureId),
  );
  return ids.size;
}
