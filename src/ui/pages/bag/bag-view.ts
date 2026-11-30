/**
 * 背包的内容（纯函数，不碰 DOM）：按「分类」列出手上有的道具。
 * 现在只有捕获块一类；以后加别的道具，在 BagSectionId 里加一类、在 bagSections 里拼一段就行，界面不用改。
 */
import { blockCount } from '../../../core/supply';
import type { SaveV10 } from '../../../core/save';
import { catchBlockIcon, catchBlocks } from '../../../data/catch-blocks';
import { rarities } from '../../../data/rarities';
import type { RarityId } from '../../../data/types';

/** 道具分类。以后的新道具在这里加一类。 */
export type BagSectionId = 'catch-blocks';

export interface BagItem {
  /** 在整个背包里唯一：分类 + 道具编号。 */
  key: string;
  name: string;
  /** 图标地址。 */
  icon: string;
  /** 数量；不限量为 Infinity。 */
  count: number;
  /** 代码写法之类的副标题，等宽字体显示；没有为 null。 */
  code: string | null;
  /** 捕获块：最高能抓的稀有度（用稀有度章显示）；别的道具为 null。 */
  maxRarity: RarityId | null;
  /** 一句说明：从哪来、怎么用。 */
  note: string;
}

export interface BagSection {
  id: BagSectionId;
  title: string;
  items: BagItem[];
}

/** 稀有度序号 → 稀有度：捕获块的等级就是它能接住的最高稀有度的序号（07 E20）。 */
function rarityOfTier(tier: number): RarityId | null {
  const found = (Object.keys(rarities) as RarityId[]).find((id) => rarities[id].order === tier);
  return found ?? null;
}

/** 捕获块：只列手上有的（数量大于 0，拼写捕获块不限量一直有）。 */
function catchBlockItems(save: SaveV10): BagItem[] {
  return catchBlocks
    .map((block) => ({ block, count: blockCount(save, block.id) }))
    .filter(({ count }) => count > 0)
    .map(({ block, count }) => ({
      key: `catch-blocks:${block.id}`,
      name: block.name,
      icon: catchBlockIcon(block.id),
      count,
      code: block.code,
      maxRarity: rarityOfTier(block.tier),
      note: block.unlimited
        ? '不限量，随便用。'
        : '每天在领用处领，也可以用复用点兑换。接住精灵时用掉一个，没接住不扣。',
    }));
}

/** 背包里的全部分类；没有道具的分类也留着（界面上写「没有」）。 */
export function bagSections(save: SaveV10): BagSection[] {
  return [{ id: 'catch-blocks', title: '捕获块', items: catchBlockItems(save) }];
}
