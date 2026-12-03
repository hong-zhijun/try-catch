import { editors } from './traits';
import type { StageId } from './types';

/** 编辑器名称类型，与 traits.ts 的 editors 一致。 */
export type EditorName = (typeof editors)[number];

/**
 * 重构工坊配置（v0.6）：词条重构消耗、每日结对走查次数与经验公式参数。
 * 逻辑里只读这里，不写死数字。
 */
export const refactorConfig = {
  /** 三项词条重构消耗的复用点。 */
  costs: {
    /** Prettier 格式化：切换缩进流派。 */
    formatIndent: 15,
    /** 倒时差：切换作息时段。 */
    flipSchedule: 15,
    /** 重装 IDE（随机换装其余编辑器）。 */
    reinstallRandom: 20,
    /** 重装 IDE（指定安装目标编辑器）。 */
    reinstallTarget: 40,
  },
  /** 每天（6:00 切日）免费结对走查次数上限。 */
  dailyPairs: 3,
  /** 结对走查基础经验中每级导师等级提供的经验。 */
  expPerMentorLevel: 20,
  // TODO(规则待定): 结对走查的 stageBonus 各阶段具体数值负责人未明确指定，先按每阶递增 50（alpha 0 → lts 200）可配置实现。
  stageBonus: {
    alpha: 0,
    beta: 50,
    rc: 100,
    stable: 150,
    lts: 200,
  } satisfies Record<StageId, number>,
  /** 导师与新人同一族群（「技术栈对齐」）时的经验倍率，结果向下取整。 */
  sameFamilyMultiplier: 1.5,
  /** 动态日志模板。 */
  text: {
    logFormat: 'refactor: {name} Prettier 格式化 → {to}',
    logSchedule: 'refactor: {name} 倒时差 → {to}',
    logEditor: 'refactor: {name} 重装 IDE → {to}',
    logPair: 'pair: {mentor} 带教 {junior} +{exp} EXP',
  },
} as const;
