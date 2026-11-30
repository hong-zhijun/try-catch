/**
 * 花名册（09 文档第 4 节）的筛选、排序、叠放和勾选规则。纯函数，不碰 DOM。
 */
import { archiveBlockedReason } from '../../../core/supply';
import type { Individual, SaveV9 } from '../../../core/save';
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
 * 这一只现在能不能勾上（R33）：已经勾着的总能取消（返回 null）；
 * 没勾的，加上它以后这一批还能归档才行，否则返回原因（出战队伍、防守队、交换中、每种至少留一只）。
 */
export function selectBlockedReason(
  save: SaveV9,
  selected: readonly string[],
  uid: string,
  locked: readonly string[],
): string | null {
  if (selected.includes(uid)) {
    return null;
  }
  return archiveBlockedReason(save, [...selected, uid], locked);
}

/** 只保留还在收藏里的勾选（归档、交换、合并之后有的个体已经不在了）。 */
export function liveSelection(save: SaveV9, selected: readonly string[]): string[] {
  const uids = new Set(save.collection.map((item) => item.uid));
  return selected.filter((uid) => uids.has(uid));
}

/** 一只个体的小标签（R32）：在出战队伍、防守队里，交换中。 */
export function rosterTags(
  uid: string,
  team: readonly string[],
  defense: readonly string[],
  locked: readonly string[],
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
  return tags;
}
