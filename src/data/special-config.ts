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
