/**
 * 捕获块（E20–E25，docs/07-v0.4-content-decisions.md 第 3 节）。纯逻辑：随机数只通过传入的 Rng 取得。
 * 数字全部在 src/data/catch-blocks.ts 的 captureBalance 里，这里只读它。
 */
import { catchBlocks, captureBalance, type CatchBlockDef } from '../data/catch-blocks';
import { rarities } from '../data/rarities';
import type { RarityId } from '../data/types';
import type { Rng } from './rng';

/**
 * 一次停笔的结果（E23）：
 * - zone-miss：停笔没接住（判定区没中）。
 * - broke-free：接住了，但按住没过，挣脱了。
 * - too-small：接住了，但捕获块等级不够、又不能越级（reachUp 为 false；现在的配置里没有这种块），按住直接失败（不掷骰）。
 * - caught：两步都过，抓到了。
 */
export type CatchResult = 'zone-miss' | 'broke-free' | 'too-small' | 'caught';

/** 捕获块等级不低于稀有度序号：够用（E20 的「接得住」）。 */
export function coversRarity(block: CatchBlockDef, rarity: RarityId): boolean {
  return block.tier >= rarities[rarity].order;
}

/** 捕获块比稀有度差几级（够用时为 0）。 */
export function tiersShort(block: CatchBlockDef, rarity: RarityId): number {
  return Math.max(0, rarities[rarity].order - block.tier);
}

/** 能不能拿来抓：够用，或者能越级硬接（09 R37）。 */
export function canUseBlock(block: CatchBlockDef, rarity: RarityId): boolean {
  return coversRarity(block, rarity) || block.reachUp;
}

/** 刚好够用的那一级（E21 的默认选中）。 */
export function defaultBlock(rarity: RarityId): CatchBlockDef {
  const block = catchBlocks.find((item) => coversRarity(item, rarity));
  if (block === undefined) {
    throw new RangeError(`没有能接住 ${rarity} 级的捕获块`);
  }
  return block;
}

/** 不能用时的说明文字，例如「接不住 ERROR 级，需要 catch (Throwable) 以上」；能用（含越级）返回 null。 */
export function blockBlockedReason(block: CatchBlockDef, rarity: RarityId): string | null {
  if (canUseBlock(block, rarity)) {
    return null;
  }
  return `接不住 ${rarities[rarity].label} 级，需要 ${defaultBlock(rarity).code} 以上`;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

/**
 * 越级硬接时断点判定区的缩放：捕获块的 underTierZoneMult^(差的级数)；够用时为 1。
 * 拼写捕获块每差一级只剩 3 成（配置 underTierZoneMult），其余捕获块不缩（它们的代价在按住概率上）。
 */
export function blockZoneScale(block: CatchBlockDef, rarity: RarityId): number {
  return block.underTierZoneMult ** tiersShort(block, rarity);
}

/** 判定区的体力系数（E24）：满血 0.6，残血接近 1.6。剩余体力比例裁到 0–1。 */
export function captureZoneFactor(hpRatio: number): number {
  return captureBalance.hpZoneMin + captureBalance.hpZoneSpan * (1 - clamp01(hpRatio));
}

/**
 * 按住概率（E25）。高出的等级每级 × overTierHoldMult，越级硬接每差一级 × 捕获块的 underTierHoldMult（09 R37）；
 * 不能用的捕获块为 0；结果最高 maxHold。
 * hpRatio 是野生方的剩余体力比例（直接捕捉按满血，即 1）；hasStatus 是野生方身上有没有任何状态。
 */
export function holdChance(input: {
  rarity: RarityId;
  hpRatio: number;
  hasStatus: boolean;
  block: CatchBlockDef;
}): number {
  const { rarity, hpRatio, hasStatus, block } = input;
  if (!canUseBlock(block, rarity)) {
    return 0;
  }
  const base =
    captureBalance.baseHold[rarity] +
    captureBalance.hpHoldBonus * (1 - clamp01(hpRatio)) +
    (hasStatus ? captureBalance.statusHoldBonus : 0);
  const diff = block.tier - rarities[rarity].order;
  const mult =
    diff >= 0 ? captureBalance.overTierHoldMult ** diff : block.underTierHoldMult ** -diff;
  return Math.min(captureBalance.maxHold, base * mult);
}

/** 按住判定（E23 第二步）：以 chance 的概率按住。chance 为 0 时必定失败。 */
export function rollHold(chance: number, rng: Rng): boolean {
  return rng.chance(chance);
}

/**
 * 一次停笔的完整判定（E23）：先看判定区是否接住；接住后，捕获块能用（够用或能越级）才掷按住。
 * forced 为调试面板的「按住判定必定成功」：只替换掷骰，不改变「不能越级的块接不住」的规则。
 */
export function judgeCatch(
  input: {
    zoneHit: boolean;
    block: CatchBlockDef;
    rarity: RarityId;
    hpRatio: number;
    hasStatus: boolean;
    forced?: boolean;
  },
  rng: Rng,
): CatchResult {
  if (!input.zoneHit) {
    return 'zone-miss';
  }
  if (!canUseBlock(input.block, input.rarity)) {
    return 'too-small';
  }
  // TODO(规则待定): 调试的「按住判定必定成功」是否也越过「接不住」，文档没写；这里仍按接不住直接失败。
  const chance = holdChance(input);
  const held = input.forced === true || rollHold(chance, rng);
  return held ? 'caught' : 'broke-free';
}
