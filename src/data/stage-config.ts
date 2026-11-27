import type { StageId } from './types';

/**
 * 发布阶段配置（B5，规则见 docs/05-v0.2-decisions.md 第 6 节 D31–D38 和 01 文档 3.3）。
 * 逻辑里只读这里，不写死数字。
 */
export const stageConfig = {
  order: ['alpha', 'beta', 'rc', 'stable', 'lts'] as const,
  /** 各阶段的等级上限（D31）。 */
  levelCap: { alpha: 20, beta: 30, rc: 40, stable: 50, lts: 60 },
  /** 从这个阶段升到下一阶需要合并几只同种个体（D33）。lts 没有下一阶。 */
  mergeCost: { alpha: 1, beta: 2, rc: 3, stable: 4 },
  /** 每升一阶四项属性 +5%（D34）：倍率 = 1 + 0.05 × 阶段序号（alpha 为 0）。 */
  statBonusPerStage: 0.05,
  /** 版本号后缀（01 文档 3.3）：stable 不带后缀。 */
  suffix: { alpha: '-alpha', beta: '-beta', rc: '-rc', stable: '', lts: '-LTS' },
  /** 阶段章上的文字；stable 不盖章。 */
  stampText: { alpha: 'alpha', beta: 'beta', rc: 'rc', stable: null, lts: 'LTS' },
} as const;

/** 阶段在界面文案里的名字（「合并后：{下一阶段}」）。 */
export const stageNames: Record<StageId, string> = {
  alpha: 'alpha',
  beta: 'beta',
  rc: 'rc',
  stable: 'stable',
  lts: 'LTS',
};
