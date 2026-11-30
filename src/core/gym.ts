/**
 * 道馆（docs/10-gym-skill-decisions.md 第 5 节，G2 任务说明第 2 节）：次数、开放条件、开打、结算、馆主的 3 只。
 * 纯逻辑：时间由参数传入（游戏时钟），随机数只通过 rng 取得，数字和台词在 src/data/gyms.ts。
 * 经验不在这里算：打倒的馆主精灵经验走 battleRewards + applyBattleGrowth（G4），由 store 串起来。
 */
import {
  badgeName,
  findGym,
  gymConfig,
  tierName,
  type GymClear,
  type GymId,
  type GymTier,
} from '../data/gyms';
import type { BlockBundle } from '../data/supply-config';
import type { WildSpec } from './battle';
import { rollTraits } from './individual';
import type { Rng } from './rng';
import { addBundle, type SaveV10 } from './save';
import { bundleText, gameDay } from './supply';

/** 1970-01-04 是周日，它的日编号是 3。 */
const SUNDAY_DAY = 3;

/** 开放条件的文字用的数字（0–5），只到 5 座道馆。 */
const NUMERALS = ['零', '一', '二', '三', '四', '五'];

/**
 * 周编号（G7）：按 gameDay（早上 6:00 才算新的一天）取，从 weekStartDay（默认周一）的 6:00 开始算一周。
 * 相邻两周差 1，同一周内返回同一个数。
 */
export function gameWeek(ms: number): number {
  // 周起始那天的日编号：周日是 3，周一是 4，……，周六是 9
  const anchor = SUNDAY_DAY + gymConfig.weekStartDay;
  return Math.floor((gameDay(ms) - anchor) / 7);
}

/**
 * 今天和本周还能挑战几次（G6、G8）。记下的日期（周）等于现在 → 上限减已用；
 * 记下的早于现在 → 已经过期，按没用过算；记下的晚于现在（调试面板往回拨了时钟）→ 当作已经用满，不能刷次数（同 R18）。
 */
export function gymUsage(save: SaveV10, now: number): { dayLeft: number; weekLeft: number } {
  const { gym } = save;
  return {
    dayLeft: leftIn(gym.dayKey, gym.dayCount, gameDay(now), gymConfig.dailyLimit),
    weekLeft: leftIn(gym.weekKey, gym.weekCount, gameWeek(now), gymConfig.weeklyLimit),
  };
}

function leftIn(key: number | null, count: number, current: number, limit: number): number {
  if (key === null || key < current) {
    return limit;
  }
  if (key > current) {
    return 0;
  }
  return Math.max(0, limit - count);
}

/**
 * 一轮的状态（G2）：open 可以挑战；cleared 已经通过过（仍然可以再打）；
 * locked-tier 上一轮没通过；locked-gym 道馆还没开（requires 没满足）。
 */
export type TierState = 'open' | 'cleared' | 'locked-tier' | 'locked-gym';

export function tierState(save: SaveV10, gymId: GymId, tier: GymTier): TierState {
  const { requires } = findGym(gymId);
  if (
    requires !== undefined &&
    !requires.gyms.every((id) => save.gym.cleared[id] >= requires.tier)
  ) {
    return 'locked-gym';
  }
  const done = save.gym.cleared[gymId];
  if (done >= tier) {
    return 'cleared';
  }
  return done >= tier - 1 ? 'open' : 'locked-tier';
}

/**
 * 能不能开打（G2、G6、G18）：返回 null，或者不能开打的原因（界面直接显示）。
 * 依次检查：这一轮开放了没有、今天次数、本周次数、出战队伍。
 */
export function canChallenge(
  save: SaveV10,
  gymId: GymId,
  tier: GymTier,
  now: number,
): string | null {
  const gym = findGym(gymId);
  const state = tierState(save, gymId, tier);
  if (gym.requires !== undefined && state === 'locked-gym') {
    // 「先拿到四座一面徽章」（10 文档 G17）
    return `先拿到${NUMERALS[gym.requires.gyms.length]}座${tierName(gym.requires.tier)}徽章`;
  }
  if (state === 'locked-tier') {
    // locked-tier 只会出现在二面、终面，所以上一轮一定存在
    return `先通过${tierName((tier - 1) as GymTier)}`;
  }
  const { dayLeft, weekLeft } = gymUsage(save, now);
  if (dayLeft <= 0) {
    return '今天的挑战次数用完了';
  }
  if (weekLeft <= 0) {
    return '本周的挑战次数用完了';
  }
  if (save.team.length === 0) {
    return '出战队伍是空的';
  }
  return null;
}

/**
 * 开打时扣一次（G6）：不管输赢、中途关掉都算用掉。返回扣过之后的新存档（不写日志，日志由 store 写）。
 * 不能开打（canChallenge 不为 null）时抛错。
 */
export function startGymChallenge(save: SaveV10, gymId: GymId, tier: GymTier, now: number): SaveV10 {
  const reason = canChallenge(save, gymId, tier, now);
  if (reason !== null) {
    throw new Error(reason);
  }
  const day = gameDay(now);
  const week = gameWeek(now);
  const { gym } = save;
  return {
    ...save,
    gym: {
      ...gym,
      dayKey: day,
      dayCount: (gym.dayKey === day ? gym.dayCount : 0) + 1,
      weekKey: week,
      weekCount: (gym.weekKey === week ? gym.weekCount : 0) + 1,
    },
  };
}

/**
 * 馆主的 3 只精灵（G13、G14）：等级和阶段按配置；技能没写就不填，由 startBattle 用 defaultLoadout 补；
 * 个体差异每场开打时用 rng 随机，不闪光。name 不填，界面用精灵自己的名字。
 */
export function gymOpponents(gymId: GymId, tier: GymTier, rng: Rng): WildSpec[] {
  const def = findGym(gymId).tiers[tier];
  return def.members.map((member) => ({
    creatureId: member.creatureId,
    level: member.level,
    traits: rollTraits(rng),
    stage: def.stage,
    ...(member.skills === undefined ? {} : { skills: [...member.skills] }),
  }));
}

/** 一场道馆挑战的结算结果（G9–G11），给 store 写日志和界面用。 */
export interface GymReport {
  won: boolean;
  /** 赢了得到的复用点（G9）；没赢为 0。 */
  points: number;
  /** 这一轮第一次通过时得到的捕获块（G10）；不是第一次，或者没赢，为 null。 */
  firstClear: BlockBundle | null;
  /** 结算之后这座道馆的徽章等级（G11）。 */
  badge: GymClear;
  /** 这次是不是第一次通过这一轮，徽章因此升级（只升不降）。 */
  badgeUpgraded: boolean;
}

/**
 * 结算（G9–G11）：不含经验。
 * 赢了：加复用点；这一轮第一次通过时，cleared 升到这一轮，并发首通的捕获块。
 * 没赢：存档原样返回，report 写明没过。调用方保证这一轮是开放的（startGymChallenge 检查过）。
 */
export function settleGym(
  save: SaveV10,
  gymId: GymId,
  tier: GymTier,
  won: boolean,
): { save: SaveV10; report: GymReport } {
  const before = save.gym.cleared[gymId];
  if (!won) {
    return {
      save,
      report: { won, points: 0, firstClear: null, badge: before, badgeUpgraded: false },
    };
  }
  const def = findGym(gymId).tiers[tier];
  const first = tier > before;
  const badge: GymClear = first ? tier : before;
  const next: SaveV10 = {
    ...save,
    supplies: {
      ...save.supplies,
      points: save.supplies.points + def.reward,
      blocks: first ? addBundle(save.supplies.blocks, def.firstClear) : save.supplies.blocks,
    },
    gym: { ...save.gym, cleared: { ...save.gym.cleared, [gymId]: badge } },
  };
  return {
    save: next,
    report: {
      won,
      points: def.reward,
      firstClear: first ? def.firstClear : null,
      badge,
      badgeUpgraded: first,
    },
  };
}

/** 开打时的日志（G12）：「gym: 挑战 测试 一面」。 */
export function challengeLogText(gymId: GymId, tier: GymTier): string {
  return `gym: 挑战 ${findGym(gymId).leader} ${tierName(tier)}`;
}

/**
 * 结果的日志（G12）：赢了「gym: 通过 测试 一面 +5 复用点」，第一次通过再追加「 · 首通：Exception ×3 · 徽章 铜」；
 * 没赢「gym: 没过 测试 一面」。
 */
export function resultLogText(gymId: GymId, tier: GymTier, report: GymReport): string {
  const head = `gym: ${report.won ? '通过' : '没过'} ${findGym(gymId).leader} ${tierName(tier)}`;
  if (!report.won) {
    return head;
  }
  const points = `${head} +${report.points} 复用点`;
  if (report.firstClear === null) {
    return points;
  }
  return `${points} · 首通：${bundleText(report.firstClear)} · 徽章 ${badgeName(report.badge)}`;
}
