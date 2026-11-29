/**
 * 捕获块面板的文字和颜色（E3 3.1）。纯函数，不碰 DOM；数字来自 src/data/catch-blocks.ts。
 */
import { captureBalance, type CatchBlockDef } from '../../../data/catch-blocks';
import { rarities } from '../../../data/rarities';
import type { RarityId } from '../../../data/types';
import { rarityColor } from '../../theme';

/**
 * 比刚好够用高的捕获块的小标签（E21）：高 n 级写「范围太宽 −X%」，X 按 1 − overTierHoldMult^n 算、四舍五入。
 * 刚好够用、接不住、或稀有度不知道（null）时没有标签。
 */
export function overTierTag(block: CatchBlockDef, rarity: RarityId | null): string | null {
  if (rarity === null) {
    return null;
  }
  const over = block.tier - rarities[rarity].order;
  if (over <= 0) {
    return null;
  }
  const cut = Math.round((1 - captureBalance.overTierHoldMult ** over) * 100);
  return `范围太宽 −${cut}%`;
}

/** 托盘格子角上的短标签（U3）：只留「−X%」；没有标签时为 null。完整文字见 overTierTag。 */
export function overTierShort(block: CatchBlockDef, rarity: RarityId | null): string | null {
  const tag = overTierTag(block, rarity);
  return tag === null ? null : tag.replace('范围太宽 ', '');
}

/** 按住概率的文字（E26）：整数百分比；稀有度不知道时写 ??。 */
export function holdPercentText(chance: number | null): string {
  return chance === null ? '??' : String(Math.round(chance * 100));
}

/**
 * 捕获块左边色条的颜色：它最高能抓到哪一级（等级和稀有度序号对应）。
 * 这是捕获块本身的属性，不泄露精灵的稀有度，所以稀有度不知道时也照常显示。
 */
export function blockColor(block: CatchBlockDef): string {
  const found = Object.values(rarities).find((item) => item.order === block.tier);
  return found === undefined ? rarityColor.debug : rarityColor[found.id];
}
