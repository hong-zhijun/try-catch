/**
 * 压测演练场（v0.6，无限阶梯 QPS 波次挑战）：每日次数、25 波 QPS 曲线、敌方梯度与里程碑奖励。
 * 逻辑里只读这里，不写死精灵编号和数字。
 */
import type { BlockBundle } from './supply-config';
import type { RarityId, StageId } from './types';

export interface StressEnemySpec {
  creatureId: string;
  level: number;
  stage: StageId;
}

export interface StressMilestoneDef {
  wave: number;
  title: string;
  blocks: BlockBundle;
}

export interface StressStageTier {
  upToWave: number;
  stage: StageId;
}

export interface StressRarityBand {
  upToWave: number;
  rarities: readonly RarityId[];
}

export interface StressPointBand {
  afterWave: number;
  bonusPoints: number;
}

export const stressConfig = {
  /** 每天（gameDay）可开启的局数。 */
  dailyRuns: 3,
  /** 编队最少、最多上几只。 */
  lineupMin: 1,
  lineupMax: 3,
  /** 单场同时参战上限。 */
  battleTeam: 3,
  /** 每波刷出的敌方数量。 */
  enemyCount: 3,
  /** 最高封顶波次（打通即抗住双十一全网洪峰）。 */
  maxWaves: 25,
  /** 每隔几波出现一次高稀有度「流量尖峰波」。 */
  spikeEvery: 5,
  /** 波次间连接池回收：存活队员回复最大体力的比例。 */
  healRatio: 0.25,
  /** 第 1 波到最高波次的敌方等级区间（平滑递增）。 */
  minLevel: 8,
  maxLevel: 50,
  /** 本周峰值榜展示前几名。 */
  boardSize: 10,
  /** 每扛过 1 波的基础复用点。 */
  pointsPerWave: 4,
  /**
   * 高压波段额外复用点加成。
   * TODO(规则待定): 基础每波 4 复用点；11–20 波每波额外 +2，21–25 波每波额外 +4。
   */
  pointBands: [
    { afterWave: 10, bonusPoints: 2 },
    { afterWave: 20, bonusPoints: 4 },
  ] satisfies StressPointBand[],
  /**
   * 压测敌方精灵的个体差异：固定一套，保证同种子波次完全可复现。
   * TODO(规则待定): 与值班室一致固定为早起型空格派。
   */
  traits: { indent: 'space', schedule: 'early', editor: 'VS Code' },
  /** 第 1 波至第 25 波对应的峰值 QPS。 */
  waveQps: [
    100, 250, 500, 1_000, 2_000, 3_500, 6_000, 10_000, 16_000, 25_000, 35_000, 50_000, 65_000,
    80_000, 100_000, 140_000, 200_000, 280_000, 380_000, 500_000, 600_000, 700_000, 800_000,
    900_000, 1_000_000,
  ] as readonly number[],
  /** 随波次递进的发布阶段。 */
  stageTiers: [
    { upToWave: 5, stage: 'alpha' },
    { upToWave: 10, stage: 'beta' },
    { upToWave: 15, stage: 'rc' },
    { upToWave: 20, stage: 'stable' },
    { upToWave: 25, stage: 'lts' },
  ] satisfies StressStageTier[],
  /** 流量尖峰波抽取的高稀有度池。 */
  spikeRarities: ['error', 'fatal'] as readonly RarityId[],
  /** 普通波次随波次递进的稀有度池。 */
  rarityBands: [
    { upToWave: 4, rarities: ['debug', 'info'] },
    { upToWave: 9, rarities: ['info', 'warn'] },
    { upToWave: 14, rarities: ['warn', 'error'] },
    { upToWave: 25, rarities: ['warn', 'error', 'fatal'] },
  ] satisfies StressRarityBand[],
  /** 永久首通里程碑（只发一次）。 */
  milestones: [
    { wave: 3, title: '日常流量', blocks: { runtime: 2 } },
    { wave: 6, title: '大促预热', blocks: { exception: 2 } },
    { wave: 10, title: '秒杀洪峰', blocks: { throwable: 2 } },
    { wave: 15, title: '全网抗压', blocks: { 'catch-all': 1 } },
  ] satisfies StressMilestoneDef[],
} as const;

/** 第 wave 波（1 起）的峰值 QPS；0 波及以下返回 0。 */
export function stressQpsForWave(wave: number): number {
  if (wave <= 0) {
    return 0;
  }
  const index = Math.min(wave, stressConfig.waveQps.length) - 1;
  return stressConfig.waveQps[index] ?? 0;
}

/** 第 wave 波（1 起）是否为流量尖峰波。 */
export function isStressSpikeWave(wave: number): boolean {
  return wave > 0 && wave % stressConfig.spikeEvery === 0;
}

/** 第 wave 波（1 起）敌方等级：从第 1 波 Lv.8 平滑升到最高波 Lv.50。 */
export function stressWaveLevel(wave: number): number {
  const clamped = Math.max(1, Math.min(wave, stressConfig.maxWaves));
  if (stressConfig.maxWaves <= 1) {
    return stressConfig.minLevel;
  }
  const progress = (clamped - 1) / (stressConfig.maxWaves - 1);
  return Math.round(
    stressConfig.minLevel + progress * (stressConfig.maxLevel - stressConfig.minLevel),
  );
}

/** 第 wave 波（1 起）敌方发布阶段。 */
export function stressWaveStage(wave: number): StageId {
  for (const tier of stressConfig.stageTiers) {
    if (wave <= tier.upToWave) {
      return tier.stage;
    }
  }
  return 'lts';
}

/** 扛过 waves 波一共结算多少复用点。 */
export function stressPointsFor(waves: number): number {
  let total = 0;
  const count = Math.max(0, Math.min(waves, stressConfig.maxWaves));
  for (let w = 1; w <= count; w++) {
    let bonus = 0;
    for (const band of stressConfig.pointBands) {
      if (w > band.afterWave && band.bonusPoints > bonus) {
        bonus = band.bonusPoints;
      }
    }
    total += stressConfig.pointsPerWave + bonus;
  }
  return total;
}
