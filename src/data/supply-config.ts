/**
 * 捕获块的来源：每日领用、连续奖励、入职礼包、归档换复用点、兑换（docs/09-supply-decisions.md）。
 * 逻辑里只读这里，不写死数字。
 */
import type { CatchBlockId } from './catch-blocks';
import type { RarityId } from './types';

/** 一份捕获块：各级多少个，没写的就是 0。 */
export type BlockBundle = Partial<Record<CatchBlockId, number>>;

export const supplyConfig = {
  /** 「一天」从几点开始算（R9）：凌晨算前一天。 */
  dayStartHour: 6,
  /** 最多补领几天（R4）。 */
  maxBackfillDays: 3,
  /** 每天一份（R10）。 */
  daily: { runtime: 5, exception: 2 } satisfies BlockBundle,
  /** 连续几天一轮（R5）。 */
  streakLength: 5,
  /** 连续到一轮的最后一天额外给的（R11）。 */
  streakBonus: { throwable: 1 } satisfies BlockBundle,
  /** 入职礼包：新存档、旧存档升到 v7 时各给一次（R12）。 */
  starterPack: { runtime: 10, exception: 5, throwable: 2 } satisfies BlockBundle,
  /** 归档一只得多少复用点，只看稀有度（R7 ④、R13）。 */
  archivePoints: { debug: 1, info: 3, warn: 8, error: 20, fatal: 50 } satisfies Record<
    RarityId,
    number
  >,
  /** 兑换一个捕获块要多少复用点（R14）。不限量的拼写捕获块不卖，不在这里。 */
  prices: { runtime: 4, exception: 10, throwable: 40, 'catch-all': 120 } satisfies BlockBundle,
  /** 珍贵个体（R7 ③）：归档前多确认一次。达到这个阶段或这个等级就算。 */
  precious: { stageAtLeast: 'beta', levelAtLeast: 20 } as const,
} as const;
