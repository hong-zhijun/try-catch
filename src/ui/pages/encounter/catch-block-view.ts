/**
 * 捕获块面板的文字和颜色（E3 3.1）。纯函数，不碰 DOM；数字来自 src/data/catch-blocks.ts。
 */
import { canUseBlock, coversRarity } from '../../../core/catch-block';
import {
  captureBalance,
  catchBlocks,
  type CatchBlockDef,
  type CatchBlockId,
} from '../../../data/catch-blocks';
import { rarities } from '../../../data/rarities';
import type { RarityId } from '../../../data/types';
import { rarityColor } from '../../theme';

/**
 * 和刚好够用差了级别的捕获块的小标签：
 * - 高 n 级（E21）：「范围太宽 −X%」，X 按 1 − overTierHoldMult^n 算；
 * - 越级硬接差 n 级（09 R41）：「范围不够，差 n 级 −X%」，X 按 1 − underTierHoldMult^n 算。
 * 四舍五入到整数。刚好够用、不能用（拼写块越级）、或稀有度不知道（null）时没有标签。
 */
export function overTierTag(block: CatchBlockDef, rarity: RarityId | null): string | null {
  if (rarity === null || !canUseBlock(block, rarity)) {
    return null;
  }
  const diff = block.tier - rarities[rarity].order;
  if (diff > 0) {
    return `范围太宽 −${cutPercent(captureBalance.overTierHoldMult, diff)}%`;
  }
  if (diff < 0) {
    return `范围不够，差 ${-diff} 级 −${cutPercent(captureBalance.underTierHoldMult, -diff)}%`;
  }
  return null;
}

function cutPercent(mult: number, levels: number): number {
  return Math.round((1 - mult ** levels) * 100);
}

/** 托盘格子角上的短标签（U3）：只留「−X%」；没有标签时为 null。完整文字见 overTierTag。 */
export function overTierShort(block: CatchBlockDef, rarity: RarityId | null): string | null {
  const tag = overTierTag(block, rarity);
  return tag === null ? null : tag.slice(tag.lastIndexOf(' ') + 1);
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

/** 托盘里一个捕获块现在有几个（09 R20）：不限量的为 Infinity。 */
export type BlockCounter = (id: CatchBlockId) => number;

/**
 * 托盘该选中哪个（09 R20、R21、R41）：
 * - 选过的还有货，就用选过的；
 * - 稀有度不知道（空指针没抓到过）：有货的最高一级；
 * - 否则：够用、而且有货的最低一级；
 * - 够用的都没货：有货、能越级硬接的最高一级；
 * - 连这也没有：刚好够用的那一级（界面置灰，不能捕捉）。
 */
export function pickBlock(
  rarity: RarityId | null,
  count: BlockCounter,
  remembered: CatchBlockId | null,
): CatchBlockId {
  if (remembered !== null && count(remembered) > 0) {
    return remembered;
  }
  if (rarity === null) {
    const stocked = catchBlocks.filter((block) => count(block.id) > 0);
    return (stocked.at(-1) ?? catchBlocks[catchBlocks.length - 1]).id;
  }
  const covering = catchBlocks.filter((block) => coversRarity(block, rarity));
  const fit = covering.find((block) => count(block.id) > 0);
  if (fit !== undefined) {
    return fit.id;
  }
  const reach = catchBlocks.filter(
    (block) => !coversRarity(block, rarity) && block.reachUp && count(block.id) > 0,
  );
  return (reach.at(-1) ?? covering[0]).id;
}

/** 够用的捕获块里有没有还有货的（09 R42：没有时越级提示带「去领用处」）。 */
export function hasCoveringStock(rarity: RarityId, count: BlockCounter): boolean {
  return catchBlocks.some((block) => coversRarity(block, rarity) && count(block.id) > 0);
}

/**
 * 高级块抓低级的确认（09 R46、R47）：选中的块比刚好够用的高，又有更便宜、够用、有货的块时，返回最便宜的那个；
 * 否则（刚好够用、越级、更便宜的都没货、稀有度不知道）返回 null，不用确认。
 */
export function cheaperBlock(
  rarity: RarityId | null,
  selected: CatchBlockId,
  count: BlockCounter,
): CatchBlockDef | null {
  if (rarity === null) {
    return null;
  }
  const current = catchBlocks.find((block) => block.id === selected);
  if (current === undefined) {
    return null;
  }
  return (
    catchBlocks.find(
      (block) => block.tier < current.tier && coversRarity(block, rarity) && count(block.id) > 0,
    ) ?? null
  );
}

/** 数量的文字：不限量写 ∞（09 R20）。 */
export function countText(count: number): string {
  return Number.isFinite(count) ? `×${count}` : '∞';
}
