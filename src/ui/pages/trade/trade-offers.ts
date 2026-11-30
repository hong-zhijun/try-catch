import { workingUids } from '../../../core/dispatch';
import type { Individual, SaveV10 } from '../../../core/save';

/**
 * 交换弹窗「你给出哪一只」的候选：收藏里去掉打工中的（11 文档 W15）。
 * 交换中的照常列出，由弹窗标「交换中」并不让选（S23）。
 */
export function offerCandidates(save: SaveV10): Individual[] {
  const working = new Set(workingUids(save));
  return save.collection.filter((item) => !working.has(item.uid));
}
