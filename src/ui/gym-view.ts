/**
 * 道馆界面的文案（G3）：纯函数，时间由参数传入（游戏时钟），不碰 DOM。
 * 数字和名称在 src/data/gyms.ts，规则在 src/core/gym.ts；这里只把它们拼成界面上的字。
 */
import type { TierState } from '../core/gym';
import { localParts } from '../core/time';
import { bundleText } from '../core/supply';
import {
  badgeName,
  findGym,
  gymConfig,
  GYM_IDS,
  tierName,
  type GymClear,
  type GymDef,
  type GymId,
  type GymTier,
  type GymTierDef,
} from '../data/gyms';
import { supplyConfig } from '../data/supply-config';

/** 今天和本周还能挑战几次（core/gym 的 gymUsage 的结果）。 */
export interface GymUsageView {
  dayLeft: number;
  weekLeft: number;
}

/** 星期的中文名，下标是 Date.getDay() 的值（0 = 周日）。 */
const WEEKDAY_NAMES = ['日', '一', '二', '三', '四', '五', '六'] as const;

/** 「今天还能挑战 N / 3 次 · 本周 M / 10 次」（G17、工作台 G16）。 */
export function usageText(usage: GymUsageView): string {
  return `今天还能挑战 ${usage.dayLeft} / ${gymConfig.dailyLimit} 次 · 本周 ${usage.weekLeft} / ${gymConfig.weeklyLimit} 次`;
}

/**
 * 次数用完时写明什么时候恢复（G17）：周次用完写「下周一 6:00 恢复」（两个都用完也写这个）；
 * 只是今天用完写「明天 6:00 恢复」。都没用完为 null。
 * 凌晨（6:00 之前）还算前一天：今天用完的次数到今天早上 6:00 就恢复，写「今天 6:00 恢复」；
 * 周一 6:00 之前同理。
 * TODO(规则待定): 文档只写了「明天 6:00 恢复」「下周一 6:00 恢复」，凌晨和周一早上的「今天 6:00」是按游戏日的口径临时推的。
 */
export function resetText(usage: GymUsageView, now: number): string | null {
  const { day, minutes } = localParts(now);
  const hour = supplyConfig.dayStartHour;
  const beforeReset = minutes < hour * 60;
  if (usage.weekLeft <= 0) {
    if (day === gymConfig.weekStartDay && beforeReset) {
      return `今天 ${hour}:00 恢复`;
    }
    return `下${weekdayName(gymConfig.weekStartDay)} ${hour}:00 恢复`;
  }
  if (usage.dayLeft <= 0) {
    return `${beforeReset ? '今天' : '明天'} ${hour}:00 恢复`;
  }
  return null;
}

function weekdayName(day: number): string {
  return `周${WEEKDAY_NAMES[day]}`;
}

/**
 * 这一轮锁住的原因（G17）：先通过上一轮（「先通过一面」），或者道馆还没开（「先拿到测试、运维、产品经理、架构师的一面徽章」，
 * 名单从 requires 生成）。没锁住为 null。
 */
export function lockReasonText(state: TierState, gym: GymDef, tier: GymTier): string | null {
  if (state === 'locked-gym') {
    const requires = gym.requires;
    if (requires === undefined) {
      return null;
    }
    const names = requires.gyms.map((id) => findGym(id).leader).join('、');
    return `先拿到${names}的${tierName(requires.tier)}徽章`;
  }
  if (state === 'locked-tier') {
    // 二面、终面才会锁在上一轮，所以上一轮一定存在
    return `先通过${tierName((tier - 1) as GymTier)}`;
  }
  return null;
}

/** 这一轮的等级范围（G17）：三只里最低到最高，「Lv.15–18」；一样就只写一个「Lv.15」。 */
export function levelRangeText(def: GymTierDef): string {
  const levels = def.members.map((member) => member.level);
  const min = Math.min(...levels);
  const max = Math.max(...levels);
  return min === max ? `Lv.${min}` : `Lv.${min}–${max}`;
}

/**
 * 首通奖励那一行（G18）：这一轮还没通过过写「首通：Exception ×3 · 铜徽章」，通过过写「首通奖励已领」。
 * 徽章的等级就是这一轮的轮次（一面铜、二面银、终面金，G11）。
 */
export function firstClearText(gym: GymDef, tier: GymTier, cleared: GymClear): string {
  if (cleared >= tier) {
    return '首通奖励已领';
  }
  return `首通：${bundleText(gym.tiers[tier].firstClear)} · ${badgeName(tier)}徽章`;
}

/** 徽章的 title（G2）：「测试 · 银（二面）」；没有得到的写「测试 · 未得到」。 */
export function medalTitle(gym: GymDef, level: GymClear): string {
  if (level === 0) {
    return `${gym.leader} · 未得到`;
  }
  return `${gym.leader} · ${badgeName(level)}（${tierName(level)}）`;
}

/**
 * 对方工牌上方的一行（G19）：「测试 · 一面 · 第 2 / 3 只」。index 从 0 开始，是第几只的下标（已经倒下的个数）；
 * 超过最后一只的按最后一只算（打完最后一只时不会写成第 4 只）。
 */
export function opponentCaption(gym: GymDef, tier: GymTier, index: number): string {
  const total = gym.tiers[tier].members.length;
  const shown = Math.min(Math.max(index, 0), total - 1) + 1;
  return `${gym.leader} · ${tierName(tier)} · 第 ${shown} / ${total} 只`;
}

/** 馆主立绘缺图时圆底上的字（G2）：职位的第一个字，「测」「运」「产」「架」「C」。 */
export function leaderInitial(leader: string): string {
  return Array.from(leader)[0] ?? '';
}

/**
 * 同事页要显示的徽章（G21）：只留得到的（等级 1 以上），按道馆的配置顺序。
 */
export function earnedBadges(
  badges: Record<GymId, GymClear>,
): { gymId: GymId; level: Exclude<GymClear, 0> }[] {
  return GYM_IDS.flatMap((gymId) => {
    const level = badges[gymId];
    return level === 0 ? [] : [{ gymId, level }];
  });
}
