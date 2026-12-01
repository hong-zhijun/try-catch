/**
 * 刷新与遭遇的参数，全部可配置（01 文档 3.1 的初始值）。
 * 逻辑里只读这里，不写死数字。
 */
export const spawnConfig = {
  /**
   * 遭遇结束后，该地点下一轮刷新的倒计时：在 min 到 max 之间随机（两端都包含）。
   * 2026-12-01 负责人定：从固定 10 分钟改成 30–90 分钟随机，精灵来得太勤、捕获块跟不上。
   */
  refreshIntervalMs: { min: 30 * 60_000, max: 90 * 60_000 },
  /** 遭遇最多保留的时间，没处理就自行离开。 */
  encounterLifetimeMs: 60 * 60_000,
  /** 空指针的刷出概率（每次刷新判定）。 */
  nullPointerChance: 0.002,
  /** 闪光概率。 */
  shinyChance: 1 / 1000,
  /** 稀有度权重，只在候选池里有的稀有度之间按比例分配。 */
  rarityWeights: { debug: 50, info: 30, warn: 14, error: 5, fatal: 1 },
  /** 野生等级区间（两端都包含），无进化等级的精灵用它。 */
  wildLevel: { debug: [2, 6], info: [5, 10], warn: [10, 15], error: [15, 20], fatal: [20, 25] },
  /** 等级进化的形态：进化等级到进化等级 + 这个值。 */
  evolvedLevelSpan: 5,
  /** 每个遭遇的捕捉机会。 */
  attempts: 3,
} as const;
