import type { Individual } from '../../../core/save';

/**
 * 选精灵弹窗选好以后的名单（09 R36）：index 上原来有人就原位替换（顺序不变）；空格子（index 不小于名单长度）补到队尾。
 * uid 已经在名单里时原样返回（弹窗里本来就不列它们）。
 */
export function placeInList(list: readonly string[], index: number, uid: string): string[] {
  if (list.includes(uid)) {
    return [...list];
  }
  if (index < list.length) {
    return list.map((other, i) => (i === index ? uid : other));
  }
  return [...list, uid];
}

/** 选精灵弹窗里能选的个体（R36）：不在这份名单里的；在另一份名单里的照常能选。 */
export function pickCandidates(
  collection: readonly Individual[],
  list: readonly string[],
): Individual[] {
  const onList = new Set(list);
  return collection.filter((item) => !onList.has(item.uid));
}
