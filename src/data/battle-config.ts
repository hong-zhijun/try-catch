import type { FamilyId } from './types';

/**
 * 战斗与成长参数（B1 第 5 节，数值照任务说明录入）。
 * 逻辑里只读这里，不写死数字。
 */
export const battleConfig = {
  /** 等级上限（D21）。升阶的阶段上限 B5 再加。 */
  maxLevel: 60,
  /** 族群克制：攻击方 → 被克制方（01 文档 3.3）。 */
  strongAgainst: {
    life: 'bug',
    bug: 'stack',
    stack: 'office',
    office: 'mystic',
    mystic: 'life',
  } satisfies Record<FamilyId, FamilyId>,
  /** 克制倍率；反方向（被克制方打克制方）用 weak。 */
  effectiveness: { strong: 1.5, weak: 0.67 },
  /** 伤害随机浮动区间（D15）。 */
  damageRandom: [0.85, 1.0],
  /** 暴击率和倍率（D15）。 */
  critChance: 1 / 16,
  critMultiplier: 1.5,
  /** 一场战斗的回合上限（D10）。 */
  maxTurns: 30,
  /** 野生精灵体力低于最大体力的这个比例时，才会选只有回复效果的技能（D51）。 */
  wildHealBelow: 0.5,
  /** 出战最多带几个技能（D17）。 */
  loadoutSize: 4,
  /** 每打倒一只野生精灵的经验基数，按它的稀有度（D19、D20）。 */
  expYield: { debug: 50, info: 60, warn: 75, error: 100, fatal: 150 },
  /** 经验公式里野生等级的除数。 */
  expLevelDivisor: 7,
  /** 状态效果和被动的数值（B6a，05 文档 D40）。挂上的回合数写在技能或被动自己身上。 */
  mechanics: {
    /** 减速：速度乘这个数（比先后手时用）。 */
    slowMultiplier: 0.5,
    /** 002 缺陷甲的「技能失效」挂上后的回合数。文档只写了「有概率」，持续多久未定；用掉即移除。 */
    // TODO(规则待定): 002 挂上的 nullify 持续回合数文档没写，先取 1 回合（用掉即移除，没用掉就到回合结束）。
    nullifyTurns: 1,
  },
} as const;
