import { isUnidentified } from '../core/specials';
import { findCreature } from '../core/spawn';
import { locations } from '../data/locations';
import type { BroadcastItem } from '../shared/api';

/**
 * 广播的文案（C5，S30）：「{用户名} 在{地点}抓到了{闪光}{精灵名}」。纯函数，楼层页的广播栏和 Toast 共用。
 * 例：「老王 在天台抓到了闪光能跑神」「小李 在机房抓到了借用检查蟹」「阿张 在工位区抓到了null」。
 * caughtIds 是看的人自己图鉴里抓到过的编号：空指针还没抓到过时名字写 null（和 displayInfo 用同一套规则）。
 */
export function broadcastText(item: BroadcastItem, caughtIds: readonly string[]): string {
  const creature = findCreature(item.creatureId);
  const name = isUnidentified(creature, caughtIds) ? 'null' : creature.name;
  const shiny = item.shiny ? '闪光' : '';
  return `${item.userName} 在${placeName(item.location)}抓到了${shiny}${name}`;
}

/** 地点的中文名；找不到（不该发生）时写编号。广播和协作求助的文案共用。 */
export function placeName(location: string): string {
  return Object.values(locations).find((place) => place.id === location)?.name ?? location;
}
