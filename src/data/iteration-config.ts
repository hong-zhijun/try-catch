/**
 * 迭代周期（v0.4）：全楼每周一个目标，周五 18:00 发版结算。
 * 参数全部可配置，逻辑里不写死时段、权重和奖励。规则见 docs/v0.4-iteration-prd.md。
 */
import type { BlockBundle } from './supply-config';

/** 贡献来源：抓到一只、PvP 赢一场、事故出战一次、值班过一关（v0.5）。 */
export type IterationSource = 'catch' | 'pvpWin' | 'incident' | 'duty';

/** 一份迭代奖励：捕获块和复用点。 */
export interface IterationReward {
  blocks: BlockBundle;
  points: number;
}

export const iterationConfig = {
  /** 周期起点：周一（0 = 周日 … 6 = 周六）。 */
  startWeekday: 1,
  /** 起点时刻（服务器时区，0–23）。 */
  startHour: 10,
  /** 结算日：周五。 */
  endWeekday: 5,
  /** 结算时刻（服务器时区，0–23）。 */
  endHour: 18,
  /** 算活跃人数看最近几天上过线（和线上事故一致）。 */
  activeDays: 7,
  /** 估目标用：每人每天大约贡献几次提交。 */
  perPlayerPerDay: 12,
  /** 一个周期按几个工作日算。 */
  days: 5,
  /** 目标打几折：留出「不是每个人每天都来」的余量。 */
  factor: 0.75,
  /** 目标下限，免得人少时一分钟就打满。 */
  minTarget: 30,
  /** 每次贡献折几次提交。 */
  sources: { catch: 1, pvpWin: 3, incident: 2, duty: 2 } satisfies Record<IterationSource, number>,
  /** 贡献榜显示前几名。 */
  boardSize: 10,
  /** 结算奖励：达成时按名次加发，未达成只发参与奖的一半。 */
  rewards: {
    achieved: {
      participant: { blocks: { runtime: 5, exception: 3 }, points: 30 },
      top: [
        { blocks: {}, points: 40 },
        { blocks: {}, points: 20 },
        { blocks: {}, points: 10 },
      ],
    } satisfies { participant: IterationReward; top: IterationReward[] },
    missed: {
      participant: { blocks: { runtime: 2 }, points: 10 },
    } satisfies { participant: IterationReward },
  },
} as const;
