import type { SpecialId } from './types';

/**
 * M4 特殊机制的参数，全部可配置。
 * 逻辑里只按精灵配置的 special 字段识别，不写死精灵编号。
 */
export const specialConfig = {
  heisenberg: {
    /** 页面切到后台累计满这么久，回来时现身。 */
    revealAfterMs: 10_000,
  },
  tickSlime: {
    /** 遭遇存在满这么久，原地变成溢出姆。 */
    overflowAfterMs: 30 * 60_000,
    /** 按遭遇存在时长分阶段；fromMs 是这一阶段的起点，按顺序覆盖。 */
    stages: [
      { fromMs: 0, displayScale: 1, zoneWidthScale: 1 },
      { fromMs: 10 * 60_000, displayScale: 1.2, zoneWidthScale: 0.85 },
      { fromMs: 20 * 60_000, displayScale: 1.4, zoneWidthScale: 0.7 },
    ],
  },
  raceTwins: {
    /** 竞态双子只剩一只时，画面里的立绘缩小到这个倍数（B8，立绘本来画的是两只，暂时这样表示）。 */
    singleDisplayScale: 0.8,
  },
} as const;

/**
 * 遭遇界面底部日志里的暗示文案：特殊精灵看起来「不太对劲」时，提醒玩家这是机制，不是坏了。
 * 只点到为止，不直接说出做法。按精灵配置的 special 字段取。
 */
export const specialHints = {
  /** 海森堡虫还没现身时显示（代替「一只野生的 … 出现了」）。 */
  heisenbergHidden: ['它好像在你看着的时候不会出现……', '也许该假装去忙点别的。'],
  /** 其他特殊精灵：显示在「一只野生的 … 出现了」下面。 */
  encounter: {
    'tick-slime': ['它好像在一点点变大……'],
    deadlock: ['它们互相咬着尾巴，一个人解不开'],
    'off-by-one': ['时机条上的高亮好像差了那么一点点……'],
    'null-pointer': ['那里明明什么都没有，可又确实有东西在。'],
  } satisfies Partial<Record<SpecialId, readonly string[]>>,
} as const;

/** 某种特殊机制在遭遇里的暗示文案；没有就返回空数组。 */
export function encounterHintsOf(special: SpecialId | undefined): readonly string[] {
  if (special === undefined) return [];
  const hints: Partial<Record<SpecialId, readonly string[]>> = specialHints.encounter;
  return hints[special] ?? [];
}
